import http from "node:http";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import type { SynthPatchId } from "@/audio/types";
import {
  clampBpm,
  cloneRoomSynthSnapshot,
  createDefaultRoomSynthSnapshot,
  DEFAULT_CALLSIGNS,
  type JamPlayer,
  type JamPlayerSlot,
  MAX_PLAYERS_PER_ROOM,
  normalizeRoomCode,
  parseClientMessage,
  PLAYER_PALETTE,
  type RemoteActiveNote,
  type RoomSynthSnapshot,
  sanitizeCallsign,
  sanitizeRoomSynthSnapshot,
  type ServerJamMessage,
} from "@/lib/jamProtocol";
import { getFactoryGroove, cloneDrumLanes, cloneSynthSteps, createEmptyDrumLanes, createEmptySynthSteps } from "@/store/factoryGrooves";
import {
  DRUM_LANE_ORDER,
  MAX_UNDO_DEPTH,
  type TapeTrackId,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";

export const DEFAULT_JAM_PORT = 4001;
export const DEFAULT_ROOM_IDLE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;
export const DEFAULT_MAX_PAYLOAD_BYTES = 32 * 1024;
export const DEFAULT_RATE_LIMIT_PER_SEC = 120;
export const DEFAULT_RATE_LIMIT_BURST = 180;
export const DEFAULT_RATE_LIMIT_MAX_VIOLATIONS = 30;

export interface RateLimitOptions {
  maxPerSecond?: number;
  burst?: number;
  maxViolationsBeforeClose?: number;
}

export interface SocketRateLimiter {
  allow: (nowMs?: number) => boolean;
  getViolations: () => number;
  resetViolations: () => void;
}

function normalizeOriginCandidate(value: string): string {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * Parse ALLOWED_ORIGINS into a normalized lookup set, or null when unrestricted (local dev).
 */
export function parseAllowedOrigins(
  raw?: string | string[]
): Set<string> | null {
  if (!raw) return null;
  const parts = Array.isArray(raw) ? raw : raw.split(",");
  const normalized = parts
    .map(normalizeOriginCandidate)
    .filter((entry) => entry.length > 0);
  if (normalized.length === 0) return null;
  return new Set(normalized);
}

/**
 * Validate an incoming WebSocket HTTP Upgrade Origin header against an allowlist.
 */
export function isOriginAllowed(
  origin: string | undefined,
  allowed: Set<string> | null
): boolean {
  if (!allowed || allowed.has("*")) return true;
  if (!origin) return false;
  return allowed.has(normalizeOriginCandidate(origin));
}

/**
 * Lightweight token-bucket rate limiter protecting against accidental message floods
 * while comfortably permitting 30Hz knob drags, rapid chords, and sequencer edits.
 */
export function createSocketRateLimiter(
  options: RateLimitOptions = {}
): SocketRateLimiter {
  const maxPerSecond = Math.max(1, options.maxPerSecond ?? DEFAULT_RATE_LIMIT_PER_SEC);
  const burst = Math.max(1, options.burst ?? DEFAULT_RATE_LIMIT_BURST);
  let tokens = burst;
  let lastRefillMs: number | null = null;
  let violations = 0;

  return {
    allow(nowMs = Date.now()) {
      if (lastRefillMs === null) {
        lastRefillMs = nowMs;
      }
      const elapsedSec = Math.max(0, (nowMs - lastRefillMs) / 1000);
      if (elapsedSec > 0) {
        tokens = Math.min(burst, tokens + elapsedSec * maxPerSecond);
        lastRefillMs = nowMs;
      }
      if (tokens >= 1) {
        tokens -= 1;
        violations = 0;
        return true;
      }
      violations += 1;
      return false;
    },
    getViolations: () => violations,
    resetViolations: () => {
      violations = 0;
    },
  };
}

export interface JamServerOptions {
  port?: number;
  host?: string;
  roomIdleTtlMs?: number;
  allowedOrigins?: string | string[];
  heartbeatIntervalMs?: number;
  maxPayloadBytes?: number;
  rateLimit?: RateLimitOptions;
}

export interface JamServerInstance {
  server: http.Server;
  wss: WebSocketServer;
  port: number;
  getRoomCount: () => number;
  getRoomSnapshot: (code: string) => RoomSynthSnapshot | null;
  close: () => Promise<void>;
}

interface ClientRecord {
  id: string;
  slot: JamPlayerSlot;
  roomCode: string | null;
  player: JamPlayer | null;
  ws: WebSocket;
  isAlive: boolean;
  rateLimiter: SocketRateLimiter;
  activeNotes: Map<number, { velocity: number; patchIndex: SynthPatchId }>;
  lastTakeByTrack: Partial<Record<TapeTrackId, number>>;
}

interface RoomRecord {
  code: string;
  state: RoomSynthSnapshot;
  undoStack: RoomSynthSnapshot[];
  clients: Map<string, ClientRecord>;
  cleanupTimer: NodeJS.Timeout | null;
}

function sendJson(ws: WebSocket, msg: ServerJamMessage): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(msg));
}

