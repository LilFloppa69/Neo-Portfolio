# Build / QA status

- [x] Original portfolio files and assets retained; no original files missing.
- [x] Singularity page route added at `/singularity`.
- [x] Featured Singularity entry placed before the existing portfolio projects.
- [x] All nine original GLSL shader sources extracted and adapted at runtime to GLSL ES 3.00.
- [x] Kerr/Schwarzschild physics module syntax checked.
- [x] React JSX files syntax-transpiled with the installed TypeScript parser.
- [x] Relative import paths checked.
- [x] Physics smoke tests: 4 passed (initial state, capture vs flyby, tidal fragmentation, pause/flow).
- [ ] Vite production build not run: dependencies could not be installed in the build environment because the npm registry was unreachable.
- [ ] WebGL shader compilation / browser FPS not runtime-verified in this environment; headless Chromium could not initialize its WebGL backend.

On the development PC, run `npm install`, then `npm run dev`. The browser needs WebGL 2 enabled. Run `npm run test:physics` for the included physics tests.
