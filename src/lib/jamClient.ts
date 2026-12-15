import { getAudioEngine } from "@/audio/engine";
import { getPatchDefinition } from "@/audio/dspMath";
import type { KnobId } from "@/audio/types";
import {
  CLOCK_PING_INTERVAL_MS,
  computeAlignedTransportPhase,
  computeClockSyncSample,
  smoothClockSync,
} from "@/lib/jamClock";
import {
  type ClientJamMessage,
  parseServerMessage,
  type ServerJamMessage,
} from "@/lib/jamProtocol";
import { getFactoryGroove } from "@/store/factoryGrooves";
import { formatKnobDisplay, KNOB_META } from "@/store/keyboardMap";
import { LANE_LABELS } from "@/store/sequencerTypes";
import { useJamStore } from "@/store/jamStore";
import {
  extractRoomSynthSnapshot,
  type LocalSynthAction,
  registerJamOutboundSink,
  useSynthStore,
} from "@/store/useSynthStore";

export const DEFAULT_JAM_WS_URL = "ws://localhost:4001";
const KNOB_THROTTLE_MS = 33; // ~30Hz knob & continuous drag broadcast throttle
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;
const SERVER_WAKE_HINT_DELAY_MS = 2500;

export interface JamClientOptions {
  roomCode: string;
  wsUrl?: string;
  initialCallsign?: string;
  seedFromLocalState?: boolean;
}

/**
 * Resolve and validate the WebSocket endpoint (supports ws:// in dev and wss:// in production).
 */
export function resolveJamWsUrl(configured?: string): string {
  const candidate = (configured ?? process.env.NEXT_PUBLIC_JAM_WS_URL ?? "").trim();
  if (!candidate) return DEFAULT_JAM_WS_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
      return DEFAULT_JAM_WS_URL;
    }
    return candidate.replace(/\/+$/, "");
  } catch {
    return DEFAULT_JAM_WS_URL;
  }
}

function getDefaultWsUrl(): string {
  return resolveJamWsUrl();
}

export class JamClient {
  private readonly roomCode: string;
  private readonly wsUrl: string;
  private readonly seedFromLocalState: boolean;
  private initialCallsign?: string;

  private ws: WebSocket | null = null;
  private destroyed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private wakeHintTimer: number | null = null;
  private pingTimer: number | null = null;
  private unsubscribeDrag: (() => void) | null = null;

  // 30Hz per-knob & continuous param outbound throttle
  private lastKnobSentAt: Record<KnobId, number> = {
    cutoff: 0,
    resonance: 0,
    warmth: 0,
    space: 0,
  };
  private pendingKnobValues: Partial<Record<KnobId, number>> = {};
  private pendingKnobTimers: Partial<Record<KnobId, number>> = {};

  private lastParamSentAt = 0;
  private pendingParamUpdate: {
    bpm?: number;
    swing?: number;
  } | null = null;
  private pendingParamTimer: number | null = null;

  constructor(options: JamClientOptions) {
    this.roomCode = options.roomCode;
    this.wsUrl = options.wsUrl ?? getDefaultWsUrl();
    this.initialCallsign = options.initialCallsign;
    this.seedFromLocalState = options.seedFromLocalState ?? true;
  }

  public connect(): void {
    if (typeof window === "undefined" || this.destroyed) return;

    const jamStore = useJamStore.getState();
    jamStore.setRoomSession(this.roomCode, this.initialCallsign);
    jamStore.setConnectionStatus(
      this.reconnectAttempts > 0 ? "reconnecting" : "connecting",
      null
    );

    registerJamOutboundSink((action) => {
      this.handleLocalAction(action);
    });

    if (!this.unsubscribeDrag) {
      this.unsubscribeDrag = useSynthStore.subscribe((state, prev) => {
        if (prev.isDraggingKnob && !state.isDraggingKnob) {
          this.flushAllPendingKnobs();
        }
      });
    }

    this.openSocket();
  }

