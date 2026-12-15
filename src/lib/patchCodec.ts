import type { KnobId, SynthPatchId, SynthPatchParams } from "@/audio/types";
import { wrapTapeStep } from "@/audio/tapeLooper";
import {
  cloneDrumLanes,
  cloneSynthSteps,
  cloneTapeTracks,
  createEmptyDrumLanes,
  createEmptySynthSteps,
  createInitialTapeTracks,
  extractLaneBooleanMask,
} from "@/store/factoryGrooves";
import { clamp01 } from "@/store/keyboardMap";
import {
  DRUM_LANE_ORDER,
  type DrumLanesState,
  MAX_BPM,
  MAX_PATTERN_LENGTH,
  MAX_SWING,
  MIN_BPM,
  MIN_PATTERN_LENGTH,
  MIN_SWING,
  SEQUENCER_STEPS,
  type SynthStepCell,
  type TapeNoteEvent,
  type TapeTrackId,
  type TapeTracksTuple,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";
import type { ChassisFinish } from "@/store/useSynthStore";

export const PATCH_TOKEN_PREFIX = "v1_";
export const PATCH_CODEC_VERSION = 1;
export const MAX_PATCH_TOKEN_CHARS = 4096;
export const MAX_TAPE_EVENTS_PER_TRACK = 64;
export const MIN_CODEC_MIDI = 24;
export const MAX_CODEC_MIDI = 108;

export interface PatchCodecPayload {
  finish: ChassisFinish;
  patchIndex: SynthPatchId;
  bpm: number;
  swing: number;
  patternLength: number;
  tapeQuantize: boolean;
  knobs: SynthPatchParams;
  drumLanes: DrumLanesState;
  synthSteps: SynthStepCell[];
  tapeTracks: TapeTracksTuple;
}

export type DecodePatchResult =
  | { ok: true; data: PatchCodecPayload }
  | { ok: false; error: string };

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET[(triple >> 18) & 0x3f];
    out += BASE64URL_ALPHABET[(triple >> 12) & 0x3f];
    if (hasB1) {
      out += BASE64URL_ALPHABET[(triple >> 6) & 0x3f];
    }
    if (hasB2) {
      out += BASE64URL_ALPHABET[triple & 0x3f];
    }
  }
  return out;
}

function base64UrlToBytes(str: string): Uint8Array | null {
  if (str.length === 0 || str.length % 4 === 1) {
    return null;
  }

  const lookup = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
    const code = BASE64URL_ALPHABET.charCodeAt(i);
    lookup[code] = i;
  }

  const paddingBytes =
    str.length % 4 === 0 ? 0 : str.length % 4 === 3 ? 1 : 2;
  const paddedLen = str.length + paddingBytes;
  const byteLen = (paddedLen / 4) * 3 - paddingBytes;
  const bytes = new Uint8Array(byteLen);

  let writeIdx = 0;
  for (let i = 0; i < str.length; i += 4) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const c2 = i + 2 < str.length ? str.charCodeAt(i + 2) : 65; // 'A' = 0
    const c3 = i + 3 < str.length ? str.charCodeAt(i + 3) : 65;

    if (c0 >= 128 || c1 >= 128 || c2 >= 128 || c3 >= 128) return null;
    const v0 = lookup[c0] ?? -1;
    const v1 = lookup[c1] ?? -1;
    const v2 = lookup[c2] ?? -1;
    const v3 = lookup[c3] ?? -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return null;

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (writeIdx < byteLen) bytes[writeIdx++] = (triple >> 16) & 0xff;
    if (writeIdx < byteLen) bytes[writeIdx++] = (triple >> 8) & 0xff;
    if (writeIdx < byteLen) bytes[writeIdx++] = triple & 0xff;
  }

  return bytes;
}

function computeCrc16(bytes: Uint8Array, length = bytes.length): number {
  let crc = 0xffff;
  for (let i = 0; i < length; i++) {
    crc ^= (bytes[i] ?? 0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm * 10) / 10));
}

function clampSwing(swing: number): number {
  if (!Number.isFinite(swing)) return 0;
  return Math.min(MAX_SWING, Math.max(MIN_SWING, Math.round(swing)));
}

function clampPatternLength(len: number): number {
  if (!Number.isFinite(len)) return SEQUENCER_STEPS;
  return Math.min(MAX_PATTERN_LENGTH, Math.max(MIN_PATTERN_LENGTH, Math.round(len)));
}

function clampMidi(midi: number): number {
  if (!Number.isFinite(midi)) return 60;
  return Math.min(MAX_CODEC_MIDI, Math.max(MIN_CODEC_MIDI, Math.round(midi)));
}

