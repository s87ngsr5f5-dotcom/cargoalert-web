import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { api, hashToken, dispatch, computeLineSignature } from '../backend/api.mjs';
import {
  resolveOfficialRemoteUrl,
  formatOverallAlarmLine,
  describeLineDelivery,
  describeHumanAck,
} from '../dist/status-model.mjs';

function makeDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8'));
  return {
    raw,
    close: () => raw.close(),
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() { return raw.prepare(sql).run(...args); },
            async first() { return raw.prepare(sql).get(...args) ?? null; },
            async all() { return { results: raw.prepare(sql).all(...args) }; },
          };
        },
      };
    },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };
}

function extractCookieValue(setCookieHeader) {
  assert.ok(setCookieHeader, 'Set-Cookie header must exist');
  const m = /cargoalert_view=([^;]+)/.exec(setCookieHeader);
  assert.ok(m, 'cargoalert_view cookie must be present');
  return m[1];
}

test('30-day remembered read-only session: Secure/HttpOnly/SameSite, single-device bound, revocable, expirable, and blocks control', async t => {
  const DB = makeDb();
  t.after(() => DB.close());

  const w1 = 'w'.repeat(40), v1 = 'v'.repeat(40), c1 = 'c'.repeat(40);
  const w2 = 'x'.repeat(40), v2 = 'y'.repeat(40);
  const boot = 'b'.repeat(32);
  let clock = Date.UTC(2026, 11, 5, 10, 0, 0);

  const env = {
    DB,
    CARGO_DEVICES_JSON: JSON.stringify([
      { id: 'truck-01', name: '一號貨車', notificationOwner: 'backend', uploadHash: await hashToken(w1), viewHash: await hashToken(v1) },
      { id: 'truck-02', name: '二號貨車', notificationOwner: 'backend', uploadHash: await hashToken(w2), viewHash: await hashToken(v2) },
    ]),
    CARGO_CONTROL_HASHES_JSON: JSON.stringify([
      { id: 'truck-01', controlHash: await hashToken(c1) },
    ]),
  };
  const deps = { now: () => clock };

  // Seed a normal report on truck-01
  const sessRes = await api(new Request('https://worker.test/api/v1/devices/truck-01/session', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + w1, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bootId: boot, firmware: '3.3.0', notificationOwner: 'backend' }),
  }), env, {}, deps);
  assert.equal(sessRes.status, 200);
  const { generation } = await sessRes.json();

  const okSample = { sensorId: 1, sensorName: '一號感知器', uptimeMs: 2000, valid: true, calibrated: true, state: 'normal', fault: 0, delta: 0.2 };
  const okSample2 = { sensorId: 2, sensorName: '二號感知器', uptimeMs: 2000, valid: true, calibrated: true, state: 'normal', fault: 0, delta: -0.3 };
  const repRes = await api(new Request('https://worker.test/api/v1/devices/truck-01/reports', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + w1, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      v: 1, deviceId: 'truck-01', firmware: '3.3.0', bootId: boot, sessionGeneration: generation,
      seq: 1, sentUptimeMs: 2100, networkMode: '4G', remoteLineTest: 1, simulation: false,
      sample: okSample, sensors: [okSample, okSample2], events: [],
    }),
  }), env, {}, deps);
  assert.equal(repRes.status, 200);

  // 1) Invalid viewKey cannot create session
  const badLogin = await api(new Request('https://worker.test/api/v1/auth/view-session', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + 'z'.repeat(40), 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'truck-01' }),
  }), env, {}, deps);
  assert.equal(badLogin.status, 401);

  // 2) Valid viewKey creates 30-day HttpOnly Secure SameSite cookie bound to truck-01
  const loginRes = await api(new Request('https://worker.test/api/v1/auth/view-session', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + v1, 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'truck-01' }),
  }), env, {}, deps);
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('Set-Cookie');
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('SameSite=Lax'));
  assert.ok(setCookie.includes('Secure'));
  assert.ok(setCookie.includes('Max-Age=2592000'));
  const rawSessionTok = extractCookieValue(setCookie);
  assert.notEqual(rawSessionTok, v1, 'Cookie must be an opaque session token, never the raw view key');

  // Verify DB stores ONLY hash, not raw session token or raw view key
  const storedRows = DB.raw.prepare('SELECT token_hash, device_id FROM view_sessions').all();
  assert.equal(storedRows.length, 1);
  assert.equal(storedRows[0].device_id, 'truck-01');
  assert.notEqual(storedRows[0].token_hash, rawSessionTok);
  assert.equal(storedRows[0].token_hash, await hashToken(rawSessionTok));

  // 3) GET /api/v1/auth/view-session restores device automatically
  const checkRes = await api(new Request('https://worker.test/api/v1/auth/view-session', {
    method: 'GET',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}` },
  }), env, {}, deps);
  assert.equal(checkRes.status, 200);
  const checkJson = await checkRes.json();
  assert.equal(checkJson.authenticated, true);
  assert.equal(checkJson.deviceId, 'truck-01');
  assert.equal(checkJson.readOnly, true);

  // 4) Cookie can read truck-01 status
  const statusOk = await api(new Request('https://worker.test/api/v1/devices/truck-01/status', {
    method: 'GET',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}` },
  }), env, {}, deps);
  assert.equal(statusOk.status, 200);
  const statusJson = await statusOk.json();
  assert.equal(statusJson.authMode, 'cookie');
  assert.equal(statusJson.readOnlySession, true);

  // 5) Cookie is SINGLE-DEVICE BOUND: cannot read truck-02!
  const otherDev = await api(new Request('https://worker.test/api/v1/devices/truck-02/status', {
    method: 'GET',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}` },
  }), env, {}, deps);
  assert.equal(otherDev.status, 401);

  // 6) Read-only cookie CANNOT recalibrate or trigger LINE test (must return 403!)
  const recalCookie = await api(new Request('https://worker.test/api/v1/devices/truck-01/recalibrate', {
    method: 'POST',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: '11111111-2222-4333-8444-555555555501', target: 'all' }),
  }), env, {}, deps);
  assert.equal(recalCookie.status, 403);

  const lineTestCookie = await api(new Request('https://worker.test/api/v1/devices/truck-01/line-test', {
    method: 'POST',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: '11111111-2222-4333-8444-555555555502' }),
  }), env, {}, deps);
  assert.equal(lineTestCookie.status, 403);

  // Explicit control key Bearer still works for recalibrate
  const recalCtrl = await api(new Request('https://worker.test/api/v1/devices/truck-01/recalibrate', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + c1, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: '11111111-2222-4333-8444-555555555503', target: 'all' }),
  }), env, {}, deps);
  assert.equal(recalCtrl.status, 200);

  // 7) DELETE /api/v1/auth/view-session revokes session immediately in DB
  const revokeRes = await api(new Request('https://worker.test/api/v1/auth/view-session', {
    method: 'DELETE',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}` },
  }), env, {}, deps);
  assert.equal(revokeRes.status, 200);
  assert.ok(revokeRes.headers.get('Set-Cookie').includes('Max-Age=0'));

  const afterRevoke = await api(new Request('https://worker.test/api/v1/devices/truck-01/status', {
    method: 'GET',
    headers: { Cookie: `cargoalert_view=${rawSessionTok}` },
  }), env, {}, deps);
  assert.equal(afterRevoke.status, 401);

  // 8) Expiration after 30 days rejects session
  const login2 = await api(new Request('https://worker.test/api/v1/auth/view-session', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + v1, 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'truck-01' }),
  }), env, {}, deps);
  const tok2 = extractCookieValue(login2.headers.get('Set-Cookie'));
  clock += 30 * 24 * 60 * 60 * 1000 + 1000;
  const expiredCheck = await api(new Request('https://worker.test/api/v1/auth/view-session', {
    method: 'GET',
    headers: { Cookie: `cargoalert_view=${tok2}` },
  }), env, {}, deps);
  assert.equal(expiredCheck.status, 401);
  assert.ok(expiredCheck.headers.get('Set-Cookie').includes('Max-Age=0'));
});

