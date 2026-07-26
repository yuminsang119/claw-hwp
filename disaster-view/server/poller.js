import { config } from './config.js';
import { resolveLocation } from './geocode.js';

/**
 * 행안부 재난문자 API 폴러.
 * 신형(safetydata.go.kr DSSP-IF-00247)과 구형(DisasterMsg3) 응답을 모두 정규화한다.
 * API 키가 없으면 시작하지 않음 (수동 모드).
 */
export class DisasterPoller {
  constructor(events) {
    this.events = events;
    this.timer = null;
    this.lastRun = null;
    this.lastError = null;
  }

  get status() {
    if (!config.disasterApi.key) return 'manual-only';
    if (this.lastError) return 'error';
    return this.lastRun ? 'ok' : 'starting';
  }

  start() {
    if (!config.disasterApi.key) {
      console.log('[poller] DISASTER_API_KEY 없음 → 재난문자 자동 수집 비활성 (수동 모드)');
      return;
    }
    const run = () => this.poll().catch((err) => {
      this.lastError = err.message;
      console.error('[poller] 수집 실패:', err.message);
    });
    run();
    this.timer = setInterval(run, config.disasterApi.pollIntervalMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  async poll() {
    const url = new URL(config.disasterApi.url);
    url.searchParams.set('serviceKey', config.disasterApi.key);
    url.searchParams.set('returnType', 'json');
    url.searchParams.set('pageNo', '1');
    url.searchParams.set('numOfRows', '30');

    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`재난문자 API HTTP ${res.status}`);
    const body = await res.json();
    const alerts = normalizeAlerts(body);

    this.lastRun = new Date().toISOString();
    this.lastError = null;

    for (const alert of alerts) {
      if (!alert.regionText.includes(config.disasterApi.regionFilter)) continue;
      if (this.events.hasSeenAlert(alert.sn)) continue;
      this.events.markAlertSeen(alert.sn);
      await this.ingest(alert);
    }
  }

  /** 정규화된 재난문자 1건 → 이벤트 생성 (디버그 주입 라우트에서도 사용) */
  async ingest(alert) {
    const loc = await resolveLocation(alert.regionText, {
      vworldKey: config.vworldKey,
      kakaoKey: config.kakaoKey,
    });
    if (!loc) {
      console.warn(`[poller] 위치 해석 실패, 이벤트 생략: ${alert.regionText}`);
      return null;
    }
    console.log(`[poller] 신규 재난문자 → 이벤트 생성: ${alert.regionText} (${loc.matched})`);
    return this.events.open({
      title: alert.title || `재난문자 (${alert.regionText})`,
      text: alert.text,
      regionText: alert.regionText,
      source: 'auto',
      alertSn: alert.sn,
      lat: loc.lat,
      lon: loc.lon,
    });
  }
}

/** 두 세대 API의 응답을 {sn, text, regionText, title, createdAt}[]로 통일 */
export function normalizeAlerts(body) {
  // 신형 safetydata: { header, body: [ { SN, MSG_CN, RCPTN_RGN_NM, CRT_DT, EMRG_STEP_NM, DST_SE_NM } ] }
  if (Array.isArray(body?.body)) {
    return body.body.map((row) => ({
      sn: String(row.SN ?? row.sn ?? ''),
      text: row.MSG_CN ?? '',
      regionText: row.RCPTN_RGN_NM ?? '',
      title: [row.EMRG_STEP_NM, row.DST_SE_NM].filter(Boolean).join(' · ') || null,
      createdAt: row.CRT_DT ?? null,
    })).filter((a) => a.sn);
  }
  // 구형 DisasterMsg3: { DisasterMsg: [ {head}, { row: [ { md101_sn, msg, create_area, create_date } ] } ] }
  const rows = body?.DisasterMsg?.find((part) => Array.isArray(part?.row))?.row || [];
  return rows.map((row) => ({
    sn: String(row.md101_sn ?? ''),
    text: row.msg ?? '',
    regionText: row.create_area ?? '',
    title: null,
    createdAt: row.create_date ?? null,
  })).filter((a) => a.sn);
}
