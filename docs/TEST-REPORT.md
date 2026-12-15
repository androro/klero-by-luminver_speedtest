# Lumin Speedtest v1.3.0 — Test report

Baseline: extracted the complete v1.2.5 ZIP. Preserved all three API functions, payloads, throughput algorithms, XHR progress, graph, profiles, security configuration, and Vercel region. No runtime dependencies added. Changes: separate static documents, quality estimates, network type snapshot and provider history.

## Verification

- Node.js v22.16.0 in this environment; production target remains 24.x.
- `npm run build`: passed (all page files exist, syntax validated, 1/5/10 MB payloads present).
- `npm test`: 164/164 passed, 0 failed, 0 skipped. 154 baseline tests (one controller assertion updated to permit explicitly requested provider storage; public IP remains excluded), plus 10 new tests for scoring, boundary cases, dots/reset, physical type detection, manual selection, provider sanitization, backwards-compatible history, export, and separate page navigation structure.
- `node --check tests/browser.mjs`: passed. Browser suite updated for standalone pages and new metadata.
- Real local HTTP GET `/`, `/results.html`, `/about.html`: all returned 200.
- Attempted Chromium via Playwright at `http://127.0.0.1:3000/`: `net::ERR_BLOCKED_BY_ADMINISTRATOR`. Browser visual verification, responsive runtime measurements, full end-to-end browser navigation, and clipboard remain unverified. No bypass attempted. Existing CSS and new responsive rules were inspected statically.
- Production deployment and external provider lookup with live user IP have not been performed for this release.

## Important decisions and limitations

Network Information API physical type is not universally available; unknown is preserved, manual override is labeled, and effectiveType is never interpreted as physical type. The selected/detected type is a snapshot at test start, not continuous proof of network path. Provider is the detected ASN organization, not necessarily subscription ISP. Public IP is never added to result metadata. Old history has no retroactive provider or network label. Quality is a transparent Lumin-defined heuristic on complete measurements (including HTTP RTT as a proxy), not direct tests to browsing/gaming/video services. No packet-loss or loaded latency claim. Navigation away cancels any running test. On a real device, run `npm run test:browser` with Playwright after installing its optional QA dependency as described in README.