test('LINE retry-key 409 accepted vs unconfirmed, explicit 400 failure, and instant latestAckMs on /status', async t => {
  const DB = makeDb();
  t.after(() => DB.close());

  const w = 'w'.repeat(40), v = 'v'.repeat(40), boot = 'c'.repeat(32);
  const lineUser = 'U' + '3'.repeat(32);
  const secret = 'unit-test-secret-only';
  let clock = Date.UTC(2026, 11, 5, 11, 0, 0);
  const env = {
    DB,
    LINE_CHANNEL_ACCESS_TOKEN: 'MOCK_TOKEN',
    LINE_CHANNEL_SECRET: secret,
    CARGO_DEVICES_JSON: JSON.stringify([{
      id: 'truck-line', name: 'LINE 測試車', notificationOwner: 'backend', simulation: false,
      lineTo: lineUser, lineAckUserIds: [lineUser],
      uploadHash: await hashToken(w), viewHash: await hashToken(v),
    }]),
  };

  let mode = '409-accepted';
  const deps = {
    now: () => clock,
    fetcher: async () => {
      if (mode === '409-accepted') return new Response('{}', { status: 409, headers: { 'x-line-accepted-request-id': 'req-123' } });
      if (mode === '409-unconfirmed') return new Response('{}', { status: 409 });
      if (mode === '400-rejected') return new Response('{}', { status: 400 });
      return new Response('{}', { status: 200 });
    },
  };

  const req = (act, body, tok) => api(new Request('https://worker.test/api/v1/devices/truck-line/' + act, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + (tok || (body === undefined ? v : w)), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env, {}, deps);

  const { generation } = await (await req('session', { bootId: boot, firmware: '3.3.0', notificationOwner: 'backend' })).json();
  const s1 = { sensorId: 1, sensorName: '一號感知器', locationLabel: '前左', uptimeMs: 4000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 6.5 };

  // Event 1: 409 WITH x-line-accepted-request-id => accepted
  mode = '409-accepted';
  await req('reports', { v: 1, deviceId: 'truck-line', firmware: '3.3.0', bootId: boot, sessionGeneration: generation, seq: 1, sentUptimeMs: 4100, networkMode: '4G', simulation: false, sample: s1, sensors: [s1], events: [{ bootId: boot, seq: 1, sensorId: 1, type: 'alarm', uptimeMs: 4000, epochMs: null, sample: s1 }] });

  // Event 2: 409 WITHOUT accepted header => unknown
  mode = '409-unconfirmed';
  clock += 5000;
  await req('reports', { v: 1, deviceId: 'truck-line', firmware: '3.3.0', bootId: boot, sessionGeneration: generation, seq: 2, sentUptimeMs: 9100, networkMode: '4G', simulation: false, sample: s1, sensors: [s1], events: [{ bootId: boot, seq: 2, sensorId: 1, type: 'alarm', uptimeMs: 9000, epochMs: null, sample: s1 }] });

  // Event 3: Explicit 400 => failed
  mode = '400-rejected';
  clock += 5000;
  await req('reports', { v: 1, deviceId: 'truck-line', firmware: '3.3.0', bootId: boot, sessionGeneration: generation, seq: 3, sentUptimeMs: 14100, networkMode: '4G', simulation: false, sample: s1, sensors: [s1], events: [{ bootId: boot, seq: 3, sensorId: 1, type: 'alarm', uptimeMs: 14000, epochMs: null, sample: s1 }] });

  await dispatch(env, deps, 'truck-line');
  await dispatch(env, deps, 'truck-line');

  const evs = (await (await req('events')).json()).events;
  const bySeq = Object.fromEntries(evs.map(e => [e.seq, e]));
  assert.equal(bySeq[1].line_delivery_state, 'accepted');
  assert.equal(bySeq[2].line_delivery_state, 'unknown');
  assert.equal(bySeq[3].line_delivery_state, 'failed');

  // Webhook ack updates latestAckMs on /status immediately without any new device report!
  const beforeSt = await (await req('status')).json();
  assert.equal(beforeSt.latestAckMs, null);

  clock += 3000;
  const evId1 = `truck-line:${boot}:1`;
  const raw = new TextEncoder().encode(JSON.stringify({
    events: [{ type: 'postback', source: { userId: lineUser }, postback: { data: `action=ack&eventId=${encodeURIComponent(evId1)}&sensorId=1` } }],
  }));
  const sig = await computeLineSignature(raw, secret);
  const wh = await api(new Request('https://worker.test/api/v1/line/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Line-Signature': sig },
    body: raw,
  }), env, {}, deps);
  assert.equal(wh.status, 200);

  const afterSt = await (await req('status')).json();
  assert.equal(afterSt.latestAckMs, clock);
});

