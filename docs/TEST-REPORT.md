# KLERO v1.4.2 - Video history and approximate location

## Changes
- Results now has separate speed and video tables, 20 results each. Video history derives the maximum qualifying resolution from recorded playback trials and retains measured startup time and buffering count/duration; it also retains provider, network type and approximate location.
- Both types snapshot location during test initialization. Vercel geolocation and country-only provider fallback are supported. Missing and historical unknown locations remain unknown. No raw IP or coordinates in the new record fields. Video lookup is optional and finishes before playback; cancellation remains active.
- Copy Result includes location, and video results can be copied from the Video page or Results. Clear all history clears both stores and reports storage errors. Existing speed history key and data format remain compatible.
- Privacy disclosure and metadata updated. No additional API, database, token, or deployment settings. Download/upload/ping/transfer-pool/video-test modules, API files and vercel.json verified byte-identical to v1.4.1. Controller change is the location snapshot only.

## Validation
- Node 22.16.0: `npm test` 212/212 passing, 0 failed, 0 skipped (204 baseline + 8 new tests).
- New tests cover location allowlist and no IP/coordinate persistence; speed result reload and copy; video persistence, maximum resolution re-derivation, invalid/incomplete playback rejection, storage limit, deduplication, separate stores, deletion, error handling, and page controls. Existing controller integration now asserts location snapshot.
- `node scripts/build.mjs` passed: assets and JS syntax. Full `npm run build` is blocked by missing Geist Fontsource packages in this environment (the deployment needs npm install as before).
- Chromium launch succeeded, but navigation to local Results failed with ERR_BLOCKED_BY_ADMINISTRATOR. Real-browser visual, responsive, playback and clipboard flows were not verified; automated tests are not a substitute for production verification. Production deployment has not been performed.

## Deploy
Replace source with 1.4.2, install the existing font dev dependencies, build and deploy as before. Run both tests then open Results, reload, copy each result, and check location labels and clear-all. Old results do not gain inferred historical locations.
