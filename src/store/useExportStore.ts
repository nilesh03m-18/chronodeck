import { create } from "zustand";

export type WavCaptureMode = "idle" | "loop-4" | "loop-8" | "live";

interface ExportState {
  wavMode: WavCaptureMode;
  wavElapsedSec: number;
  wavTargetSec: number | null;
  wavPeak: number;
  isCapturingSnapshot: boolean;

  startWavStatus: (mode: Exclude<WavCaptureMode, "idle">, targetSec: number | null) => void;
  updateWavProgress: (elapsedSec: number, peak: number) => void;
  resetWavStatus: () => void;
  setCapturingSnapshot: (capturing: boolean) => void;
}

export const useExportStore = create<ExportState>((set) => ({
  wavMode: "idle",
  wavElapsedSec: 0,
  wavTargetSec: null,
  wavPeak: 0,
  isCapturingSnapshot: false,

  startWavStatus: (wavMode, wavTargetSec) =>
    set({
      wavMode,
      wavElapsedSec: 0,
      wavTargetSec,
      wavPeak: 0,
    }),

  updateWavProgress: (wavElapsedSec, wavPeak) =>
    set({
      wavElapsedSec,
      wavPeak,
    }),

  resetWavStatus: () =>
    set({
      wavMode: "idle",
      wavElapsedSec: 0,
      wavTargetSec: null,
      wavPeak: 0,
    }),

  setCapturingSnapshot: (isCapturingSnapshot) => set({ isCapturingSnapshot }),
}));
