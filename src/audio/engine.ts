import {
  DEMO_DRUM_PATTERN,
  DRUM_VOICE_ORDER,
  SYNTH_GROOVE_STEPS,
} from "@/audio/demoGroove";
import { AnalogDrumEngine } from "@/audio/drumEngine";
import {
  clamp01,
  computeLookaheadSteps,
  cutoffNormToHz,
  stepDurationSeconds,
} from "@/audio/dspMath";
import { MechanicalFoleyEngine } from "@/audio/foleyEngine";
import { MasterFxChain } from "@/audio/fxChain";
import type {
  AudioEngineAdapter,
  AudioStatus,
  KnobId,
  SynthPatchId,
  SynthPatchParams,
} from "@/audio/types";

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface ScheduledNoteTimeout {
  id: number;
}

export interface VisualSyncEvent {
  dueTime: number;
  step: number;
  demoNote: number | null;
}

const WORKLET_URL = "/worklets/chronodeck-synth.js";
const SCHEDULER_INTERVAL_MS = 25;
const LOOKAHEAD_SECONDS = 0.11;
const RING_BUFFER_SIZE = 64;

export class ChronoDeckAudioEngine implements AudioEngineAdapter {
  private ctx: AudioContext | null = null;
  private synthNode: AudioWorkletNode | null = null;
  private fxChain: MasterFxChain | null = null;
  private drumEngine: AnalogDrumEngine | null = null;
  private foleyEngine: MechanicalFoleyEngine | null = null;

  private status: AudioStatus = "standby";
  private initPromise: Promise<void> | null = null;
  private statusListeners = new Set<(status: AudioStatus) => void>();

  // Latest desired state (synced immediately once worklet/graph is ready)
  private params: SynthPatchParams = {
    cutoff: 0.62,
    resonance: 0.28,
    warmth: 0.45,
    space: 0.32,
  };
  private patchIndex: SynthPatchId = 0;
  private foleyMuted = false;
  private isPlaying = false;
  private bpm = 120;
  private octave = 4;
  private demoSynthEnabled = false;
  private sequencerSteps: boolean[] = Array.from({ length: 16 }, (_, i) =>
    [0, 3, 6, 8, 10, 13].includes(i)
  );
  private pendingNotes = new Map<number, number>();

  // Lookahead step scheduler
  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private schedulerStep = 0;
  private activeTimeouts = new Set<ScheduledNoteTimeout>();
  private activeGrooveNotes = new Set<number>();

  // Pre-allocated visual sync ring buffer (zero allocations in useFrame)
  private readonly visualRing: VisualSyncEvent[] = Array.from(
    { length: RING_BUFFER_SIZE },
    () => ({ dueTime: 0, step: 0, demoNote: null })
  );
  private ringHead = 0;
  private ringTail = 0;
  private readonly latestSyncOut: { step: number; demoNote: number | null } = {
    step: 0,
    demoNote: null,
  };

