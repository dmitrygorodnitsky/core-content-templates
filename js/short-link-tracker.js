/* Core Ads exposure tracking. Correlation IDs are issued exclusively by the server.
 * Load this MediaAsset from VERTICAL_LANGUAGE_JTE, alongside dynamic-form.js.
 */
(function (global) {
  'use strict';
  const active = new WeakMap();
  const sleep = ms => new Promise(resolve => global.setTimeout(resolve, ms));

  async function start(options) {
    const endpoint = new URL(options.url, global.location.href);
    if (!/^https?:$/.test(endpoint.protocol)) throw new Error('Invalid short-link URL');
    const element = options.element || global.document.documentElement;
    if (active.has(element)) await active.get(element).stop();
    // The configured URL identifies the trusted callback origin; sl is only a link hint.
    const page = new URL(global.location.href);
    let cid = options.cid;
    if (cid === undefined && options.page === true && page.searchParams.get('sl') === endpoint.pathname.split('/').pop()) {
      cid = page.searchParams.get('cid');
    }
    const initial = new URLSearchParams(endpoint.search);
    initial.delete('cid'); initial.delete('periodMs'); initial.delete('eventId'); initial.set('op', 'start');
    if (cid) initial.set('cid', cid);
    endpoint.search = ''; endpoint.hash = '';
    // Do not retry start: a lost response may already have created a new exposure.
    const response = await global.fetch(endpoint, { method: 'POST', body: initial, credentials: 'omit' });
    if (!response.ok) throw new Error('Exposure initialization failed: ' + response.status);
    const config = await response.json();
    cid = config.cid;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cid)) throw new Error('Invalid backend cid');
    const bindings = config.bindings || {};
    if (!bindings.EVENT_KIND) throw new Error('EVENT_KIND must have a query binding');
    const ratio = Number(config.visibilityRatio);
    const checkpointMs = Number(config.checkpointMs);
    if (!(ratio > 0 && ratio <= 1 && checkpointMs >= 1000 && checkpointMs <= 300000)) throw new Error('Invalid visibility configuration');
    let total = 0, since = null, intersection = options.page === true ? 1 : 0, stopped = false, sequence = 0;
    const pending = new Set();
    const now = () => global.performance.now();
    const duration = () => Math.max(0, Math.round(total + (since === null ? 0 : now() - since)));

    function attributes(extra) {
      return Object.assign({
        LANGUAGE: global.navigator.language,
        TIMEZONE: Intl.DateTimeFormat().resolvedOptions().timeZone,
        VIEWPORT_WIDTH: global.innerWidth, VIEWPORT_HEIGHT: global.innerHeight,
        VISIBILITY_RATIO: intersection, SEQUENCE: ++sequence
      }, extra);
    }

    async function deliver(body) {
      // Keep the original payload/eventId for every retry, including after finalization.
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const result = await global.fetch(endpoint, { method: 'POST', body, credentials: 'omit', keepalive: true });
          if (result.ok) return true;
          if (result.status < 500 && result.status !== 429) return false;
        } catch (_) { /* A retry uses the same observation key. */ }
        if (attempt < 3) await sleep(500 * Math.pow(2, attempt));
      }
      return false;
    }

    function record(kind, extra) {
      const body = new URLSearchParams(initial);
      body.delete('op'); body.set('cid', cid);
      // This is an observation retry key, never a correlation ID.
      body.set('eventId', global.crypto.randomUUID());
      body.set('periodMs', String(duration()));
      const values = attributes(Object.assign({ EVENT_KIND: kind,
        MEASUREMENT_STATE: kind === 'FINAL' ? 'COMPLETE' : 'INCOMPLETE' }, extra));
      for (const [code, parameter] of Object.entries(bindings)) {
        if (values[code] !== undefined && values[code] !== null) body.set(parameter, String(values[code]));
      }
      const task = deliver(body);
      pending.add(task); task.finally(() => pending.delete(task));
      return task;
    }

    function visibility() {
      if (stopped) return;
      const visible = global.document.visibilityState === 'visible' && intersection >= ratio && element.isConnected;
      if (visible && since === null) { since = now(); record('VISIBLE'); }
      else if (!visible && since !== null) { total += now() - since; since = null; record('HIDDEN'); }
    }
    const observer = new global.IntersectionObserver(entries => {
      for (const entry of entries) if (entry.target === element) { intersection = entry.intersectionRatio; visibility(); }
    }, { threshold: [0, ratio, 1] });
    if (options.page !== true) observer.observe(element);
    global.document.addEventListener('visibilitychange', visibility);
    const timer = global.setInterval(() => {
      if (!element.isConnected) { stop(); return; }
      record('CHECKPOINT');
    }, checkpointMs);
    const pagehide = event => {
      stop();
      // A back-forward-cache restoration is a new exposure with a backend-issued ID.
      if (event.persisted) global.addEventListener('pageshow', event => {
        if (event.persisted) start(Object.assign({}, options, { cid: null })).catch(reportError);
      }, { once: true });
    };
    global.addEventListener('pagehide', pagehide);

    function stop() {
      if (stopped) return Promise.all(Array.from(pending));
      if (since !== null) { total += now() - since; since = null; }
      stopped = true;
      global.clearInterval(timer); observer.disconnect();
      global.document.removeEventListener('visibilitychange', visibility);
      global.removeEventListener('pagehide', pagehide);
      active.delete(element);
      record('FINAL');
      return Promise.all(Array.from(pending));
    }
    const tracker = { cid, stop, checkpoint: () => record('CHECKPOINT'), visibleMs: duration };
    active.set(element, tracker);
    record('LOADED'); visibility();

    // Capture location only when permission is already granted. Never open a prompt.
    if (global.navigator.permissions && global.navigator.geolocation) {
      global.navigator.permissions.query({ name: 'geolocation' }).then(permission => {
        if (permission.state !== 'granted' || stopped || !bindings.LATITUDE || !bindings.LONGITUDE) return;
        global.navigator.geolocation.getCurrentPosition(position => {
          if (!stopped) record('CONTEXT', { LATITUDE: position.coords.latitude, LONGITUDE: position.coords.longitude,
            GEO_ACCURACY_METERS: position.coords.accuracy, GEO_SOURCE: 'BROWSER',
            GEO_OBSERVED: new Date(position.timestamp).toISOString() });
        }, () => {}, { maximumAge: 60000, timeout: 3000 });
      }).catch(() => {});
    }
    return tracker;
  }

  function reportError(error) { if (global.console) global.console.warn('ShortLinkTracker:', error.message); }
  global.ShortLinkTracker = {
    start,
    // Call before replacing/removing the old creative. Every creative uses its own link.
    async rotate(element, url) { return start({ element, url, cid: null }); },
    async stop(element) { if (active.has(element)) return active.get(element).stop(); }
  };
})(window);
