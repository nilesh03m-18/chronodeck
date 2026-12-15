import type { KnobId, SynthPatchId, SynthPatchParams } from "@/audio/types";
import {
  cloneDrumLanes,
  cloneSynthSteps,
  cloneTapeTracks,
  createInitialTapeTracks,
  getFactoryGroove,
} from "@/store/factoryGrooves";
import { KNOB_META } from "@/store/keyboardMap";
import {
  DRUM_LANE_ORDER,
  type DrumLanesState,
  type DrumStepCell,
  type FactoryGrooveId,
  MAX_BPM,
  MAX_PATTERN_LENGTH,
  MAX_SWING,
  MIN_BPM,
  MIN_PATTERN_LENGTH,
  MIN_SWING,
  SEQUENCER_LANE_ORDER,
  SEQUENCER_STEPS,
  type SequencerLaneId,
  type SynthStepCell,
  type TapeNoteEvent,
  type TapeTrackId,
  type TapeTracksTuple,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 4;
export const MAX_PLAYERS_PER_ROOM = 4;
export const MIN_MIDI = 24;
export const MAX_MIDI = 108;

export const PLAYER_PALETTE: readonly [string, string, string, string] = [
  "#FF5500",
  "#2563EB",
  "#10B981",
  "#EAB308",
];

export const DEFAULT_CALLSIGNS: readonly [string, string, string, string] = [
  "OP-01",
  "OP-02",
  "OP-03",
  "OP-04",
];

const ROOM_CHAR_SET = new Set(ROOM_CODE_ALPHABET.split(""));
const KNOB_ID_SET = new Set<KnobId>(["cutoff", "resonance", "warmth", "space"]);
const LANE_ID_SET = new Set<SequencerLaneId>(SEQUENCER_LANE_ORDER);
const GROOVE_ID_SET = new Set<FactoryGrooveId>([
  "night-drive",
  "tokyo-tape",
  "acid-field",
]);
const PATCH_ID_SET = new Set<SynthPatchId>([0, 1, 2, 3]);
const TRACK_ID_SET = new Set<TapeTrackId>([0, 1, 2, 3]);

export type JamPlayerSlot = 0 | 1 | 2 | 3;

export interface JamPlayer {
  id: string;
  slot: JamPlayerSlot;
  callsign: string;
  colorHex: string;
  joinedAt: number;
}

export interface TransportSnapshot {
  isPlaying: boolean;
  startedAtServerMs: number | null;
  startStep: number;
  bpm: number;
}

export interface RoomSynthSnapshot {
  knobs: SynthPatchParams;
  patchIndex: SynthPatchId;
  bpm: number;
  swing: number;
  patternLength: number;
  activeGrooveId: FactoryGrooveId | null;
  drumLanes: DrumLanesState;
  synthSteps: SynthStepCell[];
  tapeTracks: TapeTracksTuple;
  tapeQuantize: boolean;
  transport: TransportSnapshot;
}

export interface RemoteActiveNote {
  playerId: string;
  midi: number;
  velocity: number;
  patchIndex: SynthPatchId;
}

export type ClientJamMessage =
  | {
      type: "JOIN_ROOM";
      roomCode: string;
      callsign?: string;
      initialState?: RoomSynthSnapshot;
    }
  | { type: "PING"; clientSentAt: number }
  | { type: "CALLSIGN_UPDATE"; callsign: string }
  | {
      type: "NOTE_ON";
      midi: number;
      velocity: number;
      patchIndex: SynthPatchId;
    }
  | { type: "NOTE_OFF"; midi: number }
  | { type: "KNOB_UPDATE"; knob: KnobId; value: number }
  | {
      type: "STEP_TOGGLE";
      lane: SequencerLaneId;
      stepIndex: number;
      drumCell?: DrumStepCell;
      synthCell?: SynthStepCell;
    }
  | { type: "GROOVE_LOAD"; grooveId: FactoryGrooveId }
  | { type: "PATTERN_CLEAR"; scope: "lane" | "all"; lane?: SequencerLaneId }
  | {
      type: "PARAM_UPDATE";
      bpm?: number;
      swing?: number;
      patchIndex?: SynthPatchId;
      patternLength?: number;
      tapeQuantize?: boolean;
    }
  | { type: "TAPE_EVENT_ADD"; trackId: TapeTrackId; event: TapeNoteEvent }
  | {
      type: "TAPE_TRACK_UPDATE";
      action: "mute" | "solo" | "clear" | "undo";
      trackId?: TapeTrackId;
      value?: boolean;
    }
  | {
      type: "TRANSPORT_SYNC";
      isPlaying: boolean;
      startStep?: number;
      bpm?: number;
      scrubDir?: -1 | 1;
    };

export type ServerJamMessage =
  | {
      type: "ROOM_STATE";
      roomCode: string;
      selfPlayerId: string;
      players: JamPlayer[];
      state: RoomSynthSnapshot;
      activeRemoteNotes: RemoteActiveNote[];
      serverNow: number;
    }
  | { type: "PLAYER_JOINED"; player: JamPlayer; players: JamPlayer[] }
  | {
      type: "PLAYER_LEFT";
      playerId: string;
      players: JamPlayer[];
      releasedNotes: number[];
    }
  | { type: "PLAYER_UPDATED"; player: JamPlayer; players: JamPlayer[] }
  | { type: "ROOM_FULL"; roomCode: string; maxPlayers: number }
  | { type: "ERROR"; code: string; message: string }
  | { type: "PONG"; clientSentAt: number; serverNow: number }
  | {
      type: "NOTE_ON";
      playerId: string;
      midi: number;
      velocity: number;
      patchIndex: SynthPatchId;
    }
  | { type: "NOTE_OFF"; playerId: string; midi: number }
  | { type: "KNOB_UPDATE"; playerId: string; knob: KnobId; value: number }
  | {
      type: "STEP_TOGGLE";
      playerId: string;
      lane: SequencerLaneId;
      stepIndex: number;
      drumCell?: DrumStepCell;
      synthCell?: SynthStepCell;
    }
  | {
      type: "GROOVE_LOAD";
      playerId: string;
      grooveId: FactoryGrooveId;
      state: RoomSynthSnapshot;
    }
  | {
      type: "PATTERN_CLEAR";
      playerId: string;
      scope: "lane" | "all";
      lane?: SequencerLaneId;
    }
  | {
      type: "PARAM_UPDATE";
      playerId: string;
      bpm?: number;
      swing?: number;
      patchIndex?: SynthPatchId;
      patternLength?: number;
      tapeQuantize?: boolean;
      transport?: TransportSnapshot;
    }
  | {
      type: "TAPE_EVENT_ADD";
      playerId: string;
      trackId: TapeTrackId;
      event: TapeNoteEvent;
    }
  | {
      type: "TAPE_TRACK_UPDATE";
      playerId: string;
      action: "mute" | "solo" | "clear" | "undo";
      trackId?: TapeTrackId;
      value?: boolean;
      restoredState?: RoomSynthSnapshot;
    }
  | {
      type: "TRANSPORT_SYNC";
      playerId: string;
      isPlaying: boolean;
      startedAtServerMs: number | null;
      startStep: number;
      bpm: number;
      scrubDir?: -1 | 1;
    };

export function generateRoomCode(): string {
  const len = ROOM_CODE_ALPHABET.length;
  let out = "";
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const buf = new Uint8Array(ROOM_CODE_LENGTH);
    globalThis.crypto.getRandomValues(buf);
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const idx = (buf[i] ?? 0) % len;
      out += ROOM_CODE_ALPHABET[idx] ?? "X";
    }
    return out;
  }
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(Math.random() * len);
    out += ROOM_CODE_ALPHABET[idx] ?? "X";
  }
  return out;
}