function clampPatchIndex(idx: number): SynthPatchId {
  if (!Number.isFinite(idx)) return 0;
  const safe = Math.min(3, Math.max(0, Math.round(idx)));
  return safe as SynthPatchId;
}

class BinaryWriter {
  private buf: number[] = [];

  pushUint8(v: number): void {
    this.buf.push(v & 0xff);
  }

  pushUint16(v: number): void {
    this.buf.push((v >> 8) & 0xff, v & 0xff);
  }

  toUint8ArrayWithCrc(): Uint8Array {
    const bodyLen = this.buf.length;
    const out = new Uint8Array(bodyLen + 2);
    for (let i = 0; i < bodyLen; i++) {
      out[i] = this.buf[i] ?? 0;
    }
    const crc = computeCrc16(out, bodyLen);
    out[bodyLen] = (crc >> 8) & 0xff;
    out[bodyLen + 1] = crc & 0xff;
    return out;
  }
}

class BinaryReader {
  private offset = 0;

  constructor(
    private readonly bytes: Uint8Array,
    private readonly limit: number
  ) {}

  remaining(): number {
    return this.limit - this.offset;
  }

  readUint8(): number | null {
    if (this.offset >= this.limit) return null;
    const val = this.bytes[this.offset];
    this.offset += 1;
    return val ?? null;
  }

  readUint16(): number | null {
    if (this.offset + 1 >= this.limit) return null;
    const hi = this.bytes[this.offset] ?? 0;
    const lo = this.bytes[this.offset + 1] ?? 0;
    this.offset += 2;
    return (hi << 8) | lo;
  }
}

const KNOB_KEYS: readonly KnobId[] = ["cutoff", "resonance", "warmth", "space"];

export function encodePatchState(payload: PatchCodecPayload): string {
  const writer = new BinaryWriter();

  const patchIndex = clampPatchIndex(payload.patchIndex);
  const finishBit = payload.finish === "STEALTH_GRAPHITE" ? 1 : 0;
  const quantizeBit = payload.tapeQuantize ? 1 : 0;
  const flags =
    (PATCH_CODEC_VERSION & 0x0f) |
    (finishBit << 4) |
    (quantizeBit << 5) |
    ((patchIndex & 0x03) << 6);
  writer.pushUint8(flags);

  const bpm10 = Math.round(clampBpm(payload.bpm) * 10);
  writer.pushUint16(bpm10);
  writer.pushUint8(clampSwing(payload.swing));
  writer.pushUint8(clampPatternLength(payload.patternLength));

  for (const knob of KNOB_KEYS) {
    const quantized = Math.round(clamp01(payload.knobs[knob]) * 10000);
    writer.pushUint16(quantized);
  }

  let tapeTrackFlags = 0;
  for (let t = 0; t < 4; t++) {
    const trk = payload.tapeTracks[t];
    if (!trk) continue;
    if (trk.muted) tapeTrackFlags |= 1 << (t * 2);
    if (trk.solo) tapeTrackFlags |= 1 << (t * 2 + 1);
  }
  writer.pushUint8(tapeTrackFlags);

  for (const laneId of DRUM_LANE_ORDER) {
    const lane = payload.drumLanes[laneId];
    let activeMask = 0;
    let accentMask = 0;
    for (let step = 0; step < SEQUENCER_STEPS; step++) {
      const cell = lane[step];
      if (cell && cell.active) {
        activeMask |= 1 << step;
        if (cell.accent) {
          accentMask |= 1 << step;
        }
      }
    }
    writer.pushUint16(activeMask);
    writer.pushUint16(accentMask);
    for (let step = 0; step < SEQUENCER_STEPS; step++) {
      if ((activeMask & (1 << step)) !== 0) {
        const cell = lane[step];
        const velByte = Math.max(
          1,
          Math.min(255, Math.round(clamp01(cell?.velocity ?? 0.85) * 255))
        );
        writer.pushUint8(velByte);
      }
    }
  }

  let synthActiveMask = 0;
  for (let step = 0; step < SEQUENCER_STEPS; step++) {
    const cell = payload.synthSteps[step];
    if (cell && cell.active && cell.notes.length > 0) {
      synthActiveMask |= 1 << step;
    }
  }
  writer.pushUint16(synthActiveMask);

  for (let step = 0; step < SEQUENCER_STEPS; step++) {
    if ((synthActiveMask & (1 << step)) === 0) continue;
    const cell = payload.synthSteps[step];
    if (!cell) continue;
    const notes = cell.notes.slice(0, 8);
    const velByte = Math.max(
      1,
      Math.min(255, Math.round(clamp01(cell.velocity) * 255))
    );
    const gateEighths = Math.max(
      2,
      Math.min(128, Math.round(Math.min(16, Math.max(0.25, cell.gateSteps)) * 8))
    );
    writer.pushUint8(notes.length);
    writer.pushUint8(velByte);
    writer.pushUint8(gateEighths);
    for (const midi of notes) {
      writer.pushUint8(clampMidi(midi));
    }
  }

  for (let t = 0; t < 4; t++) {
    const track = payload.tapeTracks[t];
    const events = track ? track.events.slice(0, MAX_TAPE_EVENTS_PER_TRACK) : [];
    writer.pushUint8(events.length);
    for (const ev of events) {
      const midi = clampMidi(ev.midi);
      const velByte = Math.max(
        1,
        Math.min(255, Math.round(clamp01(ev.velocity) * 255))
      );
      const evPatch = clampPatchIndex(ev.patchIndex);
      const wrappedStart = wrapTapeStep(ev.startStep, TAPE_TOTAL_STEPS);
      const startQ = Math.min(4095, Math.max(0, Math.round(wrappedStart * 64)));
      const clampedDur = Math.min(31.875, Math.max(0.25, ev.durationSteps));
      const durQ = Math.min(255, Math.max(2, Math.round(clampedDur * 8)));

      writer.pushUint8(midi);
      writer.pushUint8(velByte);
      writer.pushUint8(evPatch);
      writer.pushUint16(startQ);
      writer.pushUint8(durQ);
    }
  }

  const rawWithCrc = writer.toUint8ArrayWithCrc();
  return `${PATCH_TOKEN_PREFIX}${bytesToBase64Url(rawWithCrc)}`;
}

