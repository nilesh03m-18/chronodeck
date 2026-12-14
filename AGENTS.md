# ChronoDeck MK-I — Engineering & Industrial Design Constitution

This document locks in the non-negotiable craft, architectural, and verification standards for **ChronoDeck** across Phase 1 and every subsequent phase. Any contribution that violates these standards must be rejected or refactored before merge.

---

## 1. Visual Identity & Industrial Design

ChronoDeck is a tactile physical hardware synthesizer inspired by **Braun industrial design** (Dieter Rams) and **Teenage Engineering** instruments (OP-1 Field / OP-XY).

- **Switchable Anodized Finishes**:
  - `FIELD_SILVER`: Bead-blasted anodized aluminum chassis (`#E8EAEF`), recessed dark cavity (`#CFD4DC`), light matte natural keycaps (`#F4F5F7`), charcoal circular sharp keys (`#25282E`).
  - `STEALTH_GRAPHITE`: Matte obsidian anodized aluminum (`#15171B`), recessed dark cavity (`#0C0E12`), smoked graphite natural keycaps (`#22252C`), Signal Orange circular sharp accent keys (`#FF5500`).
- **Signature Hardware Elements**:
  - CNC-machined chamfered aluminum slab with underside vulcanized rubber feet resting flush on `Y = 0`.
  - Instanced circular speaker grille perforation matrix (`CHRONODECK MK-I` silkscreen).
  - Flush black-glass OLED bezel housing a crisp vector telemetry screen (`1024×440`).
  - 4 recessed cylindrical rotary encoders with color-coded caps:
    - `CUTOFF` — Signal Orange (`#FF5500`)
    - `RESONANCE` — Cobalt (`#2563EB`)
    - `TAPE WARMTH` — Ochre (`#EAB308`)
    - `SPACE MIX` — Graphite (`#374151`)
  - 24-key chromatic tactile keyboard (14 rounded-square natural keys + 10 raised circular sharp/flat keys) + 16 sequencer LED step switches + 2×2 mechanical transport strip.
- **Typography & HUD Restraint**:
  - Strict monospace `tabular-nums` for all numeric readouts, BPM, frequencies, and keycap legends.
  - **Explicitly Banned**: generic SaaS gradients, blurry glassmorphism (`backdrop-blur`), neon cyberpunk glows, or HUD overlays that obscure more than 10% of the viewport.

---

## 2. 3D Rendering & Performance Rules

- **100% Procedural Geometry & Textures**: Zero external `.glb`, `.gltf`, or `.hdr` network URLs. Every chassis part, encoder, keycap, speaker perforation, studio backdrop, and softbox must be constructed procedurally in Three.js / React Three Fiber.
- **Color Pipeline & Resolution**:
  - `dpr={[1, 2]}` on `<Canvas>`
  - `ACESFilmicToneMapping` (`toneMappingExposure = 1.0`)
  - `SRGBColorSpace` output color space (and on all color/albedo canvas textures)
- **Procedural PBR Materials**:
  - Use offscreen `<canvas>` procedural bead-blasted micro-grain bump/roughness maps and radial lathe-brushed cap textures, memoized once at client startup and mutated in place on finish change.
  - Studio reflections strictly via procedural `<Environment resolution={256}>` with `<Lightformer>` softbox strips, paired with shadow-casting key lighting and `<ContactShadows>`.
- **Selective HDR Bloom**:
  - `<Bloom luminanceThreshold={1.08} mipmapBlur />` must strictly affect HDR emissive LEDs (`toneMapped: false`, `emissiveIntensity > 1`) and bright OLED accents — never aluminum surfaces or natural keycaps.
- **Zero Per-Frame Allocations**:
  - NEVER instantiate `THREE.Vector3`, `THREE.Color`, `THREE.Matrix4`, geometries, materials, or textures inside `useFrame`. Reuse pre-allocated refs/singletons and dispose GPU resources cleanly on unmount.

---

## 3. Physics & Camera Choreography

- **Coordinate Scale**: `1 Three.js unit = 10 cm` (`100 mm`).
  - Chassis dimensions: `3.20 × 0.24 × 1.18` units (`320mm × 24mm × 118mm`).
  - Realistic mechanical key/button travel: **`2.5mm` (`0.025` units)** with critically damped spring-return physics inside `useFrame`.
  - Rotary encoders: smooth rotational inertia (`-135°` to `+135°`), vertical pointer drag (temporarily disabling `OrbitControls`), hover scroll wheel, and double-click reset.
- **GSAP Camera Choreography**:
  - Three calibrated presets (`Studio Hero`, `Desk Play`, `OLED Macro`) animated via GSAP `power3.inOut`.
  - Active camera tweens must cancel immediately on manual user orbit. `OrbitControls` must enforce `maxPolarAngle` to prevent clipping below the desk plane.

---

## 4. Code Architecture & Verification Gates

- **TypeScript**: `strict: true`, `noUncheckedIndexedAccess: true`, **zero `any`**.
- **Directory Boundaries**:
  - `src/audio/` — Web Audio / AudioWorklet DSP engine & typed adapter interfaces (Phase 2+; Phase 1 defines `AudioEngineAdapter` boundary only).
  - `src/scene/` — Three.js / R3F hardware components, procedural PBR material factory, `1024×440` OLED canvas driver, studio stage & GSAP camera rig.
  - `src/store/` — Zustand hardware & synth state, pure music/keyboard mapping utilities, Vitest unit tests.
  - `src/components/` — Ultra-restrained floating HUD (`StudioHud`), global keyboard controller, and viewport loader.
- **Mandatory Verification Before Completion**:
  1. `pnpm typecheck` (`tsc --noEmit`) — zero errors.
  2. `pnpm lint` — zero errors/warnings.
  3. `pnpm test` (`vitest run`) — 100% passing unit tests.
  4. `pnpm build` — clean Next.js production build.
  5. Live `1440×900` browser QA confirming zero console/WebGL errors, interactive knob drag + key depression + OLED updates, both chassis finishes, and all GSAP camera presets.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
