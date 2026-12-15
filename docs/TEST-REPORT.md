# KLERO v1.3.8 - Continuous transfer and focused layout

## Audit and changes
- Baseline: v1.3.7 ZIP. Fixed request timeouts previously interrupted active streams. The frontend now renews its 60 s transfer idle timer on real header/chunk/XHR progress; missing progress still times out. Ping allows 30 s per sample; loaded-latency probes allow 15 s. Session safety limit is 10 minutes, with Cancel retained.
- New static random payloads: 4, 16, 64 and 256 KB, alongside existing 1/5/10 MB. Download and upload warm-up start at 16 KB; sizes grow from measured rates. Slow initial probes use lower concurrency. Upload remains limited to 4 MB per request and server-confirmed byte accounting. Final throughput formulas unchanged. Existing data budgets and Vercel API/configuration preserved.
- The original continuous pool fills free slots until its time/data/request budget. No artificial samples or indefinite transfers. The Vercel upload handler still has a 20 s body-read limit and 30 s Function duration; browser/gateway and server limits may terminate extremely slow or interrupted connections. Fetch fallback cannot observe live upload progress.
- Centered stable gauge, circular GO button on idle, results below without repositioning the gauge, four metrics in a desktop row and two columns on mobile, compact connection details, status pulse and reveal transitions honoring reduced motion. Arc hidden at zero/no measurement and low-speed scale/precision adapts to actual samples.
- Hide Ubah only for browser-reported physical connection. Provider estimates and manual/unknown values remain editable; saved preferences retained. Geist build dependencies unchanged.

## Validation
- Node 22.16.0: 190/190 tests passed. Four new cases: actual HTTP streaming survives beyond idle threshold, slow download pilot uses small payloads, slow upload pilot scales payload/concurrency, XHR progress renews timeout and preserves final ACK. Former hard-timeout integration test now explicitly stalls before checking timeout and cleanup.
- `node scripts/build.mjs` passed. Actual full `npm run build` not verified because Geist dependencies are not installed/cached (offline npm install reports ENOTCACHED). Vercel target remains Node 24.x; use default npm install with build dependencies.
- Chromium headless local rendering attempt timed out with DBus errors; visual/mobile and real browser interaction not validated. Deployment and internet benchmark not performed.