test('status-model helpers format muted alarm, stale unresolved alarm, simulation-skipped and official URL guard', () => {
  assert.equal(resolveOfficialRemoteUrl(''), '');
  assert.equal(resolveOfficialRemoteUrl('http://insecure.example'), '');
  assert.equal(resolveOfficialRemoteUrl('https://cargoalert-arm-monitor.alondragallard.chatgpt.site/'), 'https://cargoalert-arm-monitor.alondragallard.chatgpt.site/remote.html');

  const now = 1760000010000;
  const liveMuted = formatOverallAlarmLine([{ id: 1, loc: '前左' }], now - 3000, now, { muted: true });
  assert.ok(liveMuted.includes('鬆脫中・已靜音'));

  const staleUnresolved = formatOverallAlarmLine([{ id: 1, loc: '前左' }], now - 75000, now, { unresolved: true, freshnessTag: '目前資料逾時' });
  assert.ok(staleUnresolved.includes('最後回報有鬆脫，目前狀態未知'));

  assert.equal(describeLineDelivery('simulation_skipped').text, '未外送（展示模式）');
  assert.ok(!describeLineDelivery('simulation_skipped').text.includes('模擬'));
  assert.equal(describeHumanAck('unacknowledged').text, '尚未確認');
  assert.ok(!describeHumanAck('acknowledged', 1760000010000).text.includes('模擬'));
});

