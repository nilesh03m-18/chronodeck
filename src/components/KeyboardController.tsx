"use client";

import { useEffect } from "react";
import { CODE_TO_SEMITONE, octaveToBaseMidi } from "@/store/keyboardMap";
import { useSynthStore } from "@/store/useSynthStore";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || target.isContentEditable;
}

export function KeyboardController() {
  useEffect(() => {
    const activeCodeToMidi = new Map<string, number>();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      const store = useSynthStore.getState();

      // Dismiss help overlay on Escape
      if (e.code === "Escape") {
        if (store.showShortcuts) {
          store.setShowShortcuts(false);
        }
        return;
      }

      // Camera shortcuts
      if (e.code === "Digit1") {
        store.setCameraPreset("studio");
        return;
      }
      if (e.code === "Digit2") {
        store.setCameraPreset("play");
        return;
      }
      if (e.code === "Digit3") {
        store.setCameraPreset("oled");
        return;
      }

      // Transport Space
      if (e.code === "Space") {
        e.preventDefault();
        store.togglePlay();
        return;
      }

      // Shortcut legend toggle (?)
      if (e.key === "?" || (e.code === "Slash" && e.shiftKey)) {
        e.preventDefault();
        store.toggleShortcuts();
        return;
      }

      // Patch switcher ([ / ])
      if (e.code === "BracketLeft") {
        store.cyclePatch(-1);
        return;
      }
      if (e.code === "BracketRight") {
        store.cyclePatch(1);
        return;
      }

      // Octave shifts
      if (e.code === "KeyZ") {
        activeCodeToMidi.clear();
        store.shiftOctave(-1);
        return;
      }
      if (e.code === "KeyX") {
        activeCodeToMidi.clear();
        store.shiftOctave(1);
        return;
      }

      // Chromatic note mapping
      const semitone = CODE_TO_SEMITONE[e.code];
      if (semitone !== undefined) {
        const midi = octaveToBaseMidi(store.octave) + semitone;
        activeCodeToMidi.set(e.code, midi);
        store.pressNote(midi);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const midi = activeCodeToMidi.get(e.code);
      if (midi !== undefined) {
        activeCodeToMidi.delete(e.code);
        useSynthStore.getState().releaseNote(midi);
      }
    };

    const handleBlur = () => {
      activeCodeToMidi.clear();
      useSynthStore.getState().releaseAllNotes();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  return null;
}
