# KLERO v1.3.7 — Geist typography

## Changes
- Geist Variable is the shared interface font, including wordmark, controls, and main speed readings.
- Geist Mono Variable replaces the monospace stack for gauge scales, chart labels, units and existing numeric history styles. Canvas redraws when its webfont finishes loading.
- Fontsource variable packages (5.3.0) are pinned as build-only dependencies. The prepare script copies normal-font CSS, referenced assets and OFL licenses into public/assets/fonts on build/dev/start. No runtime CDN, framework, or CSP change.
- No font binaries are included in the source archive. Install dependencies first; Vercel uses its normal npm install and npm run build lifecycle.
- Speedtest engine, API, Vercel configuration, responsive layout, history and focused start screen are unchanged.

## Validation
- `npm test`: 186/186 passed (183 baseline, 3 new), Node 22.16.0. Font preparation tested with temporary fixtures; fixture bytes are not actual font binaries.
- `node scripts/build.mjs`: passed (core source/asset checks).
- `npm run build`: not completed because npm registry DNS is unavailable and the actual font packages are not installed in this environment. The prebuild correctly reports missing dependencies rather than silently shipping without fonts.
- Real browser rendering and actual font loading were not verified. Browser QA includes explicit checks for both loaded faces.
- Deployment not performed. Use Node 24.x and the default Vercel install command; do not omit devDependencies.