test('concise LINE card shows nearby road name (no raw coords or UUID clutter) and /api/v1/geocode resolves roads', async t => {
  const DB = makeDb();
  t.after(() => DB.close());

  const w = 'w'.repeat(40), v = 'v'.repeat(40), boot = 'd'.repeat(32);
  const lineUser = 'U' + '4'.repeat(32);
  const env = {
    DB,
    LINE_CHANNEL_ACCESS_TOKEN: 'MOCK_TOKEN',
    LINE_CHANNEL_SECRET: 'unit-test-secret',
    CARGO_DEVICES_JSON: JSON.stringify([{
      id: 'truck-geo', name: '一號 3.5T 貨車', notificationOwner: 'backend', simulation: false,
      lineTo: lineUser, lineAckUserIds: [lineUser],
      uploadHash: await hashToken(w), viewHash: await hashToken(v),
    }]),
  };
  let lastLineBody = null;
  const deps = {
    now: () => Date.UTC(2026, 11, 7, 13, 10, 0),
    fetcher: async (url, opts) => {
      if (String(url).startsWith('https://api.line.me/')) {
        lastLineBody = JSON.parse(opts.body);
        return new Response('{}', { status: 200 });
      }
      if (String(url).includes('nominatim.openstreetmap.org')) {
        return new Response(JSON.stringify({ address: { city: '臺中市', suburb: '西屯區', road: '臺灣大道四段' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error('unexpected fetch ' + url);
    },
  };

  // 1) /api/v1/geocode resolves Nominatim address to readable road name
  const geoOk = await api(new Request('https://worker.test/api/v1/geocode?lat=24.1788&lng=120.6352'), env, {}, deps);
  assert.equal(geoOk.status, 200);
  const geoJson = await geoOk.json();
  assert.equal(geoJson.roadName, '臺中市西屯區 臺灣大道四段附近');
  assert.equal(geoJson.source, 'nominatim');

  // 2) Fallback resolves near-highway landmark when external lookup fails (never raw coordinates)
  const geoFallback = await api(new Request('https://worker.test/api/v1/geocode?lat=24.1788&lng=120.6352'), env, {}, {
    now: deps.now,
    fetcher: async () => { throw new Error('offline'); },
  });
  assert.equal(geoFallback.status, 200);
  const fbJson = await geoFallback.json();
  assert.ok(fbJson.roadName.includes('國道 1 號 台中交流道'));
  assert.ok(!/24\.17/.test(fbJson.roadName));

  // 3) Alarm report with geo.roadName produces concise LINE Flex card & populates events + CSV
  const req = (act, body) => api(new Request('https://worker.test/api/v1/devices/truck-geo/' + act, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + (body === undefined ? v : w), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env, {}, deps);
  const { generation } = await (await req('session', { bootId: boot, firmware: '3.3.0', notificationOwner: 'backend' })).json();
  const s1 = { sensorId: 1, sensorName: '一號感知器', locationLabel: '前左', uptimeMs: 5000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 6.8 };
  const geo = { roadName: '國道 1 號 台中交流道（臺灣大道）附近', lat: 24.1788, lng: 120.6352 };
  const rep = await req('reports', {
    v: 1, deviceId: 'truck-geo', firmware: '3.3.0', bootId: boot, sessionGeneration: generation,
    seq: 1, sentUptimeMs: 5100, networkMode: '4G', simulation: false, sample: s1, sensors: [s1], geo,
    events: [{ bootId: boot, seq: 1, sensorId: 1, sensorName: '一號感知器', locationLabel: '前左', type: 'alarm', uptimeMs: 5000, epochMs: null, sample: s1, geo }],
  });
  assert.equal(rep.status, 200);
  assert.ok(lastLineBody);
  const flex = lastLineBody.messages[0];
  const bodyTexts = flex.contents.body.contents.map(x => x.text).join('\n');
  assert.ok(bodyTexts.includes('車輛：一號 3.5T 貨車'));
  assert.ok(bodyTexts.includes('偏移：+6.8°'));
  assert.ok(bodyTexts.includes('路段：國道 1 號 台中交流道（臺灣大道）附近'));
  assert.ok(!bodyTexts.includes('事件編號'), 'Concise LINE body must NOT print verbose event UUID');
  assert.ok(!bodyTexts.includes('24.1788'), 'Concise LINE body must NOT print raw decimal coordinates');
  assert.ok(!bodyTexts.includes('模擬') && !flex.altText.includes('模擬'), 'LINE push message must NOT display 模擬');
  assert.equal(flex.contents.footer.contents[0].action.label, '我已收到');
  assert.equal(flex.contents.footer.contents[1].action.label, '查看事發路段地圖');

  const evs = (await (await req('events')).json()).events;
  assert.equal(evs[0].road_name, '國道 1 號 台中交流道（臺灣大道）附近');
  const csv = await (await req('events.csv')).text();
  assert.ok(csv.includes('road_name'));
  assert.ok(csv.includes('國道 1 號 台中交流道（臺灣大道）附近'));
});
