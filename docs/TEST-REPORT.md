# Lumin Speedtest v1.2.3 — report

- Baseline: v1.2.2 source. Engine, API handlers, optional IPinfo lookup, region, data profiles, and history storage unchanged.
- Public IP-only presentation: hidden provider before lookup, when token absent, on unavailable lookup, and when public IP is absent. IP and server independent. Valid optional provider/ASN remains visible. No external lookup without token (existing backend behavior).
- Responsive changes: minmax grid tracks, shrinkable flex/grid children, wrapping long IPv6/provider strings, adaptive connection column count, mobile controls, scoped table scroll, no global overflow concealment.
- `npm run build` passed; `npm test`: 145 passed, 0 failed, 0 skipped (141 baseline + 4 presentation tests). Node v22.16.0; deployment target 24.x.
- `node --check tests/browser.mjs` passed. Browser suite extended for hidden provider and long IPv6/provider fixtures, widths 320–1440. Actual Chromium navigation to local server failed with `net::ERR_BLOCKED_BY_ADMINISTRATOR`, so visual overflow, browser integration, and real mobile devices are not verified. No claim that every mobile layout issue has been reproduced/resolved. Production Vercel deployment not performed.
