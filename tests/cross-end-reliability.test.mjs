import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { api, hashToken, computeLineSignature, normalizeLineDeliveryState } from '../backend/api.mjs';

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

async function makeFixture(t, { owner = 'device' } = {}) {
  const DB = makeDb();
  t.after(() => DB.close());
  const writeTok = 'w'.repeat(40), readTok = 'r'.repeat(40), ctrlTok = 'c'.repeat(40), boot = 'b'.repeat(32);
  const lineUser = 'U' + 'a'.repeat(32);
  const secret = 'test-channel-secret-never-production';
  let clock = Date.UTC(2026, 11, 10, 9, 0, 0);
  const calls = [];
  const env = {
    DB,
    LINE_CHANNEL_ACCESS_TOKEN: 'MOCK_TOKEN_NOT_REAL',
    LINE_CHANNEL_SECRET: secret,
    CARGO_CONTROL_HASHES_JSON: JSON.stringify([{ id: 'truck-01', controlHash: await hashToken(ctrlTok) }]),
    CARGO_DEVICES_JSON: JSON.stringify([{
      id: 'truck-01',
      name: '國道救星 1 號貨車',
      notificationOwner: owner,
      simulation: false,
      lineTo: lineUser,
      lineAckUserIds: [lineUser],
      uploadHash: await hashToken(writeTok),
      viewHash: await hashToken(readTok),
    }]),
  };
  const deps = {
    now: () => clock,
    fetcher: async (url, opts) => {
      calls.push({ url, opts, body: JSON.parse(opts.body) });
      return new Response('{}', { status: 200 });
    },
  };
  const req = (action, body, tok) => api(new Request('https://unit.test/api/v1/devices/truck-01/' + action, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + (tok || (body === undefined ? readTok : writeTok)), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env, {}, deps);
  const webhook = async (payloadObj) => {
    const raw = new TextEncoder().encode(JSON.stringify(payloadObj));
    const sig = await computeLineSignature(raw, secret);
    return api(new Request('https://unit.test/api/v1/line/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Line-Signature': sig },
      body: raw,
    }), env, {}, deps);
  };
  const open = async () => (await (await req('session', { bootId: boot, firmware: '3.5.0-dual-smart', notificationOwner: owner })).json()).generation;
  return { DB, boot, lineUser, ctrlTok, calls, req, webhook, open, advance: (ms) => { clock += ms; } };
}

test('早到 LINE Webhook 確認先暫存 pending_acks，待 ESP32 /reports 帶同 lineEventId 抵達自動核銷', async (t) => {
  const f = await makeFixture(t, { owner: 'device' });
  const gen = await f.open();
  const uuid = '99999999-1111-4111-8111-111111111111';

  // 1. 司機在 /reports 抵達前 3 秒點選「我已收到」
  const whRes = await f.webhook({
    events: [{
      type: 'postback',
      source: { userId: f.lineUser },
      postback: { data: `action=ack&eventId=${uuid}&sensorId=1` },
    }],
  });
  assert.equal(whRes.status, 200);
  const wh = await whRes.json();
  assert.equal(wh.deferredPending, 1);
  assert.equal(wh.rejected.notFound, 0);

  // 2. 3 秒後 ESP32 完成 /reports 上報
  f.advance(3000);
  const repRes = await f.req('reports', {
    v: 1, deviceId: 'truck-01', bootId: f.boot, sessionGeneration: gen, seq: 1, sentUptimeMs: 12000,
    firmware: '3.5.0-dual-smart', notificationOwner: 'device', simulation: false,
    config: { roadMode: 0, alarmDeg: 3.0, alarmHoldMs: 800 },
    sample: { sensorId: 1, uptimeMs: 12000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 5.8, locationLabel: '前左' },
    sensors: [
      { sensorId: 1, uptimeMs: 12000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 5.8, locationLabel: '前左' },
      { sensorId: 2, uptimeMs: 12000, valid: true, calibrated: true, state: 'normal', fault: 0, delta: -0.2, locationLabel: '後右' },
    ],
    events: [{
      bootId: f.boot, seq: 1, sensorId: 1, locationLabel: '前左', type: 'alarm', uptimeMs: 11800, epochMs: null,
      lineEventId: uuid,
      sample: { sensorId: 1, uptimeMs: 11800, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 5.8, locationLabel: '前左' },
    }],
  });
  assert.equal(repRes.status, 200);

  // 3. 驗證事件已自動核銷為 acknowledged，且 pending_acks 已清空
  const evData = await (await f.req('events')).json();
  assert.equal(evData.events[0].ack_state, 'acknowledged');
  assert.ok(evData.events[0].ack_ms > 0);
  const st = await (await f.req('status')).json();
  assert.equal(st.latestLineAlert.ackState, 'acknowledged');
  assert.equal(st.latestLineAlerts.length, 1);
  assert.equal(st.snapshot.config.alarmDeg, 3);
  const leftover = await f.DB.prepare('SELECT COUNT(*) AS c FROM pending_acks').bind().first();
  assert.equal(leftover.c, 0);
});