  public onStatusChange(listener: (status: AudioStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private setStatus(next: AudioStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  public getStatus(): AudioStatus {
    return this.status;
  }

  public async initialize(): Promise<void> {
    return this.unlock();
  }

  /**
   * Gesture-safe AudioContext creation + resume + AudioWorklet registration.
   * Synchronously instantiates/resumes AudioContext inside the calling user gesture.
   */
  public unlock(): Promise<void> {
    if (typeof window === "undefined") {
      return Promise.resolve();
    }

    if (this.status === "ready" && this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return Promise.resolve();
    }

    if (this.initPromise) {
      if (this.ctx && this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return this.initPromise;
    }

    const win = window as WindowWithWebkitAudio;
    const AudioCtxCtor = window.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtxCtor) {
      this.setStatus("error");
      return Promise.resolve();
    }

    this.setStatus("initializing");

    // Synchronously construct and resume within the user gesture stack
    const ctx = new AudioCtxCtor({ latencyHint: "interactive" });
    this.ctx = ctx;
    const resumePromise =
      ctx.state === "suspended" ? ctx.resume().catch(() => undefined) : Promise.resolve();

    this.initPromise = (async () => {
      try {
        await resumePromise;
        await ctx.audioWorklet.addModule(WORKLET_URL);

        const fx = new MasterFxChain(ctx);
        const drums = new AnalogDrumEngine(ctx, fx.input);
        const foley = new MechanicalFoleyEngine(ctx);

        const synth = new AudioWorkletNode(ctx, "chronodeck-synth-processor", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        synth.connect(fx.input);

        this.fxChain = fx;
        this.drumEngine = drums;
        this.foleyEngine = foley;
        this.synthNode = synth;

        // Apply latest parameter, patch & foley state
        this.applyParameter("cutoff", this.params.cutoff);
        this.applyParameter("resonance", this.params.resonance);
        this.applyParameter("warmth", this.params.warmth);
        this.applyParameter("space", this.params.space);
        fx.setBpm(this.bpm);
        foley.setMuted(this.foleyMuted);
        synth.port.postMessage({ type: "setPatch", patchIndex: this.patchIndex });

        this.setStatus("ready");

        // Flush any held first-gesture notes
        this.pendingNotes.forEach((vel, midi) => {
          synth.port.postMessage({ type: "noteOn", midi, velocity: vel });
        });

        // Start lookahead scheduler immediately if PLAY/DEMO was clicked to unlock
        if (this.isPlaying && this.schedulerTimer === null) {
          this.startScheduler();
        }
      } catch (err) {
        console.error("ChronoDeck AudioEngine initialization failed:", err);
        this.setStatus("error");
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  public noteOn(midi: number, velocity = 0.85): void {
    const vel = clamp01(velocity);
    this.pendingNotes.set(midi, vel);
    if (this.synthNode && this.status === "ready") {
      this.synthNode.port.postMessage({ type: "noteOn", midi, velocity: vel });
    }
  }

  public noteOff(midi: number): void {
    this.pendingNotes.delete(midi);
    if (this.synthNode && this.status === "ready") {
      this.synthNode.port.postMessage({ type: "noteOff", midi });
    }
  }

  public setParameter(id: KnobId, normalizedValue: number): void {
    const val = clamp01(normalizedValue);
    this.params[id] = val;
    if (this.status === "ready") {
      this.applyParameter(id, val);
    }
  }

  private applyParameter(id: KnobId, val: number): void {
    const ctx = this.ctx;
    const synth = this.synthNode;
    const fx = this.fxChain;
    if (!ctx || !synth || !fx) return;

    const now = ctx.currentTime;
    const paramMap = synth.parameters as unknown as {
      get(name: string): AudioParam | undefined;
    };

    if (id === "cutoff") {
      const hz = cutoffNormToHz(val);
      const param = paramMap.get("cutoffHz");
      param?.setTargetAtTime(hz, now, 0.015);
    } else if (id === "resonance") {
      const param = paramMap.get("resonance");
      param?.setTargetAtTime(val, now, 0.015);
    } else if (id === "warmth") {
      const param = paramMap.get("warmth");
      param?.setTargetAtTime(val, now, 0.02);
      fx.setWarmth(val);
    } else if (id === "space") {
      fx.setSpace(val);
    }
  }

  public setPatch(id: SynthPatchId): void {
    this.patchIndex = id;
    if (this.synthNode && this.status === "ready") {
      this.synthNode.port.postMessage({ type: "setPatch", patchIndex: id });
    }
  }

  public setTransport(playing: boolean, bpm: number): void {
    const clampedBpm = Math.min(240, Math.max(40, bpm));
    const bpmChanged = clampedBpm !== this.bpm;
    this.bpm = clampedBpm;

    if (bpmChanged && this.fxChain) {
      this.fxChain.setBpm(clampedBpm);
    }

    const wasPlaying = this.isPlaying;
    this.isPlaying = playing;

    if (playing && !wasPlaying) {
      if (this.status === "ready") {
        this.startScheduler();
      }
    } else if (!playing && wasPlaying) {
      this.stopScheduler();
    }
  }

  public setSequencerPattern(
    steps: readonly boolean[],
    demoSynthEnabled: boolean,
    octave = this.octave
  ): void {
    for (let i = 0; i < 16; i++) {
      this.sequencerSteps[i] = Boolean(steps[i]);
    }
    this.demoSynthEnabled = demoSynthEnabled;
    this.octave = octave;
  }

  public isSchedulerActive(): boolean {
    return this.schedulerTimer !== null && this.status === "ready";
  }

  private startScheduler(): void {
    if (!this.ctx || this.schedulerTimer !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.02;
    this.ringHead = 0;
    this.ringTail = 0;

    // Schedule first tick immediately so step 0 hits with zero perceived latency
    this.runLookaheadTick();
    this.schedulerTimer = window.setInterval(() => {
      this.runLookaheadTick();
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.activeTimeouts.forEach((item) => window.clearTimeout(item.id));
    this.activeTimeouts.clear();

    if (this.synthNode) {
      this.activeGrooveNotes.forEach((midi) => {
        this.synthNode?.port.postMessage({ type: "noteOff", midi });
      });
    }
    this.activeGrooveNotes.clear();
    this.ringHead = 0;
    this.ringTail = 0;
  }

  private runLookaheadTick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isPlaying || this.status !== "ready") return;

    const plan = computeLookaheadSteps(
      this.nextStepTime,
      ctx.currentTime,
      LOOKAHEAD_SECONDS,
      this.bpm
    );
    this.nextStepTime = plan.nextStepTime;

    for (let i = 0; i < plan.times.length; i++) {
      const stepTime = plan.times[i];
      if (stepTime === undefined) continue;
      this.scheduleStep(this.schedulerStep, stepTime);
      this.schedulerStep = (this.schedulerStep + 1) % 16;
    }
  }

  private scheduleStep(stepIndex: number, stepTime: number): void {
    const ctx = this.ctx;
    const drums = this.drumEngine;
    if (!ctx || !drums) return;

    // 1. Sample-accurate 6-track analog drum hits
    for (const voice of DRUM_VOICE_ORDER) {
      const vel = DEMO_DRUM_PATTERN[voice][stepIndex] ?? 0;
      if (vel > 0) {
        drums.trigger(voice, stepTime, vel);
      }
    }

    // 2. Poly-synth chord / arp trigger gated by live 16-step sequencer switches
    let demoLeadNote: number | null = null;
    const stepEnabled = this.sequencerSteps[stepIndex] ?? false;
    const grooveStep = SYNTH_GROOVE_STEPS[stepIndex] ?? null;

    if (this.demoSynthEnabled && stepEnabled && grooveStep) {
      const baseMidi = (this.octave + 1) * 12;
      const stepDur = stepDurationSeconds(this.bpm);
      const gateSec = Math.max(0.06, grooveStep.gateSteps * stepDur);
      const delayMs = Math.max(0, (stepTime - ctx.currentTime) * 1000);
      const notes = grooveStep.offsets.map((offset) => baseMidi + offset);
      demoLeadNote = notes[notes.length - 1] ?? null;

      this.scheduleWorkletTimeout(delayMs, () => {
        if (!this.isPlaying || !this.synthNode) return;
        for (const midi of notes) {
          this.activeGrooveNotes.add(midi);
          this.synthNode.port.postMessage({
            type: "noteOn",
            midi,
            velocity: grooveStep.velocity,
          });
        }
      });

      this.scheduleWorkletTimeout(delayMs + gateSec * 1000, () => {
        if (!this.synthNode) return;
        for (const midi of notes) {
          this.activeGrooveNotes.delete(midi);
          // Only release if user is not physically holding that same key
          if (!this.pendingNotes.has(midi)) {
            this.synthNode.port.postMessage({ type: "noteOff", midi });
          }
        }
      });
    }

    // 3. Push step event into pre-allocated ring buffer for 3D OLED/LED sync
    const slot = this.visualRing[this.ringHead];
    if (slot) {
      slot.dueTime = stepTime;
      slot.step = stepIndex;
      slot.demoNote = demoLeadNote;
      this.ringHead = (this.ringHead + 1) % RING_BUFFER_SIZE;
      if (this.ringHead === this.ringTail) {
        this.ringTail = (this.ringTail + 1) % RING_BUFFER_SIZE;
      }
    }
  }

  private scheduleWorkletTimeout(delayMs: number, fn: () => void): void {
    const handle: ScheduledNoteTimeout = { id: 0 };
    handle.id = window.setTimeout(() => {
      this.activeTimeouts.delete(handle);
      fn();
    }, delayMs);
    this.activeTimeouts.add(handle);
  }

  /**
   * Drains due step-sync events inside R3F useFrame with zero allocations.
   */
  public drainVisualSync(): { step: number; demoNote: number | null } | null {
    const ctx = this.ctx;
    if (!ctx || this.ringHead === this.ringTail) return null;

    const now = ctx.currentTime + 0.008;
    let updated = false;

    while (this.ringTail !== this.ringHead) {
      const evt = this.visualRing[this.ringTail];
      if (!evt || evt.dueTime > now) break;
      this.latestSyncOut.step = evt.step;
      this.latestSyncOut.demoNote = evt.demoNote;
      this.ringTail = (this.ringTail + 1) % RING_BUFFER_SIZE;
      updated = true;
    }

    return updated ? this.latestSyncOut : null;
  }

  public setFoleyMuted(muted: boolean): void {
    this.foleyMuted = muted;
    this.foleyEngine?.setMuted(muted);
  }

  public triggerFoleyKeyDown(velocity = 0.85): void {
    this.foleyEngine?.playKeyDown(velocity);
  }

  public triggerFoleyKeyUp(): void {
    this.foleyEngine?.playKeyUp();
  }

  public triggerFoleyDetent(): void {
    this.foleyEngine?.playEncoderDetent();
  }

  public triggerFoleySwitch(): void {
    this.foleyEngine?.playSwitchSnap();
  }

  public copyTimeDomainData(target: Float32Array<ArrayBuffer>): number {
    if (!this.fxChain || this.status !== "ready") {
      target.fill(0);
      return 0;
    }
    return this.fxChain.copyTimeDomainData(target);
  }

  public dispose(): void {
    this.stopScheduler();
    this.synthNode?.disconnect();
    this.drumEngine?.dispose();
    this.foleyEngine?.dispose();
    this.fxChain?.dispose();
    if (this.ctx && this.ctx.state !== "closed") {
      void this.ctx.close();
    }
    this.synthNode = null;
    this.drumEngine = null;
    this.foleyEngine = null;
    this.fxChain = null;
    this.ctx = null;
    this.initPromise = null;
    this.setStatus("standby");
  }
}

let singletonEngine: ChronoDeckAudioEngine | null = null;

export function getAudioEngine(): ChronoDeckAudioEngine {
  if (!singletonEngine) {
    singletonEngine = new ChronoDeckAudioEngine();
  }
  return singletonEngine;
}
