import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversineM, matchCameras } from '../server/matcher.js';
import { resolveFromTable } from '../server/geocode.js';
import { normalizeAlerts } from '../server/poller.js';

test('haversine: 대전시청 → 대전역 약 4.5km', () => {
  const d = haversineM(36.3504, 127.3845, 36.332, 127.434);
  assert.ok(d > 4000 && d < 5500, `distance=${d}`);
});

test('matchCameras: 반경 내 카메라만, 거리순, max 제한', () => {
  const cams = [
    { id: 'a', name: 'A', type: 'cctv', lat: 36.3504, lon: 127.3845 }, // 0m
    { id: 'b', name: 'B', type: 'cctv', lat: 36.3550, lon: 127.3845 }, // ~510m
    { id: 'c', name: 'C', type: 'cctv', lat: 36.4000, lon: 127.3845 }, // ~5.5km — 제외
  ];
  const matched = matchCameras(36.3504, 127.3845, cams, { radiusM: 1500, max: 9 });
  assert.deepEqual(matched.map((c) => c.id), ['a', 'b']);
  assert.ok(matched[1].distanceM > 400 && matched[1].distanceM < 600);
  const limited = matchCameras(36.3504, 127.3845, cams, { radiusM: 10000, max: 1 });
  assert.equal(limited.length, 1);
  assert.equal(limited[0].id, 'a');
});

test('resolveFromTable: 구/동/별칭 매칭', () => {
  assert.equal(resolveFromTable('대전광역시 서구 둔산동 일원').matched, '둔산동');
  assert.equal(resolveFromTable('대전 유성구').matched, '유성구');
  assert.equal(resolveFromTable('대전역 인근 화재').matched, '정동');
  assert.equal(resolveFromTable('서울특별시 강남구'), null);
  // 긴 이름 우선: '둔산동'이 '동구'보다 먼저 매칭되어야 함
  assert.equal(resolveFromTable('둔산동구역').matched, '둔산동');
});

test('normalizeAlerts: 신형 safetydata 형식', () => {
  const alerts = normalizeAlerts({
    body: [
      { SN: 12345, MSG_CN: '호우주의보', RCPTN_RGN_NM: '대전광역시 서구', CRT_DT: '2026-07-26', EMRG_STEP_NM: '주의보', DST_SE_NM: '호우' },
    ],
  });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].sn, '12345');
  assert.equal(alerts[0].regionText, '대전광역시 서구');
  assert.equal(alerts[0].title, '주의보 · 호우');
});

test('normalizeAlerts: 구형 DisasterMsg3 형식', () => {
  const alerts = normalizeAlerts({
    DisasterMsg: [
      { head: [{ totalCount: 1 }] },
      { row: [{ md101_sn: '999', msg: '지진 발생', create_area: '대전광역시', create_date: '2026/07/26' }] },
    ],
  });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].sn, '999');
  assert.equal(alerts[0].regionText, '대전광역시');
});
