import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, type ClientOptions } from "ws";
import {
  createJamServer,
  createSocketRateLimiter,
  isOriginAllowed,
  parseAllowedOrigins,
  type JamServerInstance,
} from "../jam-server";
import {
  parseServerMessage,
  PLAYER_PALETTE,
  type ServerJamMessage,
} from "@/lib/jamProtocol";

interface TestClient {
  ws: WebSocket;
  messages: ServerJamMessage[];
  waitFor: <T extends ServerJamMessage["type"]>(
    type: T,
    predicate?: (msg: Extract<ServerJamMessage, { type: T }>) => boolean
  ) => Promise<Extract<ServerJamMessage, { type: T }>>;
  send: (payload: unknown) => void;
  close: () => Promise<void>;
}

async function connectTestClient(
  port: number,
  options?: ClientOptions
): Promise<TestClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, options);
  const messages: ServerJamMessage[] = [];
  const waiters: Array<{
    predicate: (msg: ServerJamMessage) => boolean;
    resolve: (msg: ServerJamMessage) => void;
  }> = [];

  ws.on("message", (data) => {
    const parsed = parseServerMessage(data.toString());
    if (!parsed) return;
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i--) {
      const waiter = waiters[i];
      if (waiter && waiter.predicate(parsed)) {
        waiters.splice(i, 1);
        waiter.resolve(parsed);
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", (err) => reject(err));
  });

  return {
    ws,
    messages,
    waitFor: <T extends ServerJamMessage["type"]>(
      type: T,
      predicate?: (msg: Extract<ServerJamMessage, { type: T }>) => boolean
    ) => {
      const check = (m: ServerJamMessage): m is Extract<ServerJamMessage, { type: T }> =>
        m.type === type &&
        (!predicate || predicate(m as Extract<ServerJamMessage, { type: T }>));

      const existing = messages.find(check);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise<Extract<ServerJamMessage, { type: T }>>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error(`Timed out waiting for WS message: ${type}`));
        }, 2500);
        waiters.push({
          predicate: check,
          resolve: (m) => {
            clearTimeout(timeout);
            resolve(m as Extract<ServerJamMessage, { type: T }>);
          },
        });
      });
    },
    send: (payload: unknown) => {
      ws.send(JSON.stringify(payload));
    },
    close: async () => {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        ws.once("close", () => resolve());
        ws.close();
      });
    },
  };
}

