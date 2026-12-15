# KLERO v1.4.1 - Video startup hotfix

Baseline: v1.4.0 ZIP. The video page combined ifAvailable:true and signal in navigator.locks.request. The Web Locks specification rejects that combination with NotSupportedError before the callback runs (https://www.w3.org/TR/web-locks/). This matches the generic startup error reported by the user; no production browser trace is available.

Changes: valid non-queuing lock request, abort checks before acquisition and inside callback, same lock name and playback cancellation retained. Distinct playback/network/decode/unsupported format/timeout messages. Reuse cacheBust helper. No changes to video assets, quality thresholds, speedtest engine, API, or Vercel config.

Validation: node scripts/build.mjs passed. npm test: 204 passed, zero failed, including seven new tests for lock acquisition, contention, cancellation, fallback and media errors. Existing tests verify HTTP video assets and range requests. Browser QA attempted with Chromium and Playwright; localhost navigation rejected with net::ERR_BLOCKED_BY_ADMINISTRATOR. Real browser playback and production deployment remain unverified. Font dependencies unavailable; full npm build including font preparation not verified. Local Node 22.16.0, target Node 24.x.
