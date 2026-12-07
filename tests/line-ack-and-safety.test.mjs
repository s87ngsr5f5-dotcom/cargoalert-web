import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { api, hashToken, dispatch, computeLineSignature } from '../backend/api.mjs';

function makeDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8'));
  return {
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

async function makeFixture(t, { owner = 'backend', simulation = false, fetcher } = {}) {
  const DB = makeDb();
  t.after(() => DB.close());
  const writeTok = 'w'.repeat(40), readTok = 'r'.repeat(40), boot = 'a'.repeat(32);
  const lineUser = 'U' + '1'.repeat(32);
  const lineUser2 = 'U' + '2'.repeat(32);
  const secret = 'test-channel-secret-never-production';
  let clock = Date.UTC(2026, 11, 5, 8, 41, 0);
  const calls = [];
  const env = {
    DB,
    LINE_CHANNEL_ACCESS_TOKEN: 'MOCK_TOKEN_NOT_REAL',
    LINE_CHANNEL_SECRET: secret,
    CARGO_DEVICES_JSON: JSON.stringify([{
      id: 'truck-01',
      name: '3.5T 測試貨車',
      notificationOwner: owner,
      simulation,
      lineTo: lineUser,
      lineAckUserIds: [lineUser, lineUser2],
      uploadHash: await hashToken(writeTok),
      viewHash: await hashToken(readTok),
    }]),
  };
  const deps = {
    now: () => clock,
    fetcher: fetcher || (async (url, opts) => {
      calls.push({ url, opts, body: JSON.parse(opts.body) });
      return new Response('{}', { status: 200 });
    }),
  };
  const req = (action, body, tok) => api(new Request('https://unit.test/api/v1/devices/truck-01/' + action, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + (tok || (body === undefined ? readTok : writeTok)), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env, {}, deps);

  const webhook = async (payloadObj, { sigOverride, secretOverride } = {}) => {
    const raw = new TextEncoder().encode(JSON.stringify(payloadObj));
    const sig = sigOverride !== undefined ? sigOverride : await computeLineSignature(raw, secretOverride || secret);
    return api(new Request('https://unit.test/api/v1/line/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Line-Signature': sig },
      body: raw,
    }), env, {}, deps);
  };

  const sessRes = await req('session', { bootId: boot, firmware: '3.3.0', notificationOwner: owner });
  assert.equal(sessRes.status, 200);
  const { generation } = await sessRes.json();

  return { DB, env, deps, calls, req, webhook, boot, generation, lineUser, lineUser2, advance(ms) { clock += ms; } };
}

