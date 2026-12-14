import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEST_PROFILES, SpeedtestController } from '../public/js/speedtest.js';
import { transferActivity, validateResult, formatDiagnosticsJSON, SUSTAINED_METHOD } from '../public/js/results.js';

test('profiles have explicit bounded data and server-compatible request budgets', async () => {
  for (const [name, budget] of [['economy', 48], ['standard', 512], ['performance', 1280]]) {
    const profile = TEST_PROFILES[name];
    assert.equal(profile.download.maxBytes + profile.upload.maxBytes, budget * 1_000_000);
    assert.ok(profile.upload.maxRequests <= 180);
    assert.ok(profile.upload.maxConcurrency <= 16);
    assert.ok(Object.isFrozen(profile.upload));
  }
  await assert.rejects(new SpeedtestController().start('constructor'), /Profil tidak valid/);
});

test('activity integrates actual overlapping intervals and exposes idle gaps', () => {
  const detail = { durationMs: 1000, requests: 3, bytes: 6_000_000,
    transfers: [{startMs: 0,endMs:400},{startMs:100,endMs:400},{startMs:600,endMs:1000}] };
  assert.deepEqual(transferActivity(detail), { averageActive: 1.1, idleMs: 200, meanPayloadBytes: 2_000_000 });
});

function fixture() {
  const transfer = (requestId, bytes, startMs, endMs) => ({ requestId, bytes, startMs, endMs, durationMs: endMs-startMs, headersMs:endMs-startMs, status:200 });
  const download = {...transfer(1,1_000_000,0,1000), decodedBytes:1_000_000,encodedBytes:1_000_000,byteSource:'stream',contentEncoding:'identity'};
  const warmup = [transfer(0,1_000_000,0,1000),transfer(1,4_000_000,1000,3000),transfer(2,4_000_000,1000,3000)];
  const audit = { timingBasis:'phase-wall-clock', durationMs:1000, requests:1, concurrencyPeak:1, concurrencyTimeline:[{atMs:0,concurrency:1,reason:'initial'}], requestDurationSumMs:1000, bytes:1_000_000, totalTransferredBytes:1_000_000, warmup:{bytes:0,durationMs:0,requests:0,excluded:true,transfers:[]} };
  return {id:'test',timestamp:'2026-12-14T10:00:00Z',download:8,upload:8,ping:10,jitter:1,details:{method:SUSTAINED_METHOD,profile:'standard',download:{...audit, byteBasis:'encoded-body',decodedBytes:1_000_000,encodedBytes:1_000_000,transfers:[download]},upload:{...audit,transfers:[transfer(1,1_000_000,0,1000)],totalTransferredBytes:10_000_000,warmup:{bytes:9_000_000,durationMs:3000,requests:3,excluded:true,transfers:warmup}}}};
}

test('v4 validates three warm-up requests, preserves profile, and derives activity without trusting stored metrics', () => {
  const result = fixture();
  result.details.upload.activity = { averageActive:999, idleMs:999 };
  const clean = validateResult(result);
  assert.ok(clean);
  assert.equal(clean.details.profile, 'standard');
  assert.equal(clean.details.upload.warmup.requests,3);
  assert.deepEqual(clean.details.upload.activity,{averageActive:1,idleMs:0,meanPayloadBytes:1_000_000});
  assert.equal(JSON.parse(formatDiagnosticsJSON(result)).details.upload.warmup.bytes,9_000_000);
  result.details.upload.warmup.bytes -= 1;
  assert.equal(validateResult(result),null);
});