function broadcastRoom(
  room: RoomRecord,
  msg: ServerJamMessage,
  excludeClientId?: string
): void {
  const payload = JSON.stringify(msg);
  room.clients.forEach((client) => {
    if (excludeClientId && client.id === excludeClientId) return;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  });
}

function getRoomPlayers(room: RoomRecord): JamPlayer[] {
  const list: JamPlayer[] = [];
  room.clients.forEach((c) => {
    if (c.player) list.push({ ...c.player });
  });
  list.sort((a, b) => a.slot - b.slot);
  return list;
}

function getRoomActiveRemoteNotes(room: RoomRecord): RemoteActiveNote[] {
  const notes: RemoteActiveNote[] = [];
  room.clients.forEach((c) => {
    c.activeNotes.forEach((info, midi) => {
      notes.push({
        playerId: c.id,
        midi,
        velocity: info.velocity,
        patchIndex: info.patchIndex,
      });
    });
  });
  return notes;
}

function allocateLowestSlot(room: RoomRecord): JamPlayerSlot | null {
  const used = new Set<number>();
  room.clients.forEach((c) => used.add(c.slot));
  for (const slot of [0, 1, 2, 3] as const) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

function pushRoomUndo(room: RoomRecord): void {
  room.undoStack.push(cloneRoomSynthSnapshot(room.state));
  if (room.undoStack.length > MAX_UNDO_DEPTH) {
    room.undoStack.shift();
  }
}

function computeCurrentRoomTapeStep(
  state: RoomSynthSnapshot,
  nowMs: number
): number {
  const { transport } = state;
  if (!transport.isPlaying || transport.startedAtServerMs === null) {
    return transport.startStep;
  }
  const stepMs = 60_000 / clampBpm(transport.bpm) / 4;
  const elapsedSteps = Math.max(
    0,
    Math.floor((nowMs - transport.startedAtServerMs) / stepMs)
  );
  return (
    (((transport.startStep + elapsedSteps) % TAPE_TOTAL_STEPS) +
      TAPE_TOTAL_STEPS) %
    TAPE_TOTAL_STEPS
  );
}

export async function createJamServer(
  options: JamServerOptions = {}
): Promise<JamServerInstance> {
  const port = options.port ?? DEFAULT_JAM_PORT;
  const host = options.host ?? "0.0.0.0";
  const roomIdleTtlMs = options.roomIdleTtlMs ?? DEFAULT_ROOM_IDLE_TTL_MS;
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  const maxPayloadBytes =
    options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const allowedOriginSet = parseAllowedOrigins(options.allowedOrigins);
  const maxViolationsBeforeClose =
    options.rateLimit?.maxViolationsBeforeClose ??
    DEFAULT_RATE_LIMIT_MAX_VIOLATIONS;

  const rooms = new Map<string, RoomRecord>();
  const allClients = new Set<ClientRecord>();

  const server = http.createServer((req, res) => {
    const reqUrl = req.url ?? "/";
    if (req.method === "GET" && (reqUrl === "/health" || reqUrl.startsWith("/health?"))) {
      let playerCount = 0;
      rooms.forEach((room) => {
        playerCount += room.clients.size;
      });
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          status: "ok",
          service: "chronodeck-jam",
          rooms: rooms.size,
          players: playerCount,
          uptimeSec: Math.round(process.uptime()),
        })
      );
      return;
    }

    res.writeHead(404, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: maxPayloadBytes,
  });

  server.on("upgrade", (req, socket, head) => {
    if (!isOriginAllowed(req.headers.origin, allowedOriginSet)) {
      socket.write(
        "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nForbidden origin\n"
      );
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  let heartbeatTimer: NodeJS.Timeout | null = null;
  if (heartbeatIntervalMs > 0) {
    heartbeatTimer = setInterval(() => {
      allClients.forEach((client) => {
        if (!client.isAlive) {
          client.ws.terminate();
          return;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          client.ws.terminate();
        }
      });
    }, heartbeatIntervalMs);
    heartbeatTimer.unref();
  }

  const scheduleRoomCleanup = (room: RoomRecord): void => {
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    if (room.clients.size > 0) return;
    room.cleanupTimer = setTimeout(() => {
      if (room.clients.size === 0) {
        rooms.delete(room.code);
      }
    }, roomIdleTtlMs);
    room.cleanupTimer.unref();
  };

  const handleDisconnect = (client: ClientRecord): void => {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;

    const existed = room.clients.delete(client.id);
    if (!existed) return;

    const releasedNotes = Array.from(client.activeNotes.keys());
    client.activeNotes.clear();

    broadcastRoom(room, {
      type: "PLAYER_LEFT",
      playerId: client.id,
      players: getRoomPlayers(room),
      releasedNotes,
    });

    if (room.clients.size === 0) {
      room.state.transport.isPlaying = false;
      room.state.transport.startedAtServerMs = null;
      scheduleRoomCleanup(room);
    }
  };

  wss.on("connection", (ws) => {
    const client: ClientRecord = {
      id: randomUUID(),
      slot: 0,
      roomCode: null,
      player: null,
      ws,
      isAlive: true,
      rateLimiter: createSocketRateLimiter(options.rateLimit),
      activeNotes: new Map(),
      lastTakeByTrack: {},
    };
    allClients.add(client);

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("message", (rawData) => {
      client.isAlive = true;
      if (!client.rateLimiter.allow()) {
        sendJson(ws, {
          type: "ERROR",
          code: "RATE_LIMITED",
          message: "Message rate limit exceeded.",
        });
        if (client.rateLimiter.getViolations() >= maxViolationsBeforeClose) {
          ws.close(4008, "Rate limit exceeded");
        }
        return;
      }

      const text =
        typeof rawData === "string"
          ? rawData
          : Buffer.isBuffer(rawData)
            ? rawData.toString("utf8")
            : Array.isArray(rawData)
              ? Buffer.concat(rawData).toString("utf8")
              : Buffer.from(rawData).toString("utf8");

      const parsed = parseClientMessage(text);
      if (!parsed.ok) {
        sendJson(ws, {
          type: "ERROR",
          code: "INVALID_MESSAGE",
          message: parsed.error,
        });
        return;
      }

      const msg = parsed.message;

      if (msg.type === "PING") {
        sendJson(ws, {
          type: "PONG",
          clientSentAt: msg.clientSentAt,
          serverNow: Date.now(),
        });
        return;
      }

      if (msg.type === "JOIN_ROOM") {
        if (client.roomCode) {
          handleDisconnect(client);
        }

        const code = normalizeRoomCode(msg.roomCode);
        if (!code) {
          sendJson(ws, {
            type: "ERROR",
            code: "INVALID_ROOM",
            message: "Room code must be 4 valid characters.",
          });
          return;
        }

        let room = rooms.get(code);
        if (!room) {
          const initialState = msg.initialState
            ? sanitizeRoomSynthSnapshot(msg.initialState)
            : createDefaultRoomSynthSnapshot();
          // Ensure newly created room starts with deterministic server transport anchor
          if (initialState.transport.isPlaying) {
            initialState.transport.startedAtServerMs = Date.now();
          }
          room = {
            code,
            state: initialState,
            undoStack: [],
            clients: new Map(),
            cleanupTimer: null,
          };
          rooms.set(code, room);
        }

        if (room.cleanupTimer) {
          clearTimeout(room.cleanupTimer);
          room.cleanupTimer = null;
        }

        if (room.clients.size >= MAX_PLAYERS_PER_ROOM) {
          sendJson(ws, {
            type: "ROOM_FULL",
            roomCode: code,
            maxPlayers: MAX_PLAYERS_PER_ROOM,
          });
          ws.close(4004, "Room full");
          return;
        }

        const slot = allocateLowestSlot(room);
        if (slot === null) {
          sendJson(ws, {
            type: "ROOM_FULL",
            roomCode: code,
            maxPlayers: MAX_PLAYERS_PER_ROOM,
          });
          ws.close(4004, "Room full");
          return;
        }

        const defaultCallsign = DEFAULT_CALLSIGNS[slot];
        const callsign = msg.callsign
          ? sanitizeCallsign(msg.callsign, defaultCallsign)
          : defaultCallsign;
        const player: JamPlayer = {
          id: client.id,
          slot,
          callsign,
          colorHex: PLAYER_PALETTE[slot],
          joinedAt: Date.now(),
        };

        client.slot = slot;
        client.roomCode = code;
        client.player = player;

        const existingNotes = getRoomActiveRemoteNotes(room);
        room.clients.set(client.id, client);
        const players = getRoomPlayers(room);

        sendJson(ws, {
          type: "ROOM_STATE",
          roomCode: code,
          selfPlayerId: client.id,
          players,
          state: cloneRoomSynthSnapshot(room.state),
          activeRemoteNotes: existingNotes,
          serverNow: Date.now(),
        });

        broadcastRoom(
          room,
          {
            type: "PLAYER_JOINED",
            player,
            players,
          },
          client.id
        );
        return;
      }

      if (!client.roomCode || !client.player) {
        sendJson(ws, {
          type: "ERROR",
          code: "NOT_IN_ROOM",
          message: "Must JOIN_ROOM before sending musical events.",
        });
        return;
      }

      const room = rooms.get(client.roomCode);
      if (!room) {
        sendJson(ws, {
          type: "ERROR",
          code: "ROOM_MISSING",
          message: "Room no longer exists.",
        });
        return;
      }

      switch (msg.type) {
        case "CALLSIGN_UPDATE": {
          const nextName = sanitizeCallsign(
            msg.callsign,
            DEFAULT_CALLSIGNS[client.slot]
          );
          client.player = { ...client.player, callsign: nextName };
          broadcastRoom(room, {
            type: "PLAYER_UPDATED",
            player: client.player,
            players: getRoomPlayers(room),
          });
          break;
        }

        case "NOTE_ON": {
          client.activeNotes.set(msg.midi, {
            velocity: msg.velocity,
            patchIndex: msg.patchIndex,
          });
          broadcastRoom(
            room,
            {
              type: "NOTE_ON",
              playerId: client.id,
              midi: msg.midi,
              velocity: msg.velocity,
              patchIndex: msg.patchIndex,
            },
            client.id
          );
          break;
        }

        case "NOTE_OFF": {
          client.activeNotes.delete(msg.midi);
          broadcastRoom(
            room,
            {
              type: "NOTE_OFF",
              playerId: client.id,
              midi: msg.midi,
            },
            client.id
          );
          break;
        }

        case "KNOB_UPDATE": {
          room.state.knobs[msg.knob] = msg.value;
          broadcastRoom(
            room,
            {
              type: "KNOB_UPDATE",
              playerId: client.id,
              knob: msg.knob,
              value: msg.value,
            },
            client.id
          );
          break;
        }

        case "STEP_TOGGLE": {
          pushRoomUndo(room);
          if (msg.lane === "synth") {
            const current = room.state.synthSteps[msg.stepIndex];
            if (!current) break;
            const nextCell = msg.synthCell ?? {
              ...current,
              active: !current.active,
              notes:
                current.notes.length > 0 ? [...current.notes] : [60],
            };
            room.state.synthSteps[msg.stepIndex] = nextCell;
            broadcastRoom(
              room,
              {
                type: "STEP_TOGGLE",
                playerId: client.id,
                lane: "synth",
                stepIndex: msg.stepIndex,
                synthCell: nextCell,
              },
              client.id
            );
          } else {
            const laneRow = room.state.drumLanes[msg.lane];
            const current = laneRow[msg.stepIndex];
            if (!current) break;
            const nextCell = msg.drumCell ?? {
              active: !current.active,
              velocity: current.velocity > 0 ? current.velocity : 0.85,
              accent: current.accent,
            };
            laneRow[msg.stepIndex] = nextCell;
            broadcastRoom(
              room,
              {
                type: "STEP_TOGGLE",
                playerId: client.id,
                lane: msg.lane,
                stepIndex: msg.stepIndex,
                drumCell: nextCell,
              },
              client.id
            );
          }
          break;
        }

        case "GROOVE_LOAD": {
          pushRoomUndo(room);
          const groove = getFactoryGroove(msg.grooveId);
          const now = Date.now();
          if (room.state.transport.isPlaying) {
            room.state.transport.startStep = computeCurrentRoomTapeStep(
              room.state,
              now
            );
            room.state.transport.startedAtServerMs = now;
          }
          room.state.activeGrooveId = groove.id;
          room.state.drumLanes = cloneDrumLanes(groove.drumLanes);
          room.state.synthSteps = cloneSynthSteps(groove.synthSteps);
          room.state.bpm = groove.bpm;
          room.state.swing = groove.swing;
          room.state.patternLength = groove.patternLength;
          room.state.patchIndex = groove.patchIndex;
          room.state.transport.bpm = groove.bpm;

          broadcastRoom(
            room,
            {
              type: "GROOVE_LOAD",
              playerId: client.id,
              grooveId: groove.id,
              state: cloneRoomSynthSnapshot(room.state),
            },
            client.id
          );
          break;
        }

        case "PATTERN_CLEAR": {
          pushRoomUndo(room);
          room.state.activeGrooveId = null;
          if (msg.scope === "all") {
            room.state.drumLanes = createEmptyDrumLanes();
            room.state.synthSteps = createEmptySynthSteps();
          } else if (msg.lane === "synth") {
            room.state.synthSteps = createEmptySynthSteps();
          } else if (msg.lane) {
            const voice = msg.lane;
            if (DRUM_LANE_ORDER.includes(voice)) {
              room.state.drumLanes[voice] = room.state.drumLanes[voice].map(
                (cell) => ({ ...cell, active: false })
              );
            }
          }
          broadcastRoom(
            room,
            {
              type: "PATTERN_CLEAR",
              playerId: client.id,
              scope: msg.scope,
              ...(msg.lane ? { lane: msg.lane } : {}),
            },
            client.id
          );
          break;
        }

        case "PARAM_UPDATE": {
          let bpmReanchored = false;
          if (msg.bpm !== undefined && msg.bpm !== room.state.bpm) {
            const now = Date.now();
            if (room.state.transport.isPlaying) {
              room.state.transport.startStep = computeCurrentRoomTapeStep(
                room.state,
                now
              );
              room.state.transport.startedAtServerMs = now;
              bpmReanchored = true;
            }
            room.state.bpm = msg.bpm;
            room.state.transport.bpm = msg.bpm;
          }
          if (msg.swing !== undefined) room.state.swing = msg.swing;
          if (msg.patchIndex !== undefined) room.state.patchIndex = msg.patchIndex;
          if (msg.patternLength !== undefined) {
            room.state.patternLength = msg.patternLength;
          }
          if (msg.tapeQuantize !== undefined) {
            room.state.tapeQuantize = msg.tapeQuantize;
          }

          broadcastRoom(
            room,
            {
              type: "PARAM_UPDATE",
              playerId: client.id,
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
              ...(bpmReanchored
                ? { transport: { ...room.state.transport } }
                : {}),
            },
            client.id
          );
          break;
        }

        case "TAPE_EVENT_ADD": {
          const track = room.state.tapeTracks[msg.trackId];
          if (track.events.length < 512) {
            const prevTake = client.lastTakeByTrack[msg.trackId];
            if (prevTake !== msg.event.takeId) {
              pushRoomUndo(room);
              client.lastTakeByTrack[msg.trackId] = msg.event.takeId;
            }
            track.events.push({ ...msg.event });
          }
          broadcastRoom(
            room,
            {
              type: "TAPE_EVENT_ADD",
              playerId: client.id,
              trackId: msg.trackId,
              event: msg.event,
            },
            client.id
          );
          break;
        }

        case "TAPE_TRACK_UPDATE": {
          if (msg.action === "undo") {
            const restored = room.undoStack.pop();
            if (!restored) break;
            room.state.drumLanes = cloneDrumLanes(restored.drumLanes);
            room.state.synthSteps = cloneSynthSteps(restored.synthSteps);
            room.state.tapeTracks = restored.tapeTracks;
            room.state.patternLength = restored.patternLength;
            room.state.bpm = restored.bpm;
            room.state.swing = restored.swing;
            broadcastRoom(room, {
              type: "TAPE_TRACK_UPDATE",
              playerId: client.id,
              action: "undo",
              restoredState: cloneRoomSynthSnapshot(room.state),
            });
            break;
          }

          if (msg.trackId === undefined) break;
          const track = room.state.tapeTracks[msg.trackId];
          if (msg.action === "mute" && msg.value !== undefined) {
            track.muted = msg.value;
          } else if (msg.action === "solo" && msg.value !== undefined) {
            track.solo = msg.value;
          } else if (msg.action === "clear") {
            pushRoomUndo(room);
            track.events = [];
          }

          broadcastRoom(
            room,
            {
              type: "TAPE_TRACK_UPDATE",
              playerId: client.id,
              action: msg.action,
              trackId: msg.trackId,
              ...(msg.value !== undefined ? { value: msg.value } : {}),
            },
            client.id
          );
          break;
        }

        case "TRANSPORT_SYNC": {
          const now = Date.now();
          const nextBpm = msg.bpm ?? room.state.bpm;
          const nextStartStep =
            msg.startStep ?? computeCurrentRoomTapeStep(room.state, now);
          room.state.bpm = nextBpm;
          room.state.transport = {
            isPlaying: msg.isPlaying,
            startedAtServerMs: msg.isPlaying ? now : null,
            startStep: nextStartStep,
            bpm: nextBpm,
          };

          // Broadcast to ALL clients (including sender) so every browser locks onto
          // the exact authoritative server timestamp & step phase.
          broadcastRoom(room, {
            type: "TRANSPORT_SYNC",
            playerId: client.id,
            isPlaying: msg.isPlaying,
            startedAtServerMs: room.state.transport.startedAtServerMs,
            startStep: nextStartStep,
            bpm: nextBpm,
            ...(msg.scrubDir !== undefined ? { scrubDir: msg.scrubDir } : {}),
          });
          break;
        }
      }
    });

    ws.on("close", () => {
      allClients.delete(client);
      handleDisconnect(client);
    });

    ws.on("error", () => {
      allClients.delete(client);
      handleDisconnect(client);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort =
    typeof addr === "object" && addr !== null ? addr.port : port;

  let closingPromise: Promise<void> | null = null;

  return {
    server,
    wss,
    port: actualPort,
    getRoomCount: () => rooms.size,
    getRoomSnapshot: (code) => {
      const normalized = normalizeRoomCode(code);
      if (!normalized) return null;
      const room = rooms.get(normalized);
      return room ? cloneRoomSynthSnapshot(room.state) : null;
    },
    close: () => {
      if (closingPromise) return closingPromise;
      closingPromise = (async () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        rooms.forEach((room) => {
          if (room.cleanupTimer) {
            clearTimeout(room.cleanupTimer);
            room.cleanupTimer = null;
          }
          room.clients.clear();
        });
        rooms.clear();

        const forceTerminateTimer = setTimeout(() => {
          allClients.forEach((c) => {
            try {
              c.ws.terminate();
            } catch {
              // ignore
            }
          });
        }, 250);
        forceTerminateTimer.unref();

        allClients.forEach((c) => {
          try {
            if (c.ws.readyState === WebSocket.OPEN) {
              c.ws.close(1001, "Server shutting down");
            } else if (c.ws.readyState === WebSocket.CONNECTING) {
              c.ws.terminate();
            }
          } catch {
            try {
              c.ws.terminate();
            } catch {
              // ignore
            }
          }
        });

        await new Promise<void>((resolve) => {
          wss.close(() => {
            clearTimeout(forceTerminateTimer);
            allClients.clear();
            server.closeAllConnections?.();
            server.close(() => resolve());
          });
        });
      })();
      return closingPromise;
    },
  };
}

const isMainEntry = Boolean(
  process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
);

if (isMainEntry) {
  const rawPort = Number(process.env.PORT ?? DEFAULT_JAM_PORT);
  const port =
    Number.isFinite(rawPort) && rawPort > 0 ? rawPort : DEFAULT_JAM_PORT;

  createJamServer({
    port,
    host: "0.0.0.0",
    allowedOrigins: process.env.ALLOWED_ORIGINS,
  })
    .then((instance) => {
      console.log(
        `[ChronoDeck Jam Server] listening on 0.0.0.0:${instance.port} | health: /health`
      );
      let shuttingDown = false;
      const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`[ChronoDeck Jam Server] Received ${signal}, shutting down...`);
        void instance.close().then(() => process.exit(0));
      };
      process.on("SIGINT", () => shutdown("SIGINT"));
      process.on("SIGTERM", () => shutdown("SIGTERM"));
    })
    .catch((err) => {
      console.error("[ChronoDeck Jam Server] Failed to start:", err);
      process.exit(1);
    });
}
