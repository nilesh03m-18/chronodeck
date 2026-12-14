import { create } from "zustand";

interface TelemetryState {
  fps: number;
  dpr: number;
  setTelemetry: (fps: number, dpr: number) => void;
}

export const useTelemetryStore = create<TelemetryState>((set) => ({
  fps: 60,
  dpr: 1,
  setTelemetry: (fps, dpr) => set({ fps, dpr }),
}));
