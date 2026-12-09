# Singularity — JavaScript / WebGL 2 port

This folder contains the browser-native port of the original **Singularity milestone 13.1.4** source supplied with the project. The portfolio application remains React + Vite; the simulation itself does not use Raylib, rlgl, Emscripten, or Three.js at runtime.

## Module map

- `physics.js` — Kerr metric, Kerr ISCO/horizon, Mino-time geodesic derivatives, adaptive RK4 integration, capture detection, local velocity reconstruction, tidal deformation, seven-fragment disruption, debris-to-disk transfer, Schwarzschild timelike helper functions, and the 650-particle accretion flow.
- `webgl.js` — WebGL 2 renderer, meshes, camera matrices, isolated disk and scene targets, independent background/foreground planet-lensing targets, disk map, backward-photon disk-lensing pass, bloom chain, and cinematic final composite.
- `shaders.js` — GLSL ES 3.00 shader adapters and lightweight body/trail/particle/copy programs.
- `shaders/*.glsl` — Original procedural disk, volumetric corona, Schwarzschild disk-lensing, independent planet-lensing, bloom, and final-composite shader source, adapted at runtime from GLSL 330 to GLSL ES 3.00.
- `SingularityExperience.jsx` — Canvas lifecycle, browser input, keyboard shortcuts, control deck, telemetry, and capture challenge.
- `SingularityPage.jsx` — Dedicated project page in the portfolio.

## Original interaction mapping

| Original control | Browser control |
|---|---|
| Left mouse drag | Launch a body from the equatorial plane |
| Right mouse drag | Orbit camera |
| Mouse wheel | Zoom |
| Up / Down | Increase / decrease GM by 2 |
| Left / Right | Decrease / increase spin by 0.05 |
| O | Prograde orbit |
| R | Retrograde orbit |
| D | Falling body |
| I | Inclined Kerr orbit |
| Z | Near-critical capture test |
| X | Near-critical flyby test |
| M | Spawn 10 orbiting bodies |
| Space | Pause / resume |
| C | Clear bodies |
| G | Toggle grid |
| V | Toggle disk-only framebuffer preview |

## Numerical and rendering notes

The timelike compact-object trajectories use the original Kerr Boyer–Lindquist/Mino-time formulation and adaptive RK4 step acceptance. The disk ray tracer remains the original Schwarzschild null-geodesic reconstruction. The source explicitly documents that the spin term in the disk photon-ring treatment is a visual asymmetry cue, not a full Kerr null-geodesic solution; this model distinction is preserved rather than silently upgraded.

The browser renderer uses resolution scaling for the expensive 512-step per-pixel disk ray tracer. The final image is upscaled to the canvas. This is a performance adaptation, not a change to the underlying geodesic equations or procedural shader source.

## Run and test

```bash
npm install
npm run dev
```

Open `/portfolio`, then select the featured Singularity project. Direct route: `/singularity`.

Run the deterministic-logic smoke tests with:

```bash
npm run test:physics
```

The WebGL renderer requires a browser with WebGL 2 enabled and a reasonably capable GPU. The simulation has not been validated pixel-for-pixel against Raylib; differences in GPU precision, rasterization, and render-target filtering are expected.
