import { initGameCardPreviews } from '../assets/js/game-card-previews.js';
import { createShipGameCache } from '../assets/js/ship-game-cache.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { shipGameCacheWorker } from '../scripts/lib/ship-game-cache.mjs';
import { createSortieTracker } from '../games/pixel-flight/src/ranking.js';

test('HTTP LAN scoring keeps one UUID per sortie without randomUUID', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const getRandomValues = crypto.getRandomValues.bind(crypto);
  t.after(() => Object.defineProperty(globalThis, 'crypto', original));
  Object.defineProperty(globalThis, 'crypto', {value: {getRandomValues}, configurable: true});
  const ids = [], scores = [];
  const track = createSortieTracker({onScore: score => ids.push(score.id), onEnd: score => scores.push(score)});
  track(1,true,false);
  track(2,true,false);
  track(2,true,true);
  track(3,true,false);
  track(3,true,true);
  assert.equal(ids[0],ids[1]);
  assert.notEqual(ids[1],ids[2]);
  assert.deepEqual(scores.map(s => s.kills),[2,1]);
  for (const {id} of scores) assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

for (const mode of ['complete','error','stop','two tabs']) {
  test('ship cache revision cleanup / ' + mode, async () => {
    const origin = 'https://example.org';
    const base = origin + '/games/ship-battle/';
    const previous = '?revision=' + 'a'.repeat(64);
    const revision = 'b'.repeat(64);
    const stale = base + 'old.png' + previous;
    const current = base + 'ship.png?revision=' + revision;
    const keep = [base + 'local', origin + '/other' + previous, base + 'test?revision=x',
      'https://elsewhere.example/games/ship-battle/ship.png' + previous, current];
    const urls = new Set([...keep, stale]);
    const cache = {
      keys: async () => [...urls].map(url => ({url})),
      match: async url => urls.has(url),
      put: async url => urls.add(url),
      delete: async request => urls.delete(request.url)
    };
    const listeners = {}, events = [];
    const source = await shipGameCacheWorker({'ship.png':revision,'other.png':revision});
    let calls = 0;
    runInNewContext(source, {
      self: {location:{origin}, addEventListener(type, handler){listeners[type]=handler;}},
      caches: {open:async name => {assert.equal(name,'gvy-ship-battle-resources-v1');return cache;}},
      URL, AbortController,
      fetch: async () => {
        calls++;
        if(mode === 'stop') send('stop');
        if(mode === 'error') throw Error('offline');
        return new Response('test');
      }
    });
    function send(type, id='first') {
      let done;
      listeners.message({data:{source:'gvy.ship-cache',requestId:id,type},
        source:{id,postMessage:message=>events.push([id,message.type])},waitUntil(task){done=task;}});
      return done;
    }
    const first = send('prepare');
    if (mode === 'two tabs') {
      const second = send('prepare','second');
      send('stop');
      await second;
    }
    await first;
    assert.equal(calls,1);
    assert.equal(urls.has(stale), mode === 'error' || mode === 'stop');
    for (const url of keep) assert.ok(urls.has(url));
    if (mode === 'stop') assert.ok(!events.some(([,type])=>type==='complete'));
    else assert.deepEqual(events.at(-1),mode === 'two tabs' ? ['second','complete'] : ['first',mode]);
  });
}

test('foregrounding a touch preview reobserves once and respects data saver', () => {
  const doc = new EventTarget();
  const card = Object.assign(new EventTarget(), {
    querySelector: () => ({pause(){},hasAttribute:()=>false}),
    style:{removeProperty(){}},classList:{remove(){}}
  });
  let observed = 0;
  const connection = {saveData:false};
  const preview = initGameCardPreviews({
    root:{ownerDocument:doc,querySelectorAll:()=>[card]},
    view:{matchMedia:()=>({matches:false}),navigator:{connection},
      IntersectionObserver:class {disconnect(){} observe(target){assert.equal(target,card);observed++;}}}
  });
  function visibility(hidden) {doc.hidden=hidden;doc.dispatchEvent(new Event('visibilitychange'));}
  assert.equal(observed,1);
  visibility(true);
  assert.equal(observed,1);
  visibility(false);
  assert.equal(observed,2);
  visibility(true);
  connection.saveData=true;
  visibility(false);
  assert.equal(observed,2);
  preview.cleanup();
  connection.saveData=false;
  visibility(false);
  assert.equal(observed,2);
});

test('stopping a pending cache registration releases readiness and ignores late activation', async () => {
  const registration = Promise.withResolvers();
  const posted = [];
  const serviceWorker = Object.assign(new EventTarget(),{register:()=>registration.promise});
  const cache = createShipGameCache({view:{navigator:{serviceWorker}}});
  const prepared = cache.prepare();
  const ready = cache.ready();
  cache.stop();
  await ready;
  assert.equal(await prepared,false);
  registration.resolve({installing:{state:'activated',postMessage:data=>posted.push(data)}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(posted,[]);
  cache.cleanup();
});