export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase();
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (!ch || !ROOM_CHAR_SET.has(ch)) {
      return null;
    }
  }
  return cleaned;
}

export function sanitizeCallsign(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9 _-]/g, "")
    .slice(0, 12)
    .trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function isValidMidi(n: unknown): n is number {
  return (
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= MIN_MIDI &&
    n <= MAX_MIDI
  );
}

export function isValidBpm(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= MIN_BPM && n <= MAX_BPM;
}

export function isValidStepIndex(n: unknown): n is number {
  return (
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= 0 &&
    n < SEQUENCER_STEPS
  );
}

export function isValidTapeStep(n: unknown): n is number {
  return (
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= 0 &&
    n < TAPE_TOTAL_STEPS
  );
}

export function clampKnobValue(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function clampVelocity(n: number): number {
  if (!Number.isFinite(n)) return 0.85;
  return Math.min(1, Math.max(0, n));
}

export function clampBpm(n: number): number {
  if (!Number.isFinite(n)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(n * 10) / 10));
}

export function clampSwing(n: number): number {
  if (!Number.isFinite(n)) return 10;
  return Math.min(MAX_SWING, Math.max(MIN_SWING, Math.round(n)));
}

export function clampPatternLength(n: number): number {
  if (!Number.isFinite(n)) return SEQUENCER_STEPS;
  return Math.min(MAX_PATTERN_LENGTH, Math.max(MIN_PATTERN_LENGTH, Math.round(n)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidKnobId(v: unknown): v is KnobId {
  return typeof v === "string" && KNOB_ID_SET.has(v as KnobId);
}

function isValidLaneId(v: unknown): v is SequencerLaneId {
  return typeof v === "string" && LANE_ID_SET.has(v as SequencerLaneId);
}

function isValidGrooveId(v: unknown): v is FactoryGrooveId {
  return typeof v === "string" && GROOVE_ID_SET.has(v as FactoryGrooveId);
}

function isValidPatchId(v: unknown): v is SynthPatchId {
  return typeof v === "number" && PATCH_ID_SET.has(v as SynthPatchId);
}

function isValidTrackId(v: unknown): v is TapeTrackId {
  return typeof v === "number" && TRACK_ID_SET.has(v as TapeTrackId);
}

function sanitizeDrumCell(raw: unknown): DrumStepCell | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.active !== "boolean") return null;
  const velocity = isFiniteNumber(raw.velocity)
    ? clampVelocity(raw.velocity)
    : 0.85;
  const accent = typeof raw.accent === "boolean" ? raw.accent : false;
  return { active: raw.active, velocity, accent };
}

function sanitizeSynthCell(raw: unknown): SynthStepCell | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.active !== "boolean") return null;
  if (!Array.isArray(raw.notes)) return null;
  const notes: number[] = [];
  for (let i = 0; i < raw.notes.length && notes.length < 8; i++) {
    const m = raw.notes[i];
    if (isValidMidi(m)) {
      notes.push(m);
    }
  }
  const velocity = isFiniteNumber(raw.velocity)
    ? clampVelocity(raw.velocity)
    : 0.78;
  const gateSteps = isFiniteNumber(raw.gateSteps)
    ? Math.min(16, Math.max(0.25, raw.gateSteps))
    : 1.4;
  return {
    active: raw.active,
    notes,
    velocity,
    gateSteps,
  };
}

