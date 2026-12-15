"use client";

import { X } from "lucide-react";
import { octaveToBaseMidi } from "@/store/keyboardMap";
import { useSynthStore } from "@/store/useSynthStore";

interface HelpOverlayProps {
  open: boolean;
  onClose: () => void;
}

interface KeycapDef {
  keyLabel: string;
  noteLabel: string;
  semitone: number | null;
}

// 10 natural keys (A..;)
const NATURAL_ROW: readonly KeycapDef[] = [
  { keyLabel: "A", noteLabel: "C", semitone: 0 },
  { keyLabel: "S", noteLabel: "D", semitone: 2 },
  { keyLabel: "D", noteLabel: "E", semitone: 4 },
  { keyLabel: "F", noteLabel: "F", semitone: 5 },
  { keyLabel: "G", noteLabel: "G", semitone: 7 },
  { keyLabel: "H", noteLabel: "A", semitone: 9 },
  { keyLabel: "J", noteLabel: "B", semitone: 11 },
  { keyLabel: "K", noteLabel: "C+1", semitone: 12 },
  { keyLabel: "L", noteLabel: "D+1", semitone: 14 },
  { keyLabel: ";", noteLabel: "E+1", semitone: 16 },
];

// Sharp/flat circular keys aligned above the gaps between natural keys
const SHARP_SLOTS: readonly (KeycapDef | null)[] = [
  { keyLabel: "W", noteLabel: "C#", semitone: 1 },
  { keyLabel: "E", noteLabel: "D#", semitone: 3 },
  null,
  { keyLabel: "T", noteLabel: "F#", semitone: 6 },
  { keyLabel: "Y", noteLabel: "G#", semitone: 8 },
  { keyLabel: "U", noteLabel: "A#", semitone: 10 },
  null,
  { keyLabel: "O", noteLabel: "C#+", semitone: 13 },
  { keyLabel: "P", noteLabel: "D#+", semitone: 15 },
];

