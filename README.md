# Yazid Nasution — Developer Portfolio

React 19 + Vite portfolio with a featured browser-native **Singularity** black-hole simulation.

## Start locally

```bash
npm install
npm run dev
```

## Build for deployment

```bash
npm run build
npm run preview
```

## Singularity

Open `/portfolio` and select the featured Singularity project, or navigate directly to `/singularity`.

The simulation is implemented in JavaScript and WebGL 2, with GLSL ES 3.00 shaders. It does not require Raylib, Emscripten, or Three.js at runtime. The port includes Kerr timelike geodesics, adaptive RK4, capture and near-critical tests, tidal disruption and debris transfer, the procedural accretion disk, volumetric corona, disk photon tracing, independent planet lensing, bloom, telemetry, and the original keyboard/mouse interactions.

See [`docs/SINGULARITY-PORTING-NOTES.md`](docs/SINGULARITY-PORTING-NOTES.md) for module mapping, control mapping, numerical notes, and testing instructions.

## Physics smoke tests

```bash
npm run test:physics
```