function sanitizeTapeEvent(raw: unknown): TapeNoteEvent | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.length === 0 || raw.id.length > 64) {
    return null;
  }
  if (!isFiniteNumber(raw.takeId)) return null;
  if (!isValidMidi(raw.midi)) return null;
  if (!isFiniteNumber(raw.velocity)) return null;
  if (!isValidPatchId(raw.patchIndex)) return null;
  if (!isFiniteNumber(raw.startStep) || !isFiniteNumber(raw.durationSteps)) {
    return null;
  }

  const wrappedStart =
    ((raw.startStep % TAPE_TOTAL_STEPS) + TAPE_TOTAL_STEPS) % TAPE_TOTAL_STEPS;
  const durationSteps = Math.min(
    TAPE_TOTAL_STEPS,
    Math.max(0.25, raw.durationSteps)
  );

  return {
    id: raw.id,
    takeId: Math.max(0, Math.trunc(raw.takeId)),
    midi: raw.midi,
    velocity: clampVelocity(raw.velocity),
    patchIndex: raw.patchIndex,
    startStep: Math.round(wrappedStart * 1000) / 1000,
    durationSteps: Math.round(durationSteps * 1000) / 1000,
  };
}

export function createDefaultRoomSynthSnapshot(): RoomSynthSnapshot {
  const initialGroove = getFactoryGroove("night-drive");
  return {
    knobs: {
      cutoff: KNOB_META.cutoff.defaultValue,
      resonance: KNOB_META.resonance.defaultValue,
      warmth: KNOB_META.warmth.defaultValue,
      space: KNOB_META.space.defaultValue,
    },
    patchIndex: initialGroove.patchIndex,
    bpm: initialGroove.bpm,
    swing: initialGroove.swing,
    patternLength: initialGroove.patternLength,
    activeGrooveId: initialGroove.id,
    drumLanes: cloneDrumLanes(initialGroove.drumLanes),
    synthSteps: cloneSynthSteps(initialGroove.synthSteps),
    tapeTracks: createInitialTapeTracks(),
    tapeQuantize: true,
    transport: {
      isPlaying: false,
      startedAtServerMs: null,
      startStep: 0,
      bpm: initialGroove.bpm,
    },
  };
}

