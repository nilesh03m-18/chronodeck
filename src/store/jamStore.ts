import { create } from "zustand";
import type { KnobId } from "@/audio/types";
import type { JamPlayer } from "@/lib/jamProtocol";
import type { SequencerLaneId } from "@/store/sequencerTypes";

export type JamConnectionStatus =
  | "offline"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "full"
  | "error";

export interface RemoteNotePresence {
  playerId: string;
  midi: number;
  colorHex: string;
  callsign: string;
}

export interface RemoteKnobPresence {
  playerId: string;
  colorHex: string;
  callsign: string;
  updatedAt: number;
}

export interface RemoteStepFlash {
  playerId: string;
  colorHex: string;
  lane: SequencerLaneId;
  updatedAt: number;
}

export interface OledActivityToast {
  text: string;
  colorHex: string;
  createdAt: number;
}

export interface HudToast {
  title: string;
  detail: string;
  createdAt: number;
}

export interface TransportSyncAnchor {
  isPlaying: boolean;
  startedAtServerMs: number | null;
  startStep: number;
  bpm: number;
  version: number;
}

export interface JamState {
  roomCode: string | null;
  connectionStatus: JamConnectionStatus;
  errorMessage: string | null;
  reconnectAttempt: number;
  isServerWaking: boolean;
  selfPlayerId: string | null;
  callsign: string;
  players: JamPlayer[];
  pingMs: number | null;
  serverTimeOffsetMs: number;
  remoteNotes: Record<string, RemoteNotePresence>;
  remoteNotesByMidi: Record<number, RemoteNotePresence>;
  remoteKnobActivity: Record<KnobId, RemoteKnobPresence | null>;
  remoteStepFlash: Record<number, RemoteStepFlash | null>;
  oledActivityToast: OledActivityToast | null;
  hudToast: HudToast | null;
  transportSyncAnchor: TransportSyncAnchor | null;

  setRoomSession: (roomCode: string, callsign?: string) => void;
  setConnectionStatus: (
    status: JamConnectionStatus,
    errorMessage?: string | null
  ) => void;
  setReconnectState: (attempt: number, waking: boolean) => void;
  setServerWaking: (waking: boolean) => void;
  setPlayers: (players: JamPlayer[], selfPlayerId?: string | null) => void;
  setSelfCallsign: (callsign: string) => void;
  updateClockSync: (pingMs: number, serverTimeOffsetMs: number) => void;
  setRemoteNoteOn: (
    playerId: string,
    midi: number,
    colorHex: string,
    callsign: string
  ) => void;
  setRemoteNoteOff: (playerId: string, midi: number) => void;
  clearRemoteNotesForPlayer: (playerId: string) => void;
  clearAllRemoteNotes: () => void;
  setRemoteKnobActivity: (
    knob: KnobId,
    presence: RemoteKnobPresence | null
  ) => void;
  setRemoteStepFlash: (stepIndex: number, flash: RemoteStepFlash | null) => void;
  pushOledActivityToast: (text: string, colorHex: string) => void;
  showHudToast: (title: string, detail: string) => void;
  clearHudToast: () => void;
  setTransportSyncAnchor: (
    anchor: Omit<TransportSyncAnchor, "version"> | null
  ) => void;
  resetRoomState: () => void;
}

export function makeRemoteNoteKey(playerId: string, midi: number): string {
  return `${playerId}:${midi}`;
}

function rebuildNotesByMidi(
  remoteNotes: Record<string, RemoteNotePresence>
): Record<number, RemoteNotePresence> {
  const byMidi: Record<number, RemoteNotePresence> = {};
  for (const key of Object.keys(remoteNotes)) {
    const entry = remoteNotes[key];
    if (entry) {
      byMidi[entry.midi] = entry;
    }
  }
  return byMidi;
}

const EMPTY_KNOB_ACTIVITY: Record<KnobId, RemoteKnobPresence | null> = {
  cutoff: null,
  resonance: null,
  warmth: null,
  space: null,
};