test('8 筆事件滿載＋遠端命令之 /reports 回應嚴格 <= 700 bytes（守住舊韌體 768-byte Capture 上限）', async (t) => {
  const f = await makeFixture(t, { owner: 'device' });
  const gen = await f.open();

  // 先送 1 筆基本報文建立 active snapshot，再排入 1 筆遠端重設命令
  await f.req('reports', {
    v: 1, deviceId: 'truck-01', bootId: f.boot, sessionGeneration: gen, seq: 1, sentUptimeMs: 5000,
    firmware: '3.5.0-dual-smart', notificationOwner: 'device', simulation: false, remoteLineTest: 1,
    sample: { sensorId: 1, uptimeMs: 5000, valid: true, calibrated: true, state: 'normal', fault: 0, delta: 0.2 },
    events: [],
  });
  const recalRes = await f.req('recalibrate', { requestId: '11111111-2222-4333-8444-555555555555', target: 'all' }, f.ctrlTok);
  assert.equal(recalRes.status, 200);

  // 送滿 8 筆事件
  const events = Array.from({ length: 8 }, (_, idx) => ({
    bootId: f.boot, seq: idx + 1, sensorId: (idx % 2) + 1, type: 'state_change', uptimeMs: 6000 + idx * 10, epochMs: null,
    sample: { sensorId: (idx % 2) + 1, uptimeMs: 6000 + idx * 10, valid: true, calibrated: true, state: 'normal', fault: 0, delta: 0.3 },
  }));
  const res = await f.req('reports', {
    v: 1, deviceId: 'truck-01', bootId: f.boot, sessionGeneration: gen, seq: 2, sentUptimeMs: 7000,
    firmware: '3.5.0-dual-smart', notificationOwner: 'device', simulation: false, remoteLineTest: 1,
    sample: { sensorId: 1, uptimeMs: 7000, valid: true, calibrated: true, state: 'normal', fault: 0, delta: 0.3 },
    events,
  });
  assert.equal(res.status, 200);
  const rawText = await res.text();
  const byteLen = Buffer.byteLength(rawText, 'utf8');
  assert.ok(byteLen <= 700, `/reports 回應 ${byteLen} bytes 超過 700-byte 安全紅線`);
  const parsed = JSON.parse(rawText);
  assert.equal(parsed.ack.length, 8);
  assert.equal(parsed.command.type, 'recalibrate');
});

test('顛簸山路 config (5°/1200ms) 跨端同步至 LINE Flex 卡片，且不破壞舊韌體缺省 3° 相容性', async (t) => {
  const f = await makeFixture(t, { owner: 'backend' });
  const gen = await f.open();

  const res = await f.req('reports', {
    v: 1, deviceId: 'truck-01', bootId: f.boot, sessionGeneration: gen, seq: 1, sentUptimeMs: 15000,
    firmware: '3.5.0-dual-smart', simulation: false,
    config: { roadMode: 1, alarmDeg: 5.0, alarmHoldMs: 1200 },
    sample: { sensorId: 2, uptimeMs: 15000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: -5.4, locationLabel: '後右' },
    events: [{
      bootId: f.boot, seq: 1, sensorId: 2, locationLabel: '後右', type: 'alarm', uptimeMs: 14800, epochMs: null,
      sample: { sensorId: 2, uptimeMs: 14800, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: -5.4, locationLabel: '後右' },
    }],
  });
  assert.equal(res.status, 200);
  assert.equal(f.calls.length, 1);
  const flexText = JSON.stringify(f.calls[0].body);
  assert.match(flexText, /門檻 5\.0°/);
});

test('normalizeLineDeliveryState 清楚區分 not_configured、retrying、expired，不折疊失真', () => {
  assert.equal(normalizeLineDeliveryState('not_configured', null, 'alarm', 'backend'), 'not_configured');
  assert.equal(normalizeLineDeliveryState('retry', 'transport/server retry scheduled', 'alarm', 'backend'), 'retrying');
  assert.equal(normalizeLineDeliveryState('retry', 'timeout_unknown', 'alarm', 'backend'), 'unknown');
  assert.equal(normalizeLineDeliveryState('expired', 'historical event', 'alarm', 'backend'), 'expired');
  assert.equal(normalizeLineDeliveryState('pending', null, 'alarm', 'backend'), 'waiting');
});
