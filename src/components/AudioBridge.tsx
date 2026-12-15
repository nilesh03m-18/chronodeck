"use client";

import { useEffect } from "react";
import { quantizeDetentIndex } from "@/audio/dspMath";
import { getAudioEngine } from "@/audio/engine";
import { initWebMidi } from "@/audio/midi";
import type { KnobId } from "@/audio/types";
import { computeAlignedTransportPhase } from "@/lib/jamClock";
import { KNOB_ORDER } from "@/store/keyboardMap";
import { useJamStore } from "@/store/jamStore";
import { useSynthStore } from "@/store/useSynthStore";

/**
 * Headless bridge connecting Zustand hardware/synth/sequencer/tape state,
 * safe autoplay unlock, dry mechanical foley, and Web MIDI into ChronoDeckAudioEngine.
 */
export function AudioBridge() {
  useEffect(() => {
    const engine = getAudioEngine();
    const initial = useSynthStore.getState();

    // Sync initial parameters, sequencer & 4-track tape looper state
    for (const id of KNOB_ORDER) {
      engine.setParameter(id, initial.knobs[id]);
    }
    engine.setPatch(initial.patchIndex);
    engine.setFoleyMuted(initial.foleyMuted);
    engine.setSequencerState({
      drumLanes: initial.drumLanes,
      synthSteps: initial.synthSteps,
      swing: initial.swing,
      patternLength: initial.patternLength,
      demoSynthEnabled: initial.isDemoGroove,
    });
    engine.setTapeState({
      tapeTracks: initial.tapeTracks,
      activeTapeTrack: initial.activeTapeTrack,
      tapeQuantize: initial.tapeQuantize,
      isRecording: initial.isRecording,
    });
    engine.seekTapeStep(initial.tapeStep);

    const unsubscribeStatus = engine.onStatusChange((status) => {
      useSynthStore.getState().setAudioStatus(status);
      if (status === "ready") {
        const jam = useJamStore.getState();
        const anchor = jam.transportSyncAnchor;
        if (
          jam.roomCode &&
          anchor &&
          anchor.isPlaying &&
          anchor.startedAtServerMs !== null
        ) {
          const synth = useSynthStore.getState();
          const aligned = computeAlignedTransportPhase({
            startedAtServerMs: anchor.startedAtServerMs,
            startStep: anchor.startStep,
            bpm: anchor.bpm,
            estimatedServerNowMs: Date.now() + jam.serverTimeOffsetMs,
            patternLength: synth.patternLength,
          });
          synth.applyRemoteTransport(true, aligned.currentTapeStep, anchor.bpm);
          engine.syncTransportPhase({
            isPlaying: true,
            bpm: anchor.bpm,
            nextTapeStep: aligned.nextTapeStep,
            delaySeconds: aligned.delaySeconds,
            forceResync: true,
          });
        }
      }
    });

    const unsubscribeTapeCommit = engine.onTapeNoteCommitted(
      (trackId, event, captureUndo) => {
        useSynthStore
          .getState()
          .commitTapeNoteEvent(trackId, event, captureUndo);
      }
    );

    // Safe gesture-gated AudioContext unlock (zero browser autoplay warnings)
    const handleFirstGesture = () => {
      void engine.unlock();
      if (engine.getStatus() === "ready") {
        window.removeEventListener("pointerdown", handleFirstGesture, true);
        window.removeEventListener("keydown", handleFirstGesture, true);
      }
    };
    window.addEventListener("pointerdown", handleFirstGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", handleFirstGesture, {
      capture: true,
      passive: true,
    });

    const lastDetents: Record<KnobId, number> = {
      cutoff: quantizeDetentIndex(initial.knobs.cutoff),
      resonance: quantizeDetentIndex(initial.knobs.resonance),
      warmth: quantizeDetentIndex(initial.knobs.warmth),
      space: quantizeDetentIndex(initial.knobs.space),
    };

    const unsubscribeStore = useSynthStore.subscribe((state, prev) => {
      // 1. Polyphonic note triggers + keycap foley
      for (const midiKey of Object.keys(state.pressedNotes)) {
        const midi = Number(midiKey);
        if (!prev.pressedNotes[midi]) {
          const velocity = state.noteVelocities[midi] ?? 0.85;
          engine.noteOn(midi, velocity);
          engine.triggerFoleyKeyDown(velocity);
        }
      }
      for (const midiKey of Object.keys(prev.pressedNotes)) {
        const midi = Number(midiKey);
        if (!state.pressedNotes[midi]) {
          engine.noteOff(midi);
          engine.triggerFoleyKeyUp();
        }
      }

      // 2. Rotary encoder parameters + 2.5% detent ticks
      for (const id of KNOB_ORDER) {
        const nextVal = state.knobs[id];
        if (nextVal !== prev.knobs[id]) {
          engine.setParameter(id, nextVal);
          const nextBucket = quantizeDetentIndex(nextVal);
          if (nextBucket !== lastDetents[id]) {
            lastDetents[id] = nextBucket;
            engine.triggerFoleyDetent();
          }
        }
      }

      // 3. Patch & foley mute sync
      if (state.patchIndex !== prev.patchIndex) {
        engine.setPatch(state.patchIndex);
        engine.triggerFoleySwitch();
      }
      if (state.foleyMuted !== prev.foleyMuted) {
        engine.setFoleyMuted(state.foleyMuted);
      }

      // 4. 7-lane sequencer + swing + pattern length sync
      if (
        state.drumLanes !== prev.drumLanes ||
        state.synthSteps !== prev.synthSteps ||
        state.swing !== prev.swing ||
        state.patternLength !== prev.patternLength ||
        state.isDemoGroove !== prev.isDemoGroove
      ) {
        engine.setSequencerState({
          drumLanes: state.drumLanes,
          synthSteps: state.synthSteps,
          swing: state.swing,
          patternLength: state.patternLength,
          demoSynthEnabled: state.isDemoGroove,
        });
      }

      // 5. 4-track tape looper & recording sync
      if (
        state.tapeTracks !== prev.tapeTracks ||
        state.activeTapeTrack !== prev.activeTapeTrack ||
        state.tapeQuantize !== prev.tapeQuantize ||
        state.isRecording !== prev.isRecording
      ) {
        engine.setTapeState({
          tapeTracks: state.tapeTracks,
          activeTapeTrack: state.activeTapeTrack,
          tapeQuantize: state.tapeQuantize,
          isRecording: state.isRecording,
        });
      }

      // 6. Transport & BPM sync
      if (state.isPlaying !== prev.isPlaying || state.bpm !== prev.bpm) {
        engine.setTransport(state.isPlaying, state.bpm);
      }

      // 7. REW / FF tape scrub seek + dry magnetic shuttle foley
      if (state.tapeScrubImpulse.version !== prev.tapeScrubImpulse.version) {
        engine.seekTapeStep(state.tapeStep);
        engine.triggerFoleyTapeScrub(state.tapeScrubImpulse.dir);
      } else if (!state.isPlaying && prev.isPlaying && state.tapeStep === 0) {
        engine.seekTapeStep(0);
      } else if (!state.isPlaying && state.tapeStep !== prev.tapeStep) {
        engine.seekTapeStep(state.tapeStep);
      }

      // 8. Mechanical switch foley on transport / sequencer / lane / OLED / finish toggles
      if (
        state.isPlaying !== prev.isPlaying ||
        state.isRecording !== prev.isRecording ||
        state.isDemoGroove !== prev.isDemoGroove ||
        state.finish !== prev.finish ||
        state.drumLanes !== prev.drumLanes ||
        state.synthSteps !== prev.synthSteps ||
        state.selectedLane !== prev.selectedLane ||
        state.activeTapeTrack !== prev.activeTapeTrack ||
        state.tapeQuantize !== prev.tapeQuantize ||
        state.oledMode !== prev.oledMode ||
        state.undoStack.length < prev.undoStack.length
      ) {
        engine.triggerFoleySwitch();
      }
    });

    // Optional non-blocking Web MIDI input
    const disposeMidi = initWebMidi({
      onNoteOn: (midi, velocity) => {
        void engine.unlock();
        useSynthStore.getState().pressNote(midi, velocity);
      },
      onNoteOff: (midi) => {
        useSynthStore.getState().releaseNote(midi);
      },
      onCC: (knobId, value) => {
        useSynthStore.getState().setKnobValue(knobId, value);
      },
      onDeviceCountChange: (count) => {
        useSynthStore.getState().setMidiDeviceCount(count);
      },
    });

    return () => {
      window.removeEventListener("pointerdown", handleFirstGesture, true);
      window.removeEventListener("keydown", handleFirstGesture, true);
      unsubscribeStatus();
      unsubscribeTapeCommit();
      unsubscribeStore();
      disposeMidi();
    };
  }, []);

  return null;
}
