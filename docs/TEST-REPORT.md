# Lumin Speedtest v1.2.5 — Upload progress

Baseline: actual v1.2.4 ZIP extracted. Upload previously emitted samples only when server ACK completed. Download, concurrency, profile limits, endpoint, provider lookup, mobile CSS and history format retained.

## Changes
- Browser uses same-origin XMLHttpRequest POST for uploads; browser progress events update provisional running throughput, capped at approximately 10 updates/s when actual observations arrive. Non-browser / unavailable XHR falls back to Fetch and ACK-only samples. No fabricated samples or retries.
- Per-request cumulative progress is bounded and monotonic; on ACK the in-flight counter is replaced by confirmed bytes. Warm-up is excluded. Final throughput still uses validated ACK bytes over the entire shared phase clock, including ACK latency.
- Graph legend and metric distinguish provisional browser progress; final ACK point is marked. Browser progress can arrive irregularly or in a single event; no fixed density is guaranteed. XHR follows redirects natively; final response URL is validated and redirects are not accepted as valid results.
- Request timeout/abort removes listeners and cancels all siblings via the existing pool. No API or environment variable changes.

## Verification
- Node v22.16.0: `npm run build` passed, `npm test` 154/154 passed (147 baseline + 7 new controlled XHR event tests). Target production Node 24.x unchanged.
- New tests: progress prior to ACK and concurrent aggregation without double counting; warm-up excluded; ACK mismatch and sibling cleanup; cancel and late-event suppression; no progress event fallback; timeout; redirected response rejection.
- Existing tests cover actual local HTTP using native Fetch, compressed downloads, profile and budget, controller, provider, and history. The new XHR tests use a controlled test double, not a real browser transport.
- Real Chromium attempted with Playwright at http://127.0.0.1:3997; browser returned `net::ERR_BLOCKED_BY_ADMINISTRATOR`. No real-browser progress, layout or production validation claimed. Optional browser suite updated with graph/ACK checks and syntax checked. Deploy before validating graph density on real devices.