export const useJamStore = create<JamState>((set) => ({
  roomCode: null,
  connectionStatus: "offline",
  errorMessage: null,
  reconnectAttempt: 0,
  isServerWaking: false,
  selfPlayerId: null,
  callsign: "",
  players: [],
  pingMs: null,
  serverTimeOffsetMs: 0,
  remoteNotes: {},
  remoteNotesByMidi: {},
  remoteKnobActivity: { ...EMPTY_KNOB_ACTIVITY },
  remoteStepFlash: {},
  oledActivityToast: null,
  hudToast: null,
  transportSyncAnchor: null,

  setRoomSession: (roomCode, callsign) =>
    set((state) => ({
      roomCode,
      callsign: callsign ?? state.callsign,
      errorMessage: null,
    })),

  setConnectionStatus: (connectionStatus, errorMessage = null) =>
    set((state) => ({
      connectionStatus,
      errorMessage,
      ...(connectionStatus === "connected" || connectionStatus === "offline"
        ? { reconnectAttempt: 0, isServerWaking: false }
        : {
            reconnectAttempt: state.reconnectAttempt,
            isServerWaking: state.isServerWaking,
          }),
    })),

  setReconnectState: (reconnectAttempt, isServerWaking) =>
    set({ reconnectAttempt, isServerWaking }),

  setServerWaking: (isServerWaking) => set({ isServerWaking }),

  setPlayers: (players, selfPlayerId) =>
    set((state) => {
      const resolvedSelfId =
        selfPlayerId !== undefined ? selfPlayerId : state.selfPlayerId;
      const selfPlayer = resolvedSelfId
        ? players.find((p) => p.id === resolvedSelfId)
        : undefined;
      return {
        players,
        ...(selfPlayerId !== undefined ? { selfPlayerId } : {}),
        ...(selfPlayer ? { callsign: selfPlayer.callsign } : {}),
      };
    }),

  setSelfCallsign: (callsign) => set({ callsign }),

  updateClockSync: (pingMs, serverTimeOffsetMs) =>
    set({ pingMs, serverTimeOffsetMs }),

  setRemoteNoteOn: (playerId, midi, colorHex, callsign) =>
    set((state) => {
      const key = makeRemoteNoteKey(playerId, midi);
      const nextNotes = {
        ...state.remoteNotes,
        [key]: { playerId, midi, colorHex, callsign },
      };
      return {
        remoteNotes: nextNotes,
        remoteNotesByMidi: {
          ...state.remoteNotesByMidi,
          [midi]: { playerId, midi, colorHex, callsign },
        },
      };
    }),

  setRemoteNoteOff: (playerId, midi) =>
    set((state) => {
      const key = makeRemoteNoteKey(playerId, midi);
      if (!state.remoteNotes[key]) return state;
      const nextNotes = { ...state.remoteNotes };
      delete nextNotes[key];
      return {
        remoteNotes: nextNotes,
        remoteNotesByMidi: rebuildNotesByMidi(nextNotes),
      };
    }),

  clearRemoteNotesForPlayer: (playerId) =>
    set((state) => {
      const prefix = `${playerId}:`;
      let changed = false;
      const nextNotes: Record<string, RemoteNotePresence> = {};
      for (const key of Object.keys(state.remoteNotes)) {
        const entry = state.remoteNotes[key];
        if (!entry) continue;
        if (key.startsWith(prefix)) {
          changed = true;
        } else {
          nextNotes[key] = entry;
        }
      }
      if (!changed) return state;
      return {
        remoteNotes: nextNotes,
        remoteNotesByMidi: rebuildNotesByMidi(nextNotes),
      };
    }),

  clearAllRemoteNotes: () => set({ remoteNotes: {}, remoteNotesByMidi: {} }),

  setRemoteKnobActivity: (knob, presence) =>
    set((state) => ({
      remoteKnobActivity: {
        ...state.remoteKnobActivity,
        [knob]: presence,
      },
    })),

  setRemoteStepFlash: (stepIndex, flash) =>
    set((state) => ({
      remoteStepFlash: {
        ...state.remoteStepFlash,
        [stepIndex]: flash,
      },
    })),

  pushOledActivityToast: (text, colorHex) =>
    set({
      oledActivityToast: {
        text,
        colorHex,
        createdAt: Date.now(),
      },
    }),

  showHudToast: (title, detail) =>
    set({
      hudToast: {
        title,
        detail,
        createdAt: Date.now(),
      },
    }),

  clearHudToast: () => set({ hudToast: null }),

  setTransportSyncAnchor: (anchor) =>
    set((state) => ({
      transportSyncAnchor: anchor
        ? {
            ...anchor,
            version: (state.transportSyncAnchor?.version ?? 0) + 1,
          }
        : null,
    })),

  resetRoomState: () =>
    set({
      roomCode: null,
      connectionStatus: "offline",
      errorMessage: null,
      reconnectAttempt: 0,
      isServerWaking: false,
      selfPlayerId: null,
      players: [],
      pingMs: null,
      serverTimeOffsetMs: 0,
      remoteNotes: {},
      remoteNotesByMidi: {},
      remoteKnobActivity: { ...EMPTY_KNOB_ACTIVITY },
      remoteStepFlash: {},
      oledActivityToast: null,
      transportSyncAnchor: null,
    }),
}));