  private openSocket(): void {
    if (this.destroyed) return;
    this.clearWakeHintTimer();
    this.wakeHintTimer = window.setTimeout(() => {
      this.wakeHintTimer = null;
      if (!this.destroyed && useJamStore.getState().connectionStatus !== "connected") {
        useJamStore.getState().setServerWaking(true);
      }
    }, SERVER_WAKE_HINT_DELAY_MS);

    try {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      ws.addEventListener("open", () => {
        if (this.destroyed || this.ws !== ws) return;
        this.clearWakeHintTimer();
        this.reconnectAttempts = 0;
        useJamStore.getState().setReconnectState(0, false);
        const storedCallsign =
          useJamStore.getState().callsign || this.initialCallsign;
        this.send({
          type: "JOIN_ROOM",
          roomCode: this.roomCode,
          ...(storedCallsign ? { callsign: storedCallsign } : {}),
          ...(this.seedFromLocalState
            ? { initialState: extractRoomSynthSnapshot() }
            : {}),
        });
      });

      ws.addEventListener("message", (event) => {
        if (this.destroyed || typeof event.data !== "string") return;
        const msg = parseServerMessage(event.data);
        if (!msg) return;
        this.handleServerMessage(msg);
      });

      ws.addEventListener("close", (event) => {
        this.clearWakeHintTimer();
        if (this.ws === ws) {
          this.ws = null;
        }
        this.stopPingLoop();
        if (this.destroyed) return;

        // 4004 = ROOM_FULL (do not spam reconnect)
        if (event.code === 4004 || useJamStore.getState().connectionStatus === "full") {
          useJamStore.getState().setReconnectState(0, false);
          return;
        }
        this.scheduleReconnect();
      });

      ws.addEventListener("error", () => {
        // Close event will follow and drive exponential backoff
      });
    } catch {
      this.clearWakeHintTimer();
      this.scheduleReconnect();
    }
  }