export function HelpOverlay({ open, onClose }: HelpOverlayProps) {
  const octave = useSynthStore((s) => s.octave);
  const pressedNotes = useSynthStore((s) => s.pressedNotes);
  const demoActiveNote = useSynthStore((s) => s.demoActiveNote);
  const midiDeviceCount = useSynthStore((s) => s.midiDeviceCount);

  if (!open) return null;

  const baseMidi = octaveToBaseMidi(octave);
  const isSemitoneActive = (semitone: number | null): boolean => {
    if (semitone === null) return false;
    const midi = baseMidi + semitone;
    return Boolean(pressedNotes[midi]) || demoActiveNote === midi;
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#06080A]/55 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="ChronoDeck MK-I Controls and Keymap"
    >
      <div
        className="animate-hud-modal w-full max-w-[620px] rounded-[6px] border border-white/[0.10] bg-[#101317]/92 p-5 font-mono text-[#ECEEF2] backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
          <div className="flex items-center gap-3">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FF5500]" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              CHRONODECK // MK-I
            </span>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#8A9099]">
              CONTROL &amp; KEYMAP SPEC
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {midiDeviceCount > 0 && (
              <span className="rounded-[4px] border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-0.5 text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#5BB98C]">
                MIDI ×{midiDeviceCount}
              </span>
            )}
            <span className="rounded-[4px] border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#8A9099]">
              OCT {octave}
            </span>
            <span className="hidden rounded-[4px] border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#717882] sm:inline-block">
              ESC
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close help overlay"
              className="cursor-pointer rounded-[4px] border border-white/[0.08] bg-white/[0.04] p-1 text-[#8A9099] transition-colors hover:border-white/[0.16] hover:text-[#ECEEF2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Visual QWERTY-to-Piano Keycap Diagram */}
        <div className="mt-4 rounded-[5px] border border-white/[0.08] bg-[#0B0D0F]/75 p-4">
          <div className="mb-3 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#8A9099]">
            <span>KEYBOARD LAYOUT</span>
            <span className="tabular-nums text-[#717882]">
              MIDI {baseMidi}–{baseMidi + 23}
            </span>
          </div>

          <div className="mx-auto max-w-[532px]">
            {/* Sharp/Flat Circular Keys */}
            <div className="mb-2 grid grid-cols-10 gap-1.5 pl-6">
              {SHARP_SLOTS.map((slot, idx) => {
                if (!slot) {
                  return <div key={idx} className="h-10" aria-hidden="true" />;
                }
                const active = isSemitoneActive(slot.semitone);
                return (
                  <div
                    key={slot.keyLabel}
                    className={`flex h-10 w-10 flex-col items-center justify-center rounded-full border transition-colors ${
                      active
                        ? "border-[#FF5500] bg-[#FF5500] text-[#111317]"
                        : "border-white/[0.16] bg-[#090B0E] text-[#ECEEF2]"
                    }`}
                  >
                    <span className="text-[11px] font-semibold leading-none">
                      {slot.keyLabel}
                    </span>
                    <span
                      className={`mt-0.5 text-[8px] leading-none tracking-wider ${
                        active ? "text-[#111317]/80" : "text-[#717882]"
                      }`}
                    >
                      {slot.noteLabel}
                    </span>
                  </div>
                );
              })}
              <div className="h-10" aria-hidden="true" />
            </div>

            {/* Natural Rectangular Rounded Keys */}
            <div className="grid grid-cols-10 gap-1.5">
              {NATURAL_ROW.map((keycap) => {
                const active = isSemitoneActive(keycap.semitone);
                return (
                  <div
                    key={keycap.keyLabel}
                    className={`flex h-14 flex-col items-center justify-between rounded-[4px] border py-2 transition-colors ${
                      active
                        ? "border-[#FF5500] bg-[#FF5500] text-[#111317]"
                        : "border-white/[0.12] bg-white/[0.04] text-[#ECEEF2]"
                    }`}
                  >
                    <span className="text-[11px] font-semibold leading-none">
                      {keycap.keyLabel}
                    </span>
                    <span
                      className={`text-[9px] leading-none tracking-wider ${
                        active ? "text-[#111317]/85" : "text-[#8A9099]"
                      }`}
                    >
                      {keycap.noteLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 2x2 Technical Control Spec Grid */}
        <div className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-[5px] border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2">
          <div className="bg-[#101317] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              TRANSPORT &amp; LOOPER
            </div>
            <div className="mt-1 text-[10px] uppercase tracking-[0.12em] text-[#8A9099]">
              SPACE PLAY/STOP · R RECORD ARM · CTRL+Z UNDO
            </div>
          </div>
          <div className="bg-[#101317] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              OLED &amp; ENCODERS
            </div>
            <div className="mt-1 text-[10px] uppercase tracking-[0.12em] text-[#8A9099]">
              TAB / CLICK OLED MODE · DRAG / SCROLL KNOBS
            </div>
          </div>
          <div className="bg-[#101317] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              OCTAVE, PATCH &amp; MIDI
            </div>
            <div className="mt-1 text-[10px] uppercase tracking-[0.12em] text-[#8A9099]">
              Z/X OCTAVE · [ / ] PATCH · MIDI CC 74/71/73/91
            </div>
          </div>
          <div className="bg-[#101317] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              SHARE, .WAV &amp; TOUCH
            </div>
            <div className="mt-1 text-[10px] uppercase tracking-[0.12em] text-[#8A9099]">
              SHARE ?P=URL / 16-BIT .WAV / PNG · MULTI-TOUCH CHORDS
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-3.5 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#717882]">
          <span>1–3 CAMERA · 24-KEY · 16-STEP SEQUENCER</span>
          <span>PRESS ESC OR ? TO DISMISS</span>
        </div>
      </div>
    </div>
  );
}
