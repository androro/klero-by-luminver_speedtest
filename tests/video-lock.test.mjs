import test from 'node:test';
import assert from 'node:assert/strict';
import { withVideoLock, mediaFailure, playbackFailure, videoFailureMessage, playTrial } from '../public/js/video-test.js';

function strictLocks(available = true) {
  return {async request(name, options, callback) {
    assert.equal(name, 'lumin-speedtest:measurement');
    if (options.ifAvailable && 'signal' in options) throw new DOMException('Invalid lock options', 'NotSupportedError');
    assert.deepEqual(options, {ifAvailable:true});
    return callback(available ? {name} : null);
  }};
}
test('video lock uses valid non-queuing options and starts the test', async () => {
  assert.equal(await withVideoLock(strictLocks(), new AbortController().signal, async () => 42), 42);
});
test('held lock reports busy without starting media', async () => {
  let started = false, busy = false;
  await withVideoLock(strictLocks(false), new AbortController().signal, () => {started=true;}, () => {busy=true;});
  assert.equal(started,false); assert.equal(busy,true);
});
test('cancel while requesting a lock prevents media start', async () => {
  const controller = new AbortController();
  await assert.rejects(withVideoLock({request: async (_, options, callback) => {controller.abort();return callback({});}},controller.signal,()=>assert.fail('started')), {name:'AbortError'});
});
test('already cancelled test cannot start with or without Web Locks',async()=>{
  const controller=new AbortController();controller.abort();
  for(const locks of [undefined,strictLocks()]) await assert.rejects(withVideoLock(locks,controller.signal,()=>assert.fail('started')),{name:'AbortError'});
});
test('browser without Web Locks can start video', async () => {
  assert.equal(await withVideoLock(undefined,new AbortController().signal,()=>42),42);
});
test('media errors and autoplay errors receive distinguishable messages', () => {
  assert.equal(mediaFailure(2),'network-error');assert.equal(mediaFailure(3),'decode-error');assert.equal(mediaFailure(4),'unsupported-media');
  assert.equal(playbackFailure({name:'NotAllowedError'}),'playback-blocked');assert.equal(playbackFailure({name:'NotSupportedError'}),'unsupported-media');
  assert.notEqual(videoFailureMessage('timeout'),videoFailureMessage('network-error'));
});
test('a rejected playback request cleans media immediately and reports unsupported format',async()=>{
  class Media extends EventTarget {
    src='';videoHeight=0;pause(){this.paused=true;}load(){}removeAttribute(){this.src='';}
    play(){return Promise.reject(new DOMException('Unsupported format','NotSupportedError'));}
  }
  const media=new Media();const result=await playTrial(media,360);
  assert.equal(result.reason,'unsupported-media');assert.equal(result.completed,false);assert.equal(media.src,'');assert.equal(media.paused,true);
});