export function decodePatchToken(token: string): DecodePatchResult {
  if (typeof token !== "string" || token.length === 0) {
    return { ok: false, error: "Empty patch token" };
  }
  const trimmed = token.trim();
  if (trimmed.length > MAX_PATCH_TOKEN_CHARS) {
    return { ok: false, error: "Patch token exceeds size limit" };
  }
  if (!trimmed.startsWith(PATCH_TOKEN_PREFIX)) {
    return { ok: false, error: "Unsupported patch token version" };
  }

  const encodedBody = trimmed.slice(PATCH_TOKEN_PREFIX.length);
  const bytes = base64UrlToBytes(encodedBody);
  if (!bytes || bytes.length < 16) {
    return { ok: false, error: "Malformed patch encoding" };
  }

  const payloadLen = bytes.length - 2;
  const expectedCrc = computeCrc16(bytes, payloadLen);
  const actualCrc = ((bytes[payloadLen] ?? 0) << 8) | (bytes[payloadLen + 1] ?? 0);
  if (expectedCrc !== actualCrc) {
    return { ok: false, error: "Patch checksum mismatch" };
  }

  const reader = new BinaryReader(bytes, payloadLen);
  const flags = reader.readUint8();
  const bpm10 = reader.readUint16();
  const swingRaw = reader.readUint8();
  const patternLenRaw = reader.readUint8();
  if (
    flags === null ||
    bpm10 === null ||
    swingRaw === null ||
    patternLenRaw === null
  ) {
    return { ok: false, error: "Truncated patch header" };
  }

  const version = flags & 0x0f;
  if (version !== PATCH_CODEC_VERSION) {
    return { ok: false, error: "Unsupported binary patch version" };
  }

  const finish: ChassisFinish =
    ((flags >> 4) & 0x01) === 1 ? "STEALTH_GRAPHITE" : "FIELD_SILVER";
  const tapeQuantize = ((flags >> 5) & 0x01) === 1;
  const patchIndex = clampPatchIndex((flags >> 6) & 0x03);
  const bpm = clampBpm(bpm10 / 10);
  const swing = clampSwing(swingRaw);
  const patternLength = clampPatternLength(patternLenRaw);

  const knobValues: number[] = [];
  for (let i = 0; i < 4; i++) {
    const rawKnob = reader.readUint16();
    if (rawKnob === null) {
      return { ok: false, error: "Truncated knob payload" };
    }
    knobValues.push(clamp01(rawKnob / 10000));
  }
  const knobs: SynthPatchParams = {
    cutoff: knobValues[0] ?? 0.62,
    resonance: knobValues[1] ?? 0.28,
    warmth: knobValues[2] ?? 0.45,
    space: knobValues[3] ?? 0.32,
  };

  const tapeTrackFlags = reader.readUint8();
  if (tapeTrackFlags === null) {
    return { ok: false, error: "Truncated tape flags" };
  }

  const drumLanes = createEmptyDrumLanes();
  for (const laneId of DRUM_LANE_ORDER) {
    const activeMask = reader.readUint16();
    const accentMask = reader.readUint16();
    if (activeMask === null || accentMask === null) {
      return { ok: false, error: "Truncated drum mask" };
    }
    const row = drumLanes[laneId];
    for (let step = 0; step < SEQUENCER_STEPS; step++) {
      const cell = row[step];
      if (!cell) continue;
      if ((activeMask & (1 << step)) !== 0) {
        const velByte = reader.readUint8();
        if (velByte === null) {
          return { ok: false, error: "Truncated drum velocity" };
        }
        cell.active = true;
        cell.accent = (accentMask & (1 << step)) !== 0;
        cell.velocity = Math.max(0.05, Math.min(1, velByte / 255));
      } else {
        cell.active = false;
        cell.accent = false;
      }
    }
  }

  const synthSteps = createEmptySynthSteps();
  const synthActiveMask = reader.readUint16();
  if (synthActiveMask === null) {
    return { ok: false, error: "Truncated synth mask" };
  }
  for (let step = 0; step < SEQUENCER_STEPS; step++) {
    if ((synthActiveMask & (1 << step)) === 0) continue;
    const noteCountRaw = reader.readUint8();
    const velByte = reader.readUint8();
    const gateEighths = reader.readUint8();
    if (noteCountRaw === null || velByte === null || gateEighths === null) {
      return { ok: false, error: "Truncated synth step cell" };
    }
    if (noteCountRaw < 1 || noteCountRaw > 8) {
      return { ok: false, error: "Invalid synth note count" };
    }
    const notes: number[] = [];
    for (let n = 0; n < noteCountRaw; n++) {
      const midi = reader.readUint8();
      if (midi === null) {
        return { ok: false, error: "Truncated synth MIDI note" };
      }
      notes.push(clampMidi(midi));
    }
    const cell = synthSteps[step];
    if (cell) {
      cell.active = true;
      cell.notes = notes;
      cell.velocity = Math.max(0.05, Math.min(1, velByte / 255));
      cell.gateSteps = Math.min(16, Math.max(0.25, gateEighths / 8));
    }
  }

  const tapeTracks = createInitialTapeTracks();
  for (let t = 0; t < 4; t++) {
    const track = tapeTracks[t];
    if (!track) continue;
    track.muted = (tapeTrackFlags & (1 << (t * 2))) !== 0;
    track.solo = (tapeTrackFlags & (1 << (t * 2 + 1))) !== 0;

    const eventCount = reader.readUint8();
    if (eventCount === null || eventCount > MAX_TAPE_EVENTS_PER_TRACK) {
      return { ok: false, error: "Invalid tape track event count" };
    }
    const events: TapeNoteEvent[] = [];
    for (let idx = 0; idx < eventCount; idx++) {
      const midi = reader.readUint8();
      const velByte = reader.readUint8();
      const evPatch = reader.readUint8();
      const startQ = reader.readUint16();
      const durQ = reader.readUint8();
      if (
        midi === null ||
        velByte === null ||
        evPatch === null ||
        startQ === null ||
        durQ === null
      ) {
        return { ok: false, error: "Truncated tape event" };
      }
      events.push({
        id: `patch-t${t}-${idx}`,
        takeId: 1,
        midi: clampMidi(midi),
        velocity: Math.max(0.05, Math.min(1, velByte / 255)),
        patchIndex: clampPatchIndex(evPatch),
        startStep: wrapTapeStep(startQ / 64, TAPE_TOTAL_STEPS),
        durationSteps: Math.min(32, Math.max(0.25, durQ / 8)),
      });
    }
    track.events = events;
  }

  if (reader.remaining() !== 0) {
    return { ok: false, error: "Unexpected trailing bytes in patch token" };
  }

  return {
    ok: true,
    data: {
      finish,
      patchIndex,
      bpm,
      swing,
      patternLength,
      tapeQuantize,
      knobs,
      drumLanes: cloneDrumLanes(drumLanes),
      synthSteps: cloneSynthSteps(synthSteps),
      tapeTracks: cloneTapeTracks(tapeTracks),
    },
  };
}

export function buildPatchShareUrl(
  origin: string,
  pathname: string,
  token: string
): string {
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${origin}${cleanPath}?p=${encodeURIComponent(token)}`;
}

export function readPatchTokenFromSearch(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const token = params.get("p");
  if (!token) return null;
  const trimmed = token.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function computeLoadedSequencerMask(
  lane: Parameters<typeof extractLaneBooleanMask>[0],
  drumLanes: DrumLanesState,
  synthSteps: readonly SynthStepCell[]
): boolean[] {
  return extractLaneBooleanMask(lane, drumLanes, synthSteps);
}

export function formatPatchSummary(payload: {
  bpm: number;
  patchLabel: string;
  trackId?: TapeTrackId;
}): string {
  return `${payload.bpm.toFixed(1)} BPM · ${payload.patchLabel}`;
}
