import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { viewerToken, livekitReachable } from './livekit.js';
import { resolveLocation } from './geocode.js';

export function buildRouter({ cameras, publisher, events, poller }) {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const livekit = await livekitReachable();
    res.status(livekit ? 200 : 503).json({
      ok: livekit,
      livekit: livekit ? 'ok' : 'unreachable',
      poller: { status: poller.status, lastRun: poller.lastRun, lastError: poller.lastError },
      publishers: publisher.statuses(),
      activeEvents: events.list().filter((e) => e.status === 'active').length,
    });
  });

  router.get('/config', (_req, res) => {
    res.json({
      tileUrl: config.tileUrl,
      matchRadiusM: config.match.radiusM,
      center: { lat: 36.3504, lon: 127.3845 },
    });
  });

  router.get('/token', async (req, res) => {
    const identity = `viewer-${(req.query.name || randomUUID().slice(0, 8))}`;
    res.json({ token: await viewerToken(identity), wsUrl: config.livekit.wsUrlPublic, room: config.roomName });
  });

  router.get('/cameras', (_req, res) => {
    res.json(cameras.map((cam) => ({
      id: cam.id, name: cam.name, lat: cam.lat, lon: cam.lon, type: cam.type,
      state: publisher.statusOf(cam.id),
    })));
  });

  router.get('/events', (_req, res) => res.json(events.list()));

  router.post('/events', async (req, res) => {
    try {
      let { lat, lon, address, title } = req.body || {};
      let regionText = address || '';
      if ((lat === undefined || lon === undefined) && address) {
        const loc = await resolveLocation(address, { vworldKey: config.vworldKey, kakaoKey: config.kakaoKey });
        if (!loc) return res.status(400).json({ error: `주소를 해석할 수 없습니다: ${address}` });
        lat = loc.lat; lon = loc.lon; regionText = `${address} (${loc.matched})`;
      }
      lat = Number(lat); lon = Number(lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return res.status(400).json({ error: 'lat/lon 또는 address가 필요합니다' });
      }
      const event = await events.open({ title: title || '수동 지정 상황', regionText, source: 'manual', lat, lon });
      res.status(201).json(event);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/events/:id/close', (req, res) => {
    const event = events.close(req.params.id);
    if (!event) return res.status(404).json({ error: '이벤트 없음' });
    res.json(event);
  });

  // 뷰어가 특정 카메라를 임의로 켜고 끄기 (재난 매칭과 무관한 상시 확인용)
  router.post('/cameras/:id/watch', async (req, res) => {
    try {
      const holder = `viewer:${req.body?.session || 'default'}`;
      const state = await publisher.acquire(req.params.id, holder);
      res.json({ id: req.params.id, state });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/cameras/:id/watch', (req, res) => {
    publisher.release(req.params.id, `viewer:${req.query.session || 'default'}`);
    res.json({ id: req.params.id, state: publisher.statusOf(req.params.id) });
  });

  router.get('/geocode', async (req, res) => {
    const q = String(req.query.q || '');
    const loc = await resolveLocation(q, { vworldKey: config.vworldKey, kakaoKey: config.kakaoKey });
    if (!loc) return res.status(404).json({ error: `해석 실패: ${q}` });
    res.json(loc);
  });

  // SSE: 이벤트/송출 상태 변경 실시간 알림
  router.get('/stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const push = () => {
      res.write(`data: ${JSON.stringify({ events: events.list(), publishers: publisher.statuses() })}\n\n`);
    };
    push();
    const onPub = () => push();
    events.on('change', push);
    publisher.on('change', onPub);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(heartbeat);
      events.off('change', push);
      publisher.off('change', onPub);
    });
  });

  // 개발/훈련용: 재난문자 페이로드를 모의 주입 (실제 API 키 없이 자동 흐름 검증)
  router.post('/debug/inject-alert', async (req, res) => {
    const { sn, text, regionText } = req.body || {};
    if (!regionText) return res.status(400).json({ error: 'regionText가 필요합니다' });
    const alert = {
      sn: String(sn || `debug-${Date.now()}`),
      text: text || '모의 재난문자',
      regionText,
      title: '모의 훈련',
      createdAt: new Date().toISOString(),
    };
    if (events.hasSeenAlert(alert.sn)) return res.status(409).json({ error: '이미 처리된 SN' });
    events.markAlertSeen(alert.sn);
    const event = await poller.ingest(alert);
    if (!event) return res.status(400).json({ error: `위치 해석 실패: ${regionText}` });
    res.status(201).json(event);
  });

  return router;
}