test('LINE HTTP 200 marks accepted (not delivered) with Flex postback button, and webhook ack updates only matching event', async t => {
  const f = await makeFixture(t);
  const s1Alarm = { sensorId: 1, sensorName: '一號感知器', locationLabel: '前左', uptimeMs: 5000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 6.2 };
  const s2Alarm = { sensorId: 2, sensorName: '二號感知器', locationLabel: '後右', uptimeMs: 5100, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: -7.1 };

  const rep = await f.req('reports', {
    v: 1, deviceId: 'truck-01', firmware: '3.3.0', bootId: f.boot, sessionGeneration: f.generation,
    seq: 1, sentUptimeMs: 5200, networkMode: '4G', simulation: false, sample: s1Alarm, sensors: [s1Alarm, s2Alarm],
    events: [
      { bootId: f.boot, seq: 1, sensorId: 1, sensorName: '一號感知器', locationLabel: '前左', type: 'alarm', uptimeMs: 5000, epochMs: null, sample: s1Alarm },
      { bootId: f.boot, seq: 2, sensorId: 2, sensorName: '二號感知器', locationLabel: '後右', type: 'alarm', uptimeMs: 5100, epochMs: null, sample: s2Alarm },
    ],
  });
  assert.equal(rep.status, 200);
  // Dispatch second queued event as well
  await dispatch(f.env, f.deps, 'truck-01');
  assert.equal(f.calls.length, 2);

  // Verify Flex message contains "我已收到" postback button with exact eventId + sensorId
  const msg1 = f.calls[0].body.messages[0];
  assert.equal(msg1.type, 'flex');
  const btn1 = msg1.contents.footer.contents[0];
  assert.equal(btn1.action.type, 'postback');
  assert.equal(btn1.action.label, '我已收到');
  const evId1 = `truck-01:${f.boot}:1`;
  const evId2 = `truck-01:${f.boot}:2`;
  assert.ok(btn1.action.data.includes(encodeURIComponent(evId1)));
  assert.ok(btn1.action.data.includes('sensorId=1'));

  // Before any human click: HTTP 200 => line_delivery_state='accepted', ack_state='unacknowledged', phoneDelivery='unknown'
  let evRes = await (await f.req('events')).json();
  const row1Before = evRes.events.find(e => e.id === evId1);
  const row2Before = evRes.events.find(e => e.id === evId2);
  assert.equal(row1Before.line_delivery_state, 'accepted');
  assert.equal(row1Before.ack_state, 'unacknowledged');
  assert.equal(row1Before.ack_ms, null);
  assert.equal(evRes.phoneDelivery, 'unknown');

  // 1) Invalid signature must return 401 and NOT acknowledge
  const badSig = await f.webhook({ events: [{ type: 'postback', source: { userId: f.lineUser }, postback: { data: `action=ack&eventId=${encodeURIComponent(evId1)}&sensorId=1` } }] }, { sigOverride: 'invalid-sig' });
  assert.equal(badSig.status, 401);

  // 2) Unauthorized userId must be rejected and NOT acknowledge
  const unauthRes = await f.webhook({ events: [{ type: 'postback', source: { userId: 'U' + '9'.repeat(32) }, postback: { data: `action=ack&eventId=${encodeURIComponent(evId1)}&sensorId=1` } }] });
  assert.equal(unauthRes.status, 200);
  const unauthJson = await unauthRes.json();
  assert.equal(unauthJson.acknowledged, 0);
  assert.equal(unauthJson.rejected.unauthorized, 1);

  // 3) Cross-strap sensor mismatch must be rejected (cannot ack Sensor #1 event using sensorId=2)
  const mismatchRes = await f.webhook({ events: [{ type: 'postback', source: { userId: f.lineUser }, postback: { data: `action=ack&eventId=${encodeURIComponent(evId1)}&sensorId=2` } }] });
  assert.equal(mismatchRes.status, 200);
  const mismatchJson = await mismatchRes.json();
  assert.equal(mismatchJson.acknowledged, 0);
  assert.equal(mismatchJson.rejected.sensorMismatch, 1);

  // 4) Valid signed postback acknowledges ONLY evId1, leaving evId2 unacknowledged
  f.advance(60000);
  const ackRes = await f.webhook({ events: [{ type: 'postback', source: { userId: f.lineUser }, postback: { data: `action=ack&eventId=${encodeURIComponent(evId1)}&sensorId=1` } }] });
  assert.equal(ackRes.status, 200);
  const ackJson = await ackRes.json();
  assert.equal(ackJson.acknowledged, 1);
  assert.equal(ackJson.duplicates, 0);

  evRes = await (await f.req('events')).json();
  const row1After = evRes.events.find(e => e.id === evId1);
  const row2After = evRes.events.find(e => e.id === evId2);
  assert.equal(row1After.ack_state, 'acknowledged');
  assert.ok(Number.isFinite(row1After.ack_ms));
  const firstAckMs = row1After.ack_ms;
  assert.equal(row2After.ack_state, 'unacknowledged');
  assert.equal(row2After.ack_ms, null);

  // 5) Duplicate click / webhook redelivery must NOT overwrite original ack_ms
  f.advance(45000);
  const dupRes = await f.webhook({ events: [{ type: 'postback', source: { userId: f.lineUser2 }, postback: { data: `action=ack&eventId=${encodeURIComponent(evId1)}&sensorId=1` } }] });
  assert.equal(dupRes.status, 200);
  const dupJson = await dupRes.json();
  assert.equal(dupJson.acknowledged, 0);
  assert.equal(dupJson.duplicates, 1);

  evRes = await (await f.req('events')).json();
  assert.equal(evRes.events.find(e => e.id === evId1).ack_ms, firstAckMs);

  // Status endpoint surfaces latestLineAlert with delivery + ack state
  const st = await (await f.req('status')).json();
  assert.ok(st.latestLineAlert);
  assert.equal(st.latestLineAlert.lineDeliveryState, 'accepted');
});

