# CHRONODECK // MK-I

[![CI](https://github.com/nilesh03m-18/chronodeck/actions/workflows/ci.yml/badge.svg)](https://github.com/nilesh03m-18/chronodeck/actions/workflows/ci.yml)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-0B0D0F?style=flat-square&logo=nextdotjs)](https://nextjs.org/)
[![Three.js](https://img.shields.io/badge/Three.js-R3F-0B0D0F?style=flat-square&logo=threedotjs)](https://threejs.org/)
[![Web Audio](https://img.shields.io/badge/AudioWorklet-48kHz_DSP-FF5500?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](./LICENSE)

**A tactile 3D browser hardware synthesizer & real-time multiplayer jam room inspired by Braun industrial design (Dieter Rams) and Teenage Engineering instruments.**

> **Live Demo:** [`https://chronodeck.vercel.app`](https://chronodeck.vercel.app) *(placeholder — update with your deployed Vercel URL)*

<!-- Swap this banner with a 1600x900 PNG exported from the in-app "SHARE -> SAVE CARD PNG" button after deploy -->
![ChronoDeck MK-I Studio Artwork](docs/ref/Gemini_Generated_Image_sbzyohsbzyohsbzy.png)

---

## What Makes ChronoDeck Different

1. **100% Procedural PBR Aluminum Hardware (Zero `.glb` / `.hdr` Downloads):** Machined chamfered chassis, vulcanized rubber feet, instanced circular speaker perforations, 24 tactile chromatic keys with `2.5mm` spring-return travel, and 4 color-coded rotary encoders — all constructed procedurally in Three.js with offscreen canvas micro-grain bump/roughness maps and switchable `FIELD_SILVER` / `STEALTH_GRAPHITE` finishes.
2. **Zero-Allocation `AudioWorklet` Poly-Synth + 6-Track Analog Drum DSP:** Custom 8-voice PolyBLEP poly-synth (`01 FIELD LEAD`, `02 TAPE PAD`, `03 SUB PLUCK`, `04 BRASS KEYS`) with resonant 24dB/oct ladder filter, 6 procedural analog drums with true open/closed hi-hat choke, asymmetric tape saturation + wow/flutter, algorithmic stereo reverb, and dry mechanical switch foley.
3. **60fps Multi-Mode HiDPI `1024×440` OLED Display:** Crisp vector instrument display rendered onto a `CanvasTexture` with 4 switchable modes (`TAPE` twin spinning reels, `SCOPE` dual oscilloscope + 32-band FFT, `SEQ` 7×16 dot-matrix pattern grid, and `SYNTH` live filter response curve) plus a 1.4s transient encoder overlay.
4. **Sub-Frame Multiplayer "Ghost Hands" Jam Rooms (`/room/[code]`):** Up to 4 players lock onto an authoritative WebSocket clock (`PING`/`PONG` RTT + offset sync), see peers physically depress 3D keys and spin color-haloing rotary encoders in real time, and co-edit the 7×16 sequencer and 4-track quantized tape looper — while solo `/` works 100% offline.
5. **Viral Share Engine & Mobile Touch Polish:** Compress full grooves into URL tokens (`?p=v1_...`), bounce lossless stereo **16-bit PCM `.WAV`** loops (`4 BARS` / `8 BARS` / `60s` live capture), export `1600×900` museum-grade PNG studio snapshot cards, and jam with multi-touch chords on portrait mobile screens powered by adaptive GPU quality scaling (`HIGH` / `BALANCED` / `ECO`).

---

## System Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser Client (Next.js 16 + React 19)"]
    HUD["StudioHud & Share Popover"] --> Store["Zustand Store (Synth / Sequencer / Jam)"]
    Store --> Scene["R3F 3D Hardware (PBR + GSAP + PerfRig)"]
    Scene --> OLED["Offscreen 1024x440 OLED CanvasTexture"]
    Store --> Lookahead["Web Audio Lookahead Clock (25ms tick / 100ms ahead)"]
    Lookahead --> SynthWorklet["AudioWorklet: 8-Voice Poly-Synth"]
    Lookahead --> Drums["6-Track Procedural Analog Drums"]
    SynthWorklet --> FX["Tape Saturator + Delay/Reverb + Limiter"]
    Drums --> FX
    FX --> Analyser["AnalyserNode -> OLED & WAV Capture Worklet"]
    Store --> Foley["Dry Mechanical Switch Foley"]
    FX --> Dest["AudioContext.destination"]
    Foley --> Dest
  end

  subgraph Multiplayer["Multiplayer Sync (/room/[code])"]
    JamClient["JamClient (30Hz Knob Throttle + Clock Sync)"] <-->|"WSS JSON Protocol"| JamServer["Node.js ws Jam Server (:4001)"]
    JamServer --> Rooms["Authoritative Room State + 20-Step Undo"]
  end

  Store <--> JamClient
```

---

## Engineering Deep-Dive

| Subsystem | Architectural Choice | Why It Matters |
| :--- | :--- | :--- |
| **3D Geometry & Materials** | Procedural Three.js primitives + `<Lightformer>` softboxes + offscreen canvas micro-grain maps (zero external `.glb`/`.hdr`) | Eliminates multi-megabyte network asset stalls, prevents 3D CORS/CDN failures, and enables instant runtime mutation between `FIELD_SILVER` and `STEALTH_GRAPHITE`. |
| **Web Audio Worklets** | Self-contained ES modules in `public/worklets/*.js` loaded via `audioWorklet.addModule()` | Keeps Next.js 16 Turbopack/Webpack dev and production builds 100% deterministic without bundler worklet loader hacks, while guaranteeing zero-GC real-time DSP buffers. |
| **Clock & Jam Sync** | `25ms` JS lookahead scheduling notes `100ms` ahead on `audioContext.currentTime`, paired with NTP-style `PING`/`PONG` offset phase alignment | Keeps kick drums sample-tight even during WebGL frame drops and aligns up to 4 remote browsers onto the same musical downbeat despite internet latency. |
| **Snapshot Capture** | On-demand synchronous `gl.setRenderTarget(null); gl.render(scene, camera)` instead of `preserveDrawingBuffer: true` | Preserves tile-based deferred GPU performance and high framerates on mobile/integrated GPUs while still capturing crisp `1600×900` studio PNG cards on demand. |
| **Adaptive GPU Scaling** | `@react-three/drei` `<PerformanceMonitor>` + 8s cooldown hysteresis (`HIGH` -> `BALANCED` -> `ECO`) | Prevents rapid DPR/Bloom oscillation on thermal-throttled laptops or phones and dynamically tunes shadow resolution, DPR (`2.0 -> 1.5 -> 1.0`), and Bloom passes. |

---

## Controls & Shortcuts

| Input | Action |
| :--- | :--- |
| **`A S D F G H J K L ; '`** | Play natural chromatic keys (multi-touch supported on touchscreens) |
| **`W E T Y U O P`** | Play raised sharp / flat circular keys |
| **`Z` / `X`** | Shift keyboard octave down / up (`OCT 2` – `OCT 6`) |
| **`Space`** | Play / Stop sequencer & 4-track tape transport |
| **`R`** | Arm / Disarm live quantized overdub recording onto active tape track |
| **`Ctrl + Z`** (or **3D `UNDO`**) | Revert last tape overdub or sequencer step edit (20-step history) |
| **`Tab`** (or **Click OLED**) | Cycle OLED screen modes (`TAPE` → `SCOPE` → `SEQ` → `SYNTH`) |
| **`1` / `2` / `3`** | GSAP camera presets (`1: STUDIO`, `2: PLAY`, `3: OLED MACRO`) |
| **`[` / `]`** | Cycle synth engine patches (`01 FIELD LEAD` – `04 BRASS KEYS`) |
| **Drag / Wheel / Double-Click Knob** | Rotate `CUTOFF`, `RESONANCE`, `TAPE WARMTH`, or `SPACE MIX` (`Double-Click` resets) |
| **Web MIDI** | External MIDI keyboards + CC `74` (Cutoff), `71` (Resonance), `73` (Warmth), `91` (Space) |
| **`?` / `Esc`** | Toggle / dismiss the Control & Keymap Spec Sheet |

---

## Local Quickstart

**Prerequisites:** Node.js `>= 22` and `pnpm >= 10` (`pnpm 12` used in CI).

```bash
# 1. Install dependencies
pnpm install

# 2. Run solo synth + Next.js app at http://localhost:3000
pnpm dev

# 3. OR run Next.js (:3000) + Multiplayer Jam Server (:4001) concurrently
pnpm dev:all
```

### Verification Suite

```bash
pnpm typecheck   # Strict TypeScript check (noEmit, noUncheckedIndexedAccess, zero any)
pnpm lint        # ESLint Next.js + TypeScript + AudioWorklet rules
pnpm test        # Vitest DSP, codec, WAV header, GPU tier & live WS server integration tests
pnpm build       # Production Next.js build + OpenGraph image routes
```

---

## Production Deployment

ChronoDeck deploys cleanly with **Vercel** (Next.js frontend) + **Render / Fly.io / Docker** (long-lived WebSocket Jam Server):

### 1. Deploy the WebSocket Jam Server (`server/jam-server.ts`)

Deploy directly using [`render.yaml`](./render.yaml) or [`Dockerfile.jam`](./Dockerfile.jam):

```bash
docker build -f Dockerfile.jam -t chronodeck-jam .
docker run -p 4001:4001 -e ALLOWED_ORIGINS=https://your-site.vercel.app chronodeck-jam
```

Or run directly with Node + `tsx`:

```bash
pnpm start:jam
```

The Jam Server binds `0.0.0.0:$PORT`, exposes `GET /health`, sends `25s` WebSocket heartbeat pings, enforces optional `ALLOWED_ORIGINS` checks on upgrade, applies token-bucket rate limiting, and handles graceful `SIGTERM` / `SIGINT` shutdown.

### 2. Deploy the Frontend on Vercel

Set the environment variables documented in [`.env.example`](./.env.example):

| Variable | Target | Example Value |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SITE_URL` | Vercel (Frontend) | `https://chronodeck.vercel.app` |
| `NEXT_PUBLIC_JAM_WS_URL` | Vercel (Frontend) | `wss://chronodeck-jam.onrender.com` |
| `NEXT_PUBLIC_SITE_LABEL` | Vercel (Frontend) | `CHRONODECK.APP` |
| `PORT` | Render / Docker (Jam Server) | `4001` |
| `ALLOWED_ORIGINS` | Render / Docker (Jam Server) | `https://chronodeck.vercel.app` |

---

## License

Released under the [MIT License](./LICENSE).