  private clearWakeHintTimer(): void {
    if (this.wakeHintTimer !== null) {
      window.clearTimeout(this.wakeHintTimer);
      this.wakeHintTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) return;
    this.reconnectAttempts += 1;
    const delayMs = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempts - 1)
    );
    const jam = useJamStore.getState();
    jam.setConnectionStatus("reconnecting", null);
    jam.setReconnectState(this.reconnectAttempts, true);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.destroyed) {
        this.openSocket();
      }
    }, delayMs);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.send({ type: "PING", clientSentAt: Date.now() });
    this.pingTimer = window.setInterval(() => {
      this.send({ type: "PING", clientSentAt: Date.now() });
    }, CLOCK_PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(msg: ClientJamMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private sendKnobThrottled(knob: KnobId, value: number): void {
    const now = performance.now();
    const elapsed = now - this.lastKnobSentAt[knob];
    if (elapsed >= KNOB_THROTTLE_MS) {
      if (this.pendingKnobTimers[knob] !== undefined) {
        window.clearTimeout(this.pendingKnobTimers[knob]);
        delete this.pendingKnobTimers[knob];
      }
      delete this.pendingKnobValues[knob];
      this.lastKnobSentAt[knob] = now;
      this.send({ type: "KNOB_UPDATE", knob, value });
      return;
    }

    this.pendingKnobValues[knob] = value;
    if (this.pendingKnobTimers[knob] === undefined) {
      const waitMs = Math.max(4, KNOB_THROTTLE_MS - elapsed);
      this.pendingKnobTimers[knob] = window.setTimeout(() => {
        delete this.pendingKnobTimers[knob];
        const pendingVal = this.pendingKnobValues[knob];
        delete this.pendingKnobValues[knob];
        if (pendingVal !== undefined) {
          this.lastKnobSentAt[knob] = performance.now();
          this.send({ type: "KNOB_UPDATE", knob, value: pendingVal });
        }
      }, waitMs);
    }
  }

  private flushAllPendingKnobs(): void {
    (["cutoff", "resonance", "warmth", "space"] as const).forEach((knob) => {
      const timer = this.pendingKnobTimers[knob];
      if (timer !== undefined) {
        window.clearTimeout(timer);
        delete this.pendingKnobTimers[knob];
      }
      const val = this.pendingKnobValues[knob];
      delete this.pendingKnobValues[knob];
      if (val !== undefined) {
        this.lastKnobSentAt[knob] = performance.now();
        this.send({ type: "KNOB_UPDATE", knob, value: val });
      }
    });
  }

  private sendContinuousParamThrottled(patch: {
    bpm?: number;
    swing?: number;
  }): void {
    const now = performance.now();
    const elapsed = now - this.lastParamSentAt;
    const merged = { ...this.pendingParamUpdate, ...patch };
    if (elapsed >= KNOB_THROTTLE_MS) {
      if (this.pendingParamTimer !== null) {
        window.clearTimeout(this.pendingParamTimer);
        this.pendingParamTimer = null;
      }
      this.pendingParamUpdate = null;
      this.lastParamSentAt = now;
      this.send({ type: "PARAM_UPDATE", ...merged });
      return;
    }

    this.pendingParamUpdate = merged;
    if (this.pendingParamTimer === null) {
      const waitMs = Math.max(4, KNOB_THROTTLE_MS - elapsed);
      this.pendingParamTimer = window.setTimeout(() => {
        this.pendingParamTimer = null;
        const pending = this.pendingParamUpdate;
        this.pendingParamUpdate = null;
        if (pending) {
          this.lastParamSentAt = performance.now();
          this.send({ type: "PARAM_UPDATE", ...pending });
        }
      }, waitMs);
    }
  }

  private handleLocalAction(action: LocalSynthAction): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    switch (action.type) {
      case "NOTE_ON":
        this.send({
          type: "NOTE_ON",
          midi: action.midi,
          velocity: action.velocity,
          patchIndex: action.patchIndex,
        });
        break;
      case "NOTE_OFF":
        this.send({ type: "NOTE_OFF", midi: action.midi });
        break;
      case "RELEASE_ALL_NOTES":
        for (const midi of action.released) {
          this.send({ type: "NOTE_OFF", midi });
        }
        break;
      case "KNOB_UPDATE":
        this.sendKnobThrottled(action.knob, action.value);
        break;
      case "STEP_TOGGLE":
        this.send({
          type: "STEP_TOGGLE",
          lane: action.lane,
          stepIndex: action.stepIndex,
          ...(action.drumCell ? { drumCell: action.drumCell } : {}),
          ...(action.synthCell ? { synthCell: action.synthCell } : {}),
        });
        break;
      case "GROOVE_LOAD":
        this.send({ type: "GROOVE_LOAD", grooveId: action.grooveId });
        break;
      case "PATTERN_CLEAR":
        this.send({
          type: "PATTERN_CLEAR",
          scope: action.scope,
          ...(action.lane ? { lane: action.lane } : {}),
        });
        break;
      case "PARAM_UPDATE":
        if (
          (action.bpm !== undefined || action.swing !== undefined) &&
          action.patchIndex === undefined &&
          action.patternLength === undefined &&
          action.tapeQuantize === undefined
        ) {
          this.sendContinuousParamThrottled({
            ...(action.bpm !== undefined ? { bpm: action.bpm } : {}),
            ...(action.swing !== undefined ? { swing: action.swing } : {}),
          });
        } else {
          this.send({
            type: "PARAM_UPDATE",
            ...(action.bpm !== undefined ? { bpm: action.bpm } : {}),
            ...(action.swing !== undefined ? { swing: action.swing } : {}),
            ...(action.patchIndex !== undefined
              ? { patchIndex: action.patchIndex }
              : {}),
            ...(action.patternLength !== undefined
              ? { patternLength: action.patternLength }
              : {}),
            ...(action.tapeQuantize !== undefined
              ? { tapeQuantize: action.tapeQuantize }
              : {}),
          });
        }
        break;
      case "TAPE_EVENT_ADD":
        this.send({
          type: "TAPE_EVENT_ADD",
          trackId: action.trackId,
          event: action.event,
        });
        break;
      case "TAPE_TRACK_UPDATE":
        this.send({
          type: "TAPE_TRACK_UPDATE",
          action: action.action,
          ...(action.trackId !== undefined ? { trackId: action.trackId } : {}),
          ...(action.value !== undefined ? { value: action.value } : {}),
        });
        break;
      case "TRANSPORT_SYNC":
        this.send({
          type: "TRANSPORT_SYNC",
          isPlaying: action.isPlaying,
          startStep: action.startStep,
          bpm: action.bpm,
          ...(action.scrubDir !== undefined
            ? { scrubDir: action.scrubDir }
            : {}),
        });
        break;
    }
  }

  private lookupPlayer(playerId: string): { callsign: string; colorHex: string } {
    const player = useJamStore
      .getState()
      .players.find((p) => p.id === playerId);
    return {
      callsign: player?.callsign ?? "PEER",
      colorHex: player?.colorHex ?? "#FF5500",
    };
  }

  private alignTransportFromServerAnchor(
    anchor: {
      isPlaying: boolean;
      startedAtServerMs: number | null;
      startStep: number;
      bpm: number;
    },
    forceResync = false,
    scrubDir?: -1 | 1
  ): void {
    const jam = useJamStore.getState();
    const synth = useSynthStore.getState();
    const engine = getAudioEngine();

    jam.setTransportSyncAnchor(anchor);

    if (!anchor.isPlaying || anchor.startedAtServerMs === null) {
      synth.applyRemoteTransport(
        false,
        anchor.startStep,
        anchor.bpm,
        scrubDir
      );
      engine.syncTransportPhase({
        isPlaying: false,
        bpm: anchor.bpm,
        nextTapeStep: anchor.startStep,
        delaySeconds: 0,
        forceResync: true,
      });
      return;
    }

    const estimatedServerNowMs = Date.now() + jam.serverTimeOffsetMs;
    const aligned = computeAlignedTransportPhase({
      startedAtServerMs: anchor.startedAtServerMs,
      startStep: anchor.startStep,
      bpm: anchor.bpm,
      estimatedServerNowMs,
      patternLength: synth.patternLength,
    });

    synth.applyRemoteTransport(
      true,
      aligned.currentTapeStep,
      anchor.bpm,
      scrubDir
    );
    engine.syncTransportPhase({
      isPlaying: true,
      bpm: anchor.bpm,
      nextTapeStep: aligned.nextTapeStep,
      delaySeconds: aligned.delaySeconds,
      forceResync,
    });
  }

  private handleServerMessage(msg: ServerJamMessage): void {
    const jam = useJamStore.getState();
    const synth = useSynthStore.getState();
    const engine = getAudioEngine();

    switch (msg.type) {
      case "PONG": {
        const sample = computeClockSyncSample(
          msg.clientSentAt,
          Date.now(),
          msg.serverNow
        );
        const smoothed = smoothClockSync(
          {
            pingMs: jam.pingMs,
            serverTimeOffsetMs: jam.serverTimeOffsetMs,
          },
          sample
        );
        jam.updateClockSync(smoothed.pingMs, smoothed.serverTimeOffsetMs);
        break;
      }

      case "ROOM_STATE": {
        const initialOffset = msg.serverNow - Date.now();
        jam.updateClockSync(jam.pingMs ?? 0, initialOffset);
        jam.setRoomSession(msg.roomCode);
        jam.setPlayers(msg.players, msg.selfPlayerId);
        jam.setConnectionStatus("connected", null);
        jam.clearAllRemoteNotes();
        engine.releaseAllRemoteNotes();

        synth.applyRemoteSnapshot(msg.state);
        for (const active of msg.activeRemoteNotes) {
          const meta = this.lookupPlayer(active.playerId);
          jam.setRemoteNoteOn(
            active.playerId,
            active.midi,
            meta.colorHex,
            meta.callsign
          );
          engine.remoteNoteOn(active.playerId, active.midi, active.velocity);
        }

        this.alignTransportFromServerAnchor(msg.state.transport, true);
        const selfMeta = this.lookupPlayer(msg.selfPlayerId);
        jam.pushOledActivityToast(
          `${selfMeta.callsign} SYNCED · ROOM ${msg.roomCode}`,
          selfMeta.colorHex
        );
        this.startPingLoop();
        break;
      }

      case "PLAYER_JOINED": {
        jam.setPlayers(msg.players);
        jam.pushOledActivityToast(
          `${msg.player.callsign} JOINED · ROOM ${this.roomCode}`,
          msg.player.colorHex
        );
        break;
      }

      case "PLAYER_LEFT": {
        const prevMeta = this.lookupPlayer(msg.playerId);
        jam.setPlayers(msg.players);
        jam.clearRemoteNotesForPlayer(msg.playerId);
        engine.releaseAllRemoteNotesForPlayer(msg.playerId);
        jam.pushOledActivityToast(
          `${prevMeta.callsign} LEFT · ROOM ${this.roomCode}`,
          prevMeta.colorHex
        );
        break;
      }

      case "PLAYER_UPDATED": {
        jam.setPlayers(msg.players);
        if (msg.player.id === jam.selfPlayerId) {
          this.initialCallsign = msg.player.callsign;
        }
        jam.pushOledActivityToast(
          `${msg.player.callsign} ONLINE`,
          msg.player.colorHex
        );
        break;
      }

      case "ROOM_FULL": {
        jam.setConnectionStatus(
          "full",
          `ROOM ${msg.roomCode} IS AT CAPACITY (${msg.maxPlayers}/4)`
        );
        break;
      }

      case "ERROR": {
        jam.showHudToast("ROOM ERROR", msg.message);
        break;
      }

      case "NOTE_ON": {
        const meta = this.lookupPlayer(msg.playerId);
        jam.setRemoteNoteOn(msg.playerId, msg.midi, meta.colorHex, meta.callsign);
        engine.remoteNoteOn(msg.playerId, msg.midi, msg.velocity);
        break;
      }

      case "NOTE_OFF": {
        jam.setRemoteNoteOff(msg.playerId, msg.midi);
        engine.remoteNoteOff(msg.playerId, msg.midi);
        break;
      }

      case "KNOB_UPDATE": {
        const meta = this.lookupPlayer(msg.playerId);
        synth.applyRemoteKnob(msg.knob, msg.value);
        jam.setRemoteKnobActivity(msg.knob, {
          playerId: msg.playerId,
          colorHex: meta.colorHex,
          callsign: meta.callsign,
          updatedAt: Date.now(),
        });
        jam.pushOledActivityToast(
          `${meta.callsign} · ${KNOB_META[msg.knob].shortLabel} ${formatKnobDisplay(
            msg.knob,
            msg.value
          )}`,
          meta.colorHex
        );
        break;
      }

      case "STEP_TOGGLE": {
        const meta = this.lookupPlayer(msg.playerId);
        synth.applyRemoteStepToggle(
          msg.lane,
          msg.stepIndex,
          msg.drumCell,
          msg.synthCell
        );
        jam.setRemoteStepFlash(msg.stepIndex, {
          playerId: msg.playerId,
          colorHex: meta.colorHex,
          lane: msg.lane,
          updatedAt: Date.now(),
        });
        jam.pushOledActivityToast(
          `${meta.callsign} · ${LANE_LABELS[msg.lane].short} #${String(
            msg.stepIndex + 1
          ).padStart(2, "0")}`,
          meta.colorHex
        );
        break;
      }

      case "GROOVE_LOAD": {
        const meta = this.lookupPlayer(msg.playerId);
        const groove = getFactoryGroove(msg.grooveId);
        synth.applyRemoteSnapshot(msg.state);
        this.alignTransportFromServerAnchor(msg.state.transport, true);
        jam.pushOledActivityToast(
          `${meta.callsign} · ${groove.shortLabel}`,
          meta.colorHex
        );
        break;
      }

      case "PATTERN_CLEAR": {
        const meta = this.lookupPlayer(msg.playerId);
        synth.applyRemotePatternClear(msg.scope, msg.lane);
        jam.pushOledActivityToast(
          `${meta.callsign} · CLR ${
            msg.scope === "all"
              ? "ALL"
              : msg.lane
                ? LANE_LABELS[msg.lane].short
                : "LANE"
          }`,
          meta.colorHex
        );
        break;
      }

      case "PARAM_UPDATE": {
        const meta = this.lookupPlayer(msg.playerId);
        synth.applyRemoteParamUpdate({
          ...(msg.bpm !== undefined ? { bpm: msg.bpm } : {}),
          ...(msg.swing !== undefined ? { swing: msg.swing } : {}),
          ...(msg.patchIndex !== undefined
            ? { patchIndex: msg.patchIndex }
            : {}),
          ...(msg.patternLength !== undefined
            ? { patternLength: msg.patternLength }
            : {}),
          ...(msg.tapeQuantize !== undefined
            ? { tapeQuantize: msg.tapeQuantize }
            : {}),
        });
        if (msg.transport) {
          this.alignTransportFromServerAnchor(msg.transport, true);
        }
        if (msg.patchIndex !== undefined) {
          jam.pushOledActivityToast(
            `${meta.callsign} · ${getPatchDefinition(msg.patchIndex).displayLabel}`,
            meta.colorHex
          );
        } else if (msg.bpm !== undefined) {
          jam.pushOledActivityToast(
            `${meta.callsign} · ${msg.bpm.toFixed(1)} BPM`,
            meta.colorHex
          );
        }
        break;
      }

      case "TAPE_EVENT_ADD": {
        const meta = this.lookupPlayer(msg.playerId);
        synth.applyRemoteTapeEvent(msg.trackId, msg.event);
        jam.pushOledActivityToast(
          `${meta.callsign} · REC T${msg.trackId + 1}`,
          meta.colorHex
        );
        break;
      }

      case "TAPE_TRACK_UPDATE": {
        const meta = this.lookupPlayer(msg.playerId);
        synth.applyRemoteTapeTrackUpdate(
          msg.action,
          msg.trackId,
          msg.value,
          msg.restoredState
        );
        jam.pushOledActivityToast(
          msg.action === "undo"
            ? `${meta.callsign} · UNDO`
            : `${meta.callsign} · T${(msg.trackId ?? 0) + 1} ${msg.action.toUpperCase()}`,
          meta.colorHex
        );
        break;
      }

      case "TRANSPORT_SYNC": {
        const meta = this.lookupPlayer(msg.playerId);
        const wasPlaying = synth.isPlaying;
        this.alignTransportFromServerAnchor(
          {
            isPlaying: msg.isPlaying,
            startedAtServerMs: msg.startedAtServerMs,
            startStep: msg.startStep,
            bpm: msg.bpm,
          },
          msg.scrubDir !== undefined || wasPlaying !== msg.isPlaying,
          msg.scrubDir
        );
        if (msg.scrubDir !== undefined) {
          jam.pushOledActivityToast(
            `${meta.callsign} · ${msg.scrubDir < 0 ? "REWIND" : "FAST FWD"}`,
            meta.colorHex
          );
        } else if (msg.playerId !== jam.selfPlayerId) {
          jam.pushOledActivityToast(
            `${meta.callsign} · ${msg.isPlaying ? "PLAY" : "STOP"}`,
            meta.colorHex
          );
        }
        break;
      }
    }
  }

  public updateCallsign(nextCallsign: string): void {
    const cleaned = nextCallsign.trim().toUpperCase().slice(0, 12);
    if (!cleaned) return;
    this.initialCallsign = cleaned;
    useJamStore.getState().setSelfCallsign(cleaned);
    this.send({ type: "CALLSIGN_UPDATE", callsign: cleaned });
  }

  public disconnect(): void {
    this.destroyed = true;
    registerJamOutboundSink(null);

    if (this.unsubscribeDrag) {
      this.unsubscribeDrag();
      this.unsubscribeDrag = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearWakeHintTimer();
    if (this.pendingParamTimer !== null) {
      window.clearTimeout(this.pendingParamTimer);
      this.pendingParamTimer = null;
    }
    (["cutoff", "resonance", "warmth", "space"] as const).forEach((k) => {
      const t = this.pendingKnobTimers[k];
      if (t !== undefined) {
        window.clearTimeout(t);
        delete this.pendingKnobTimers[k];
      }
    });

    this.stopPingLoop();

    if (this.ws) {
      try {
        this.ws.close(1000, "Client leaving room");
      } catch {
        // ignore
      }
      this.ws = null;
    }

    getAudioEngine().releaseAllRemoteNotes();
    useJamStore.getState().resetRoomState();
  }
}

let activeJamClient: JamClient | null = null;

export function setActiveJamClient(client: JamClient | null): void {
  activeJamClient = client;
}

export function getActiveJamClient(): JamClient | null {
  return activeJamClient;
}
