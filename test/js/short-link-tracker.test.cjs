const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');

function setup() {
  let clock = 0, serial = 0, failNext = false, observer;
  const calls = [], timers = new Map(), listeners = new Map();
  const element = { isConnected: true };
  const document = { documentElement: element, visibilityState: 'visible',
    addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key) };
  const window = { document, navigator: { language: 'en' },
    location: { href: 'https://example.org/?cid=019ade10-0000-7000-8000-000000000001&sl=PAGE' },
    performance: { now: () => clock }, crypto, innerWidth: 1000, innerHeight: 800,
    setInterval: fn => { timers.set(++serial, fn); return serial; }, clearInterval: id => timers.delete(id),
    setTimeout: fn => { queueMicrotask(fn); return ++serial; }, console,
    addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key),
    IntersectionObserver: class { constructor(fn) { observer = fn; } observe() {} disconnect() {} },
    fetch: async (url, options) => {
      const params = new URLSearchParams(options.body); calls.push(params);
      if (params.get('op') === 'start') return { ok: true, json: async () => ({
        cid: params.get('cid') || `019ade10-0000-7000-8000-${String(++serial).padStart(12, '0')}`,
        bindings: { EVENT_KIND: 'kind', SEQUENCE: 'seq', MEASUREMENT_STATE: 'state', VISIBILITY_RATIO: 'ratio' },
        visibilityRatio: .5, checkpointMs: 15000 }) };
      if (failNext) { failNext = false; throw new Error('lost response'); }
      return { ok: true, status: 202 };
    }
  };
  vm.runInNewContext(fs.readFileSync('js/short-link-tracker.js', 'utf8'), { window, URL, URLSearchParams, Intl, Date, Promise, Set, WeakMap, Number, Object, Error });
  return { window, calls, element, listeners, timers, time: value => clock = value,
    intersect: ratio => observer([{ target: element, intersectionRatio: ratio }]), fail: () => failNext = true };
}

test('page preserves backend redirect cid and excludes hidden time', async () => {
  const e = setup();
  const tracker = await e.window.ShortLinkTracker.start({ url: 'https://servicewand.com/r/PAGE', page: true });
  assert.equal(tracker.cid, '019ade10-0000-7000-8000-000000000001');
  assert.equal(e.calls[0].get('cid'), tracker.cid);
  e.time(3000); e.window.document.visibilityState = 'hidden'; e.listeners.get('visibilitychange')();
  e.time(8000); e.window.document.visibilityState = 'visible'; e.listeners.get('visibilitychange')();
  e.time(10000); await tracker.stop();
  const final = e.calls.find(p => p.get('kind') === 'FINAL');
  assert.equal(final.get('periodMs'), '5000'); assert.equal(final.get('state'), 'COMPLETE');
  assert.equal(e.timers.size, 0);
  assert.ok(e.calls.every(p => p.get('cid') === tracker.cid));
});

test('retry keeps observation key and payload; rotated creative gets a different backend cid', async () => {
  const e = setup();
  const first = await e.window.ShortLinkTracker.rotate(e.element, 'https://servicewand.com/r/AD_ONE');
  assert.equal(e.calls[0].get('cid'), null);
  e.intersect(.7); e.time(2000); e.fail(); await first.checkpoint();
  const checkpoints = e.calls.filter(p => p.get('kind') === 'CHECKPOINT');
  assert.equal(checkpoints.length, 2); assert.equal(checkpoints[0].toString(), checkpoints[1].toString());
  const next = await e.window.ShortLinkTracker.rotate(e.element, 'https://servicewand.com/r/AD_TWO');
  assert.notEqual(first.cid, next.cid);
  const finalIndex = e.calls.findIndex(p => p.get('kind') === 'FINAL');
  const starts = e.calls.map((p,i) => p.get('op') === 'start' ? i : -1).filter(i => i >= 0);
  assert.ok(finalIndex < starts[1]); await next.stop();
});

test('off-screen ad records measured zero and never invents visible time', async () => {
  const e = setup(); const tracker = await e.window.ShortLinkTracker.rotate(e.element, 'https://servicewand.com/r/AD');
  e.time(9000); e.intersect(.1); await tracker.stop();
  assert.equal(e.calls.find(p => p.get('kind') === 'FINAL').get('periodMs'), '0');
  assert.equal(e.calls.filter(p => p.get('kind') === 'VISIBLE').length, 0);
});

test('denied geolocation never triggers a browser prompt or location request', async () => {
  const e = setup(); let requests = 0;
  e.window.navigator.permissions = { query: async () => ({ state: 'denied' }) };
  e.window.navigator.geolocation = { getCurrentPosition: () => requests++ };
  const tracker = await e.window.ShortLinkTracker.start({ url: 'https://servicewand.com/r/PAGE', page: true });
  await Promise.resolve(); assert.equal(requests, 0); await tracker.stop();
});

test('lost initialization response is not retried with a fabricated cid', async () => {
  const e = setup(); let requests = 0;
  e.window.fetch = async () => { requests++; throw new Error('response lost'); };
  await assert.rejects(e.window.ShortLinkTracker.start({ url: 'https://servicewand.com/r/AD' }));
  assert.equal(requests, 1); assert.equal(e.timers.size, 0);
});
