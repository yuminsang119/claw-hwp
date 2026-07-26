import express from 'express';
import path from 'node:path';
import { config, loadCameras, rootDir } from './config.js';
import { PublisherManager } from './publisher.js';
import { EventStore } from './events.js';
import { DisasterPoller } from './poller.js';
import { buildRouter } from './routes.js';
import { cleanupOrphanIngresses } from './livekit.js';

async function main() {
  const cameras = loadCameras();
  console.log(`[server] 카메라 ${cameras.length}대 로드`);

  try {
    const removed = await cleanupOrphanIngresses();
    if (removed) console.log(`[server] 고아 ingress ${removed}개 정리`);
  } catch (err) {
    console.warn('[server] ingress 정리 건너뜀 (LiveKit 미연결?):', err.message);
  }

  const publisher = new PublisherManager(cameras);
  const events = new EventStore(cameras, publisher);
  const poller = new DisasterPoller(events);

  await events.resume();
  poller.start();

  const app = express();
  app.use(express.json());
  app.use('/api', buildRouter({ cameras, publisher, events, poller }));
  app.use(express.static(path.join(rootDir, 'web', 'public')));
  app.get('/', (_req, res) => res.sendFile(path.join(rootDir, 'web', 'public', 'index.html')));

  const server = app.listen(config.port, () => {
    console.log(`[server] http://0.0.0.0:${config.port} — 재난 영상 매칭 대시보드`);
    console.log(`[server] LiveKit: ${config.livekit.wsUrl} (브라우저: ${config.livekit.wsUrlPublic})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] ${signal} → 종료 중 (ffmpeg/ingress 정리)`);
    poller.stop();
    server.close();
    await publisher.stopAll();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] 기동 실패:', err);
  process.exit(1);
});
