# KLERO v1.4.0 — IP location and video test

- Baseline: ZIP v1.3.8. Existing download/upload/ping/jitter calculation and server selection unchanged. Connection info extended with optional location metadata.
- `node scripts/build.mjs`: passed (core build). `npm test`: 197 tests passed, zero failed, including 7 additional tests. Two previous assertions updated for additive location metadata; simulated Vercel route test now checks city/region/country. Original measurement logic tests retained.
- HTTP localhost: video page 200, five MP4 partial requests 206 with valid content type, cache prevention and range length; invalid range 416.
- ffprobe: H.264, 8 seconds per clip, dimensions 640x360, 1280x720, 1920x1080, 2560x1440, 3840x2160. Actual average bitrates 0.736, 2.625, 5.238, 9.427, 16.737 Mbps. Total 34,771,636 bytes. Synthetic original test pattern, no third-party media.
- Playback startup, waiting/playing event accounting, cancellation, ascending resolution decisions tested with controlled event fixtures. No live-browser video result claimed.
- Chromium/Playwright attempted, `net::ERR_BLOCKED_BY_ADMINISTRATOR` for localhost. Visual layout, actual decoding/playback, and production geolocation remain unverified. Geist dependency installation and full npm prebuild not verified in this environment; core build and fixture font tests pass as before. Node 22.16.0 locally, target Vercel Node 24.x.
- User did not request video history; results remain on video page only. No GPS and no new lookup vendor or token. Location not persisted. No production deployment performed.