export function cloneRoomSynthSnapshot(
  snapshot: RoomSynthSnapshot
): RoomSynthSnapshot {
  return {
    knobs: { ...snapshot.knobs },
    patchIndex: snapshot.patchIndex,
    bpm: snapshot.bpm,
    swing: snapshot.swing,
    patternLength: snapshot.patternLength,
    activeGrooveId: snapshot.activeGrooveId,
    drumLanes: cloneDrumLanes(snapshot.drumLanes),
    synthSteps: cloneSynthSteps(snapshot.synthSteps),
    tapeTracks: cloneTapeTracks(snapshot.tapeTracks),
    tapeQuantize: snapshot.tapeQuantize,
    transport: { ...snapshot.transport },
  };
}

export function sanitizeRoomSynthSnapshot(raw: unknown): RoomSynthSnapshot {
  const base = createDefaultRoomSynthSnapshot();
  if (!isRecord(raw)) return base;

  if (isRecord(raw.knobs)) {
    if (isFiniteNumber(raw.knobs.cutoff)) {
      base.knobs.cutoff = clampKnobValue(raw.knobs.cutoff);
    }
    if (isFiniteNumber(raw.knobs.resonance)) {
      base.knobs.resonance = clampKnobValue(raw.knobs.resonance);
    }
    if (isFiniteNumber(raw.knobs.warmth)) {
      base.knobs.warmth = clampKnobValue(raw.knobs.warmth);
    }
    if (isFiniteNumber(raw.knobs.space)) {
      base.knobs.space = clampKnobValue(raw.knobs.space);
    }
  }

  if (isValidPatchId(raw.patchIndex)) {
    base.patchIndex = raw.patchIndex;
  }
  if (isFiniteNumber(raw.bpm)) {
    base.bpm = clampBpm(raw.bpm);
  }
  if (isFiniteNumber(raw.swing)) {
    base.swing = clampSwing(raw.swing);
  }
  if (isFiniteNumber(raw.patternLength)) {
    base.patternLength = clampPatternLength(raw.patternLength);
  }
  if (raw.activeGrooveId === null || isValidGrooveId(raw.activeGrooveId)) {
    base.activeGrooveId = raw.activeGrooveId;
  }
  if (typeof raw.tapeQuantize === "boolean") {
    base.tapeQuantize = raw.tapeQuantize;
  }

  if (isRecord(raw.drumLanes)) {
    for (const voice of DRUM_LANE_ORDER) {
      const candidateRow = raw.drumLanes[voice];
      if (!Array.isArray(candidateRow)) continue;
      for (let i = 0; i < SEQUENCER_STEPS; i++) {
        const sanitized = sanitizeDrumCell(candidateRow[i]);
        if (sanitized) {
          base.drumLanes[voice][i] = sanitized;
        }
      }
    }
  }

  if (Array.isArray(raw.synthSteps)) {
    for (let i = 0; i < SEQUENCER_STEPS; i++) {
      const sanitized = sanitizeSynthCell(raw.synthSteps[i]);
      if (sanitized) {
        base.synthSteps[i] = sanitized;
      }
    }
  }

  if (Array.isArray(raw.tapeTracks)) {
    for (const id of [0, 1, 2, 3] as const) {
      const rawTrk = raw.tapeTracks[id];
      const targetTrk = base.tapeTracks[id];
      if (!isRecord(rawTrk)) continue;
      if (typeof rawTrk.muted === "boolean") targetTrk.muted = rawTrk.muted;
      if (typeof rawTrk.solo === "boolean") targetTrk.solo = rawTrk.solo;
      if (Array.isArray(rawTrk.events)) {
        const cleanedEvents: TapeNoteEvent[] = [];
        for (
          let i = 0;
          i < rawTrk.events.length && cleanedEvents.length < 512;
          i++
        ) {
          const ev = sanitizeTapeEvent(rawTrk.events[i]);
          if (ev) cleanedEvents.push(ev);
        }
        targetTrk.events = cleanedEvents;
      }
    }
  }

  if (isRecord(raw.transport)) {
    const startStep = isFiniteNumber(raw.transport.startStep)
      ? ((Math.trunc(raw.transport.startStep) % TAPE_TOTAL_STEPS) +
          TAPE_TOTAL_STEPS) %
        TAPE_TOTAL_STEPS
      : 0;
    const tBpm = isFiniteNumber(raw.transport.bpm)
      ? clampBpm(raw.transport.bpm)
      : base.bpm;
    const isPlaying = raw.transport.isPlaying === true;
    const startedAtServerMs =
      isPlaying && isFiniteNumber(raw.transport.startedAtServerMs)
        ? raw.transport.startedAtServerMs
        : null;
    base.transport = {
      isPlaying: isPlaying && startedAtServerMs !== null,
      startedAtServerMs,
      startStep,
      bpm: tBpm,
    };
  } else {
    base.transport.bpm = base.bpm;
  }

  return base;
}

