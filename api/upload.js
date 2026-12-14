import { countUploadBytes, guardRequest, HttpError, rejectRequest, sendJson, validateUploadHeaders } from '../lib/server.js';

// Standalone Vercel Node Functions use NODEJS_HELPERS=0 (vercel.json) to keep
// the request as a raw stream. The Next.js bodyParser setting is not used here.
export default async function handler(req, res) {
  if (!guardRequest(req, res, 'POST', 'upload')) return;
  try {
    const expectedBytes = validateUploadHeaders(req);
    const readStartedAt = performance.now();
    const receivedBytes = await countUploadBytes(req, { expectedBytes, response: res });
    // Handler body-reading time is a diagnostic only. Upstream proxy buffering
    // and the round trip to the browser are outside this interval.
    const readDurationMs = Math.max(0, performance.now() - readStartedAt);
    sendJson(res, 200, { status: 'ok', receivedBytes, readDurationMs });
  } catch (error) {
    if (error?.code === 'CLIENT_ABORTED' || req.aborted || res.destroyed) return;
    const known = error instanceof HttpError;
    rejectRequest(req, res, known ? error.status : 500,
      known ? error.code : 'INTERNAL_ERROR',
      known ? error.message : 'The upload could not be measured.');
  }
}