describe("jam-server integration", () => {
  let activeServer: JamServerInstance | null = null;
  const openClients: TestClient[] = [];

  afterEach(async () => {
    for (const c of openClients) {
      await c.close();
    }
    openClients.length = 0;
    if (activeServer) {
      await activeServer.close();
      activeServer = null;
    }
  });

  it("serves /health and coordinates up to 4 players with broadcast isolation and ROOM_FULL", async () => {
    activeServer = await createJamServer({ port: 0, host: "127.0.0.1" });
    const port = activeServer.port;

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      service: string;
      rooms: number;
    };
    expect(healthJson.status).toBe("ok");
    expect(healthJson.service).toBe("chronodeck-jam");

    // Connect 4 clients into XK92
    const clients: TestClient[] = [];
    for (let i = 0; i < 4; i++) {
      const c = await connectTestClient(port);
      openClients.push(c);
      clients.push(c);
      c.send({ type: "JOIN_ROOM", roomCode: "XK92" });
      const stateMsg = await c.waitFor("ROOM_STATE");
      expect(stateMsg.players).toHaveLength(i + 1);
      const joinedSelf = stateMsg.players.find(
        (p) => p.id === stateMsg.selfPlayerId
      );
      expect(joinedSelf?.colorHex).toBe(PLAYER_PALETTE[i]);
      expect(joinedSelf?.callsign).toBe(`OP-0${i + 1}`);
    }

    const c1 = clients[0]!;
    const c2 = clients[1]!;

    // PING -> PONG clock reply
    c1.send({ type: "PING", clientSentAt: 12345 });
    const pong = await c1.waitFor("PONG", (m) => m.clientSentAt === 12345);
    expect(pong.serverNow).toBeGreaterThan(0);

    // NOTE_ON broadcast reaches c2 without echoing back to c1
    const c1NoteCountBefore = c1.messages.filter((m) => m.type === "NOTE_ON").length;
    c1.send({ type: "NOTE_ON", midi: 60, velocity: 0.9, patchIndex: 0 });
    const remoteNote = await c2.waitFor("NOTE_ON", (m) => m.midi === 60);
    expect(remoteNote.midi).toBe(60);
    expect(c1.messages.filter((m) => m.type === "NOTE_ON")).toHaveLength(
      c1NoteCountBefore
    );

    // KNOB_UPDATE clamps / persists in authoritative snapshot
    c2.send({ type: "KNOB_UPDATE", knob: "cutoff", value: 0.91 });
    const knobBroadcast = await c1.waitFor(
      "KNOB_UPDATE",
      (m) => m.knob === "cutoff"
    );
    expect(knobBroadcast.value).toBeCloseTo(0.91, 4);
    expect(activeServer.getRoomSnapshot("XK92")?.knobs.cutoff).toBeCloseTo(
      0.91,
      4
    );

    // STEP_TOGGLE + UNDO restores across peers
    const beforeKick1 =
      activeServer.getRoomSnapshot("XK92")?.drumLanes.kick[1]?.active ?? false;
    c1.send({ type: "STEP_TOGGLE", lane: "kick", stepIndex: 1 });
    await c2.waitFor(
      "STEP_TOGGLE",
      (m) => m.lane === "kick" && m.stepIndex === 1
    );
    expect(
      activeServer.getRoomSnapshot("XK92")?.drumLanes.kick[1]?.active
    ).toBe(!beforeKick1);

    c2.send({ type: "TAPE_TRACK_UPDATE", action: "undo" });
    const undoBroadcast = await c1.waitFor(
      "TAPE_TRACK_UPDATE",
      (m) => m.action === "undo"
    );
    expect(
      undoBroadcast.restoredState?.drumLanes.kick[1]?.active
    ).toBe(beforeKick1);

    // TRANSPORT_SYNC broadcasts authoritative server timestamp to ALL peers including sender
    c1.send({
      type: "TRANSPORT_SYNC",
      isPlaying: true,
      startStep: 0,
      bpm: 126,
    });
    const ts1 = await c1.waitFor("TRANSPORT_SYNC", (m) => m.isPlaying === true);
    const ts2 = await c2.waitFor("TRANSPORT_SYNC", (m) => m.isPlaying === true);
    expect(ts1.startedAtServerMs).not.toBeNull();
    expect(ts1.startedAtServerMs).toBe(ts2.startedAtServerMs);
    expect(ts2.bpm).toBe(126);

    // 5th client gets ROOM_FULL rejection
    const c5 = await connectTestClient(port);
    openClients.push(c5);
    c5.send({ type: "JOIN_ROOM", roomCode: "XK92" });
    const fullMsg = await c5.waitFor("ROOM_FULL");
    expect(fullMsg.roomCode).toBe("XK92");
    expect(fullMsg.maxPlayers).toBe(4);
  });

  it("releases held notes on abrupt disconnect and garbage-collects empty idle rooms", async () => {
    activeServer = await createJamServer({
      port: 0,
      host: "127.0.0.1",
      roomIdleTtlMs: 80,
    });
    const port = activeServer.port;

    const c1 = await connectTestClient(port);
    const c2 = await connectTestClient(port);
    openClients.push(c1, c2);

    c1.send({ type: "JOIN_ROOM", roomCode: "AB23" });
    await c1.waitFor("ROOM_STATE");
    c2.send({ type: "JOIN_ROOM", roomCode: "AB23" });
    await c2.waitFor("ROOM_STATE");

    // c2 holds chord notes then abruptly terminates
    c2.send({ type: "NOTE_ON", midi: 60, velocity: 0.85, patchIndex: 0 });
    c2.send({ type: "NOTE_ON", midi: 64, velocity: 0.85, patchIndex: 0 });
    await c1.waitFor("NOTE_ON", (m) => m.midi === 64);

    c2.ws.terminate();
    const leftMsg = await c1.waitFor("PLAYER_LEFT");
    expect(leftMsg.releasedNotes).toEqual(expect.arrayContaining([60, 64]));

    // Disconnect last player -> room is garbage collected after TTL
    expect(activeServer.getRoomCount()).toBe(1);
    await c1.close();
    await new Promise((r) => setTimeout(r, 150));
    expect(activeServer.getRoomCount()).toBe(0);
  });

  it("enforces ALLOWED_ORIGINS on WebSocket upgrade and permits normalized matches", async () => {
    const allowed = parseAllowedOrigins("https://chronodeck.vercel.app/, http://localhost:3000");
    expect(isOriginAllowed("https://chronodeck.vercel.app", allowed)).toBe(true);
    expect(isOriginAllowed("http://localhost:3000/", allowed)).toBe(true);
    expect(isOriginAllowed("https://evil.example", allowed)).toBe(false);
    expect(isOriginAllowed(undefined, allowed)).toBe(false);
    expect(isOriginAllowed(undefined, parseAllowedOrigins(""))).toBe(true);

    activeServer = await createJamServer({
      port: 0,
      host: "127.0.0.1",
      allowedOrigins: "https://chronodeck.vercel.app/",
    });
    const port = activeServer.port;

    const allowedClient = await connectTestClient(port, {
      origin: "https://chronodeck.vercel.app",
    });
    openClients.push(allowedClient);
    allowedClient.send({ type: "JOIN_ROOM", roomCode: "XK42" });
    const state = await allowedClient.waitFor("ROOM_STATE");
    expect(state.roomCode).toBe("XK42");

    const rejectedStatus = await new Promise<number>((resolve, reject) => {
      const badWs = new WebSocket(`ws://127.0.0.1:${port}`, {
        origin: "https://unauthorized.example",
      });
      badWs.once("open", () => {
        badWs.close();
        reject(new Error("Disallowed origin unexpectedly connected"));
      });
      badWs.once("unexpected-response", (_req, res) => {
        resolve(res.statusCode ?? 0);
        res.resume();
      });
      badWs.once("error", () => {
        // expected after non-101 handshake
      });
    });
    expect(rejectedStatus).toBe(403);
  });

  it("applies per-socket rate limiting on floods while allowing normal bursts", async () => {
    const limiter = createSocketRateLimiter({ maxPerSecond: 10, burst: 3 });
    expect(limiter.allow(1000)).toBe(true);
    expect(limiter.allow(1000)).toBe(true);
    expect(limiter.allow(1000)).toBe(true);
    expect(limiter.allow(1000)).toBe(false);
    expect(limiter.getViolations()).toBe(1);
    expect(limiter.allow(1500)).toBe(true);
    expect(limiter.getViolations()).toBe(0);

    activeServer = await createJamServer({
      port: 0,
      host: "127.0.0.1",
      rateLimit: {
        maxPerSecond: 5,
        burst: 6,
        maxViolationsBeforeClose: 3,
      },
    });
    const port = activeServer.port;

    const client = await connectTestClient(port);
    openClients.push(client);
    client.send({ type: "JOIN_ROOM", roomCode: "RATE" });
    await client.waitFor("ROOM_STATE");

    const closedPromise = new Promise<number>((resolve) => {
      client.ws.once("close", (code) => resolve(code));
    });

    for (let i = 0; i < 15; i++) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.send({ type: "PING", clientSentAt: i });
      }
    }

    const rateErr = await client.waitFor("ERROR", (m) => m.code === "RATE_LIMITED");
    expect(rateErr.code).toBe("RATE_LIMITED");
    const closeCode = await closedPromise;
    expect(closeCode).toBe(4008);
  });

  it("terminates dead sockets via protocol heartbeat and shuts down gracefully with code 1001", async () => {
    activeServer = await createJamServer({
      port: 0,
      host: "127.0.0.1",
      heartbeatIntervalMs: 50,
    });
    const port = activeServer.port;

    const healthy = await connectTestClient(port, { autoPong: true });
    const silent = await connectTestClient(port, { autoPong: false });
    openClients.push(healthy, silent);

    healthy.send({ type: "JOIN_ROOM", roomCode: "BEAT" });
    await healthy.waitFor("ROOM_STATE");
    silent.send({ type: "JOIN_ROOM", roomCode: "BEAT" });
    await silent.waitFor("ROOM_STATE");

    silent.send({ type: "NOTE_ON", midi: 67, velocity: 0.8, patchIndex: 0 });
    await healthy.waitFor("NOTE_ON", (m) => m.midi === 67);

    // Silent client ignores ping frames and should be evicted within ~150ms
    const leftMsg = await healthy.waitFor("PLAYER_LEFT");
    expect(leftMsg.releasedNotes).toContain(67);

    // Healthy client receives clean 1001 close frame on server shutdown & close() is idempotent
    const healthyClose = new Promise<number>((resolve) => {
      healthy.ws.once("close", (code) => resolve(code));
    });
    await activeServer.close();
    await activeServer.close();
    activeServer = null;
    expect(await healthyClose).toBe(1001);
  });
});