export type ParseClientResult =
  | { ok: true; message: ClientJamMessage }
  | { ok: false; error: string };

export function parseClientMessage(raw: string | unknown): ParseClientResult {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return { ok: false, error: "Malformed JSON payload" };
    }
  }

  if (!isRecord(obj) || typeof obj.type !== "string") {
    return { ok: false, error: "Message must be an object with string type" };
  }

  switch (obj.type) {
    case "JOIN_ROOM": {
      if (typeof obj.roomCode !== "string") {
        return { ok: false, error: "roomCode must be a string" };
      }
      const normalized = normalizeRoomCode(obj.roomCode);
      if (!normalized) {
        return { ok: false, error: "Invalid room code" };
      }
      const callsign =
        typeof obj.callsign === "string"
          ? sanitizeCallsign(obj.callsign, "")
          : undefined;
      const initialState =
        obj.initialState !== undefined
          ? sanitizeRoomSynthSnapshot(obj.initialState)
          : undefined;
      return {
        ok: true,
        message: {
          type: "JOIN_ROOM",
          roomCode: normalized,
          ...(callsign ? { callsign } : {}),
          ...(initialState ? { initialState } : {}),
        },
      };
    }

    case "PING": {
      if (!isFiniteNumber(obj.clientSentAt)) {
        return { ok: false, error: "PING clientSentAt must be a finite number" };
      }
      return {
        ok: true,
        message: { type: "PING", clientSentAt: obj.clientSentAt },
      };
    }

    case "CALLSIGN_UPDATE": {
      if (typeof obj.callsign !== "string") {
        return { ok: false, error: "callsign must be a string" };
      }
      const sanitized = sanitizeCallsign(obj.callsign, "");
      if (!sanitized) {
        return { ok: false, error: "callsign cannot be empty" };
      }
      return {
        ok: true,
        message: { type: "CALLSIGN_UPDATE", callsign: sanitized },
      };
    }

    case "NOTE_ON": {
      if (!isValidMidi(obj.midi)) {
        return { ok: false, error: "NOTE_ON midi out of range (24..108)" };
      }
      if (!isFiniteNumber(obj.velocity)) {
        return { ok: false, error: "NOTE_ON velocity must be finite" };
      }
      if (!isValidPatchId(obj.patchIndex)) {
        return { ok: false, error: "NOTE_ON invalid patchIndex" };
      }
      return {
        ok: true,
        message: {
          type: "NOTE_ON",
          midi: obj.midi,
          velocity: clampVelocity(obj.velocity),
          patchIndex: obj.patchIndex,
        },
      };
    }

    case "NOTE_OFF": {
      if (!isValidMidi(obj.midi)) {
        return { ok: false, error: "NOTE_OFF midi out of range (24..108)" };
      }
      return {
        ok: true,
        message: { type: "NOTE_OFF", midi: obj.midi },
      };
    }

    case "KNOB_UPDATE": {
      if (!isValidKnobId(obj.knob)) {
        return { ok: false, error: "KNOB_UPDATE invalid knob id" };
      }
      if (!isFiniteNumber(obj.value)) {
        return { ok: false, error: "KNOB_UPDATE value must be finite" };
      }
      return {
        ok: true,
        message: {
          type: "KNOB_UPDATE",
          knob: obj.knob,
          value: clampKnobValue(obj.value),
        },
      };
    }

    case "STEP_TOGGLE": {
      if (!isValidLaneId(obj.lane)) {
        return { ok: false, error: "STEP_TOGGLE invalid lane" };
      }
      if (!isValidStepIndex(obj.stepIndex)) {
        return { ok: false, error: "STEP_TOGGLE invalid stepIndex (0..15)" };
      }
      const drumCell =
        obj.drumCell !== undefined ? sanitizeDrumCell(obj.drumCell) : undefined;
      if (obj.drumCell !== undefined && !drumCell) {
        return { ok: false, error: "STEP_TOGGLE invalid drumCell" };
      }
      const synthCell =
        obj.synthCell !== undefined
          ? sanitizeSynthCell(obj.synthCell)
          : undefined;
      if (obj.synthCell !== undefined && !synthCell) {
        return { ok: false, error: "STEP_TOGGLE invalid synthCell" };
      }
      return {
        ok: true,
        message: {
          type: "STEP_TOGGLE",
          lane: obj.lane,
          stepIndex: obj.stepIndex,
          ...(drumCell ? { drumCell } : {}),
          ...(synthCell ? { synthCell } : {}),
        },
      };
    }

    case "GROOVE_LOAD": {
      if (!isValidGrooveId(obj.grooveId)) {
        return { ok: false, error: "GROOVE_LOAD invalid grooveId" };
      }
      return {
        ok: true,
        message: { type: "GROOVE_LOAD", grooveId: obj.grooveId },
      };
    }

    case "PATTERN_CLEAR": {
      if (obj.scope !== "lane" && obj.scope !== "all") {
        return { ok: false, error: "PATTERN_CLEAR invalid scope" };
      }
      if (obj.scope === "lane" && !isValidLaneId(obj.lane)) {
        return { ok: false, error: "PATTERN_CLEAR lane required for lane scope" };
      }
      const lane = isValidLaneId(obj.lane) ? obj.lane : undefined;
      return {
        ok: true,
        message: {
          type: "PATTERN_CLEAR",
          scope: obj.scope,
          ...(lane ? { lane } : {}),
        },
      };
    }

    case "PARAM_UPDATE": {
      const out: ClientJamMessage & { type: "PARAM_UPDATE" } = {
        type: "PARAM_UPDATE",
      };
      let hasAny = false;
      if (obj.bpm !== undefined) {
        if (!isValidBpm(obj.bpm)) {
          return { ok: false, error: "PARAM_UPDATE bpm out of range (60..180)" };
        }
        out.bpm = clampBpm(obj.bpm);
        hasAny = true;
      }
      if (obj.swing !== undefined) {
        if (!isFiniteNumber(obj.swing)) {
          return { ok: false, error: "PARAM_UPDATE swing must be finite" };
        }
        out.swing = clampSwing(obj.swing);
        hasAny = true;
      }
      if (obj.patchIndex !== undefined) {
        if (!isValidPatchId(obj.patchIndex)) {
          return { ok: false, error: "PARAM_UPDATE invalid patchIndex" };
        }
        out.patchIndex = obj.patchIndex;
        hasAny = true;
      }
      if (obj.patternLength !== undefined) {
        if (!isFiniteNumber(obj.patternLength)) {
          return { ok: false, error: "PARAM_UPDATE patternLength must be finite" };
        }
        out.patternLength = clampPatternLength(obj.patternLength);
        hasAny = true;
      }
      if (obj.tapeQuantize !== undefined) {
        if (typeof obj.tapeQuantize !== "boolean") {
          return { ok: false, error: "PARAM_UPDATE tapeQuantize must be boolean" };
        }
        out.tapeQuantize = obj.tapeQuantize;
        hasAny = true;
      }
      if (!hasAny) {
        return { ok: false, error: "PARAM_UPDATE must specify at least one field" };
      }
      return { ok: true, message: out };
    }

    case "TAPE_EVENT_ADD": {
      if (!isValidTrackId(obj.trackId)) {
        return { ok: false, error: "TAPE_EVENT_ADD invalid trackId" };
      }
      const ev = sanitizeTapeEvent(obj.event);
      if (!ev) {
        return { ok: false, error: "TAPE_EVENT_ADD invalid event payload" };
      }
      return {
        ok: true,
        message: { type: "TAPE_EVENT_ADD", trackId: obj.trackId, event: ev },
      };
    }

    case "TAPE_TRACK_UPDATE": {
      if (
        obj.action !== "mute" &&
        obj.action !== "solo" &&
        obj.action !== "clear" &&
        obj.action !== "undo"
      ) {
        return { ok: false, error: "TAPE_TRACK_UPDATE invalid action" };
      }
      if (obj.action !== "undo") {
        if (!isValidTrackId(obj.trackId)) {
          return { ok: false, error: "TAPE_TRACK_UPDATE trackId required" };
        }
        if (
          (obj.action === "mute" || obj.action === "solo") &&
          typeof obj.value !== "boolean"
        ) {
          return { ok: false, error: "TAPE_TRACK_UPDATE boolean value required" };
        }
      }
      return {
        ok: true,
        message: {
          type: "TAPE_TRACK_UPDATE",
          action: obj.action,
          ...(isValidTrackId(obj.trackId) ? { trackId: obj.trackId } : {}),
          ...(typeof obj.value === "boolean" ? { value: obj.value } : {}),
        },
      };
    }

    case "TRANSPORT_SYNC": {
      if (typeof obj.isPlaying !== "boolean") {
        return { ok: false, error: "TRANSPORT_SYNC isPlaying must be boolean" };
      }
      if (obj.bpm !== undefined && !isValidBpm(obj.bpm)) {
        return { ok: false, error: "TRANSPORT_SYNC bpm out of range (60..180)" };
      }
      if (obj.startStep !== undefined && !isValidTapeStep(obj.startStep)) {
        return {
          ok: false,
          error: "TRANSPORT_SYNC startStep must be integer 0..63",
        };
      }
      if (
        obj.scrubDir !== undefined &&
        obj.scrubDir !== -1 &&
        obj.scrubDir !== 1
      ) {
        return { ok: false, error: "TRANSPORT_SYNC scrubDir must be -1 or 1" };
      }
      return {
        ok: true,
        message: {
          type: "TRANSPORT_SYNC",
          isPlaying: obj.isPlaying,
          ...(obj.startStep !== undefined ? { startStep: obj.startStep } : {}),
          ...(obj.bpm !== undefined ? { bpm: clampBpm(obj.bpm) } : {}),
          ...(obj.scrubDir !== undefined ? { scrubDir: obj.scrubDir } : {}),
        },
      };
    }

    default:
      return { ok: false, error: `Unknown message type: ${obj.type}` };
  }
}

export function parseServerMessage(raw: string): ServerJamMessage | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed.type !== "string") {
      return null;
    }
    return parsed as unknown as ServerJamMessage;
  } catch {
    return null;
  }
}