test('LINE fetch timeout marks outcome as unknown (never failed or undelivered)', async t => {
  const f = await makeFixture(t, {
    fetcher: async () => { throw new DOMException('timed out', 'TimeoutError'); },
  });
  const s1Alarm = { sensorId: 1, sensorName: '一號感知器', uptimeMs: 5000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 6.8 };
  const rep = await f.req('reports', {
    v: 1, deviceId: 'truck-01', firmware: '3.3.0', bootId: f.boot, sessionGeneration: f.generation,
    seq: 1, sentUptimeMs: 5100, networkMode: '4G', simulation: false, sample: s1Alarm, sensors: [s1Alarm],
    events: [{ bootId: f.boot, seq: 1, sensorId: 1, sensorName: '一號感知器', type: 'alarm', uptimeMs: 5000, epochMs: null, sample: s1Alarm }],
  });
  assert.equal(rep.status, 200);
  const ev = (await (await f.req('events')).json()).events[0];
  assert.equal(ev.line_delivery_state, 'unknown');
  assert.equal(ev.ack_state, 'unacknowledged');
  // Even after exhausting 5 timeout attempts, final state stays 'unknown' (not 'failed')
  for (let i = 0; i < 4; i++) {
    f.advance(90000);
    await dispatch(f.env, f.deps, 'truck-01');
  }
  const evFinal = (await (await f.req('events')).json()).events[0];
  assert.equal(evFinal.line_state, 'unknown');
  assert.equal(evFinal.line_delivery_state, 'unknown');
});

test('device-direct mode matches webhook ack via lineEventId', async t => {
  const f = await makeFixture(t, { owner: 'device' });
  const extKey = '10f99595-17b8-4255-b541-581dbfe3169a';
  const s1Alarm = { sensorId: 1, sensorName: '一號感知器', uptimeMs: 5000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 8.4 };
  const rep = await f.req('reports', {
    v: 1, deviceId: 'truck-01', firmware: '3.3.0', bootId: f.boot, sessionGeneration: f.generation,
    seq: 1, sentUptimeMs: 5100, networkMode: '4G', notificationOwner: 'device', simulation: false, sample: s1Alarm, sensors: [s1Alarm],
    events: [{ bootId: f.boot, seq: 1, sensorId: 1, sensorName: '一號感知器', lineEventId: extKey, type: 'alarm', uptimeMs: 5000, epochMs: null, sample: s1Alarm }],
  });
  assert.equal(rep.status, 200);
  assert.equal(f.calls.length, 0);

  const ackRes = await f.webhook({ events: [{ type: 'postback', source: { userId: f.lineUser }, postback: { data: `action=ack&eventId=${encodeURIComponent(extKey)}&sensorId=1` } }] });
  assert.equal(ackRes.status, 200);
  assert.equal((await ackRes.json()).acknowledged, 1);

  const ev = (await (await f.req('events')).json()).events[0];
  assert.equal(ev.ack_state, 'acknowledged');
});

test('simulation device skips LINE call and marks simulation_skipped', async t => {
  const f = await makeFixture(t, { simulation: true });
  const s1Alarm = { sensorId: 1, sensorName: '一號感知器', uptimeMs: 5000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 7.5 };
  const rep = await f.req('reports', {
    v: 1, deviceId: 'truck-01', firmware: '3.3.0', bootId: f.boot, sessionGeneration: f.generation,
    seq: 1, sentUptimeMs: 5100, networkMode: '4G', simulation: true, sample: s1Alarm, sensors: [s1Alarm],
    events: [{ bootId: f.boot, seq: 1, sensorId: 1, sensorName: '一號感知器', type: 'alarm', uptimeMs: 5000, epochMs: null, sample: s1Alarm }],
  });
  assert.equal(rep.status, 200);
  assert.equal(f.calls.length, 0);
  const ev = (await (await f.req('events')).json()).events[0];
  assert.equal(ev.line_delivery_state, 'simulation_skipped');
});

test('rebuilt Worker bundle serves static assets, routes LINE webhook, and contains no secrets', async () => {
  const workerMod = await import('../dist/server/index.js');
  const worker = workerMod.default;
  const rHome = await worker.fetch(new Request('https://unit.test/'), {}, {});
  assert.equal(rHome.status, 200);
  const homeHtml = await rHome.text();
  assert.ok(homeHtml.includes('免裝置試用'));
  assert.ok(homeHtml.includes('status-model.mjs') || /app\.mjs\?v=\d/.test(homeHtml));

  const rModel = await worker.fetch(new Request('https://unit.test/status-model.mjs'), {}, {});
  assert.equal(rModel.status, 200);

  const rWebhookNoSecret = await worker.fetch(new Request('https://unit.test/api/v1/line/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }), {}, {});
  assert.equal(rWebhookNoSecret.status, 503);
});

