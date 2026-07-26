import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { config } from './config.js';
import { createCameraIngress, deleteIngress } from './livekit.js';

const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 30000;

function ffmpegArgs(cam, rtmpUrl) {
  const input = [
    '-hide_banner', '-loglevel', 'warning',
    '-rtsp_transport', 'tcp',
    '-timeout', '5000000',
    '-i', cam.rtsp,
  ];
  const codec = cam.transcode
    ? ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-g', '30', '-b:v', '2M']
    : ['-c:v', 'copy'];
  return [...input, ...codec, '-an', '-f', 'flv', rtmpUrl];
}

/**
 * 온디맨드 송출 관리자.
 * acquire(camId, holder)가 처음 불리면 ingress 생성 + ffmpeg 기동,
 * 모든 holder가 release되면 유휴 TTL 후 정리.
 * 상태 변화 시 'change' 이벤트 발행.
 */
export class PublisherManager extends EventEmitter {
  constructor(cameras) {
    super();
    this.cameras = new Map(cameras.map((c) => [c.id, c]));
    this.entries = new Map(); // camId -> { holders, state, ingressId, rtmpUrl, proc, retries, idleTimer, stopping }
  }

  statusOf(camId) {
    return this.entries.get(camId)?.state || 'stopped';
  }

  statuses() {
    const out = {};
    for (const [id, e] of this.entries) out[id] = { state: e.state, holders: [...e.holders] };
    return out;
  }

  async acquire(camId, holder) {
    const cam = this.cameras.get(camId);
    if (!cam) throw new Error(`알 수 없는 카메라: ${camId}`);
    let entry = this.entries.get(camId);
    if (!entry) {
      entry = { holders: new Set(), state: 'stopped', ingressId: null, rtmpUrl: null, proc: null, retries: 0, idleTimer: null, stopping: false };
      this.entries.set(camId, entry);
    }
    entry.holders.add(holder);
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
    if (entry.state === 'stopped') {
      await this.#start(cam, entry);
    }
    return this.statusOf(camId);
  }

  release(camId, holder) {
    const entry = this.entries.get(camId);
    if (!entry) return;
    entry.holders.delete(holder);
    if (entry.holders.size === 0 && entry.state !== 'stopped' && !entry.idleTimer) {
      entry.idleTimer = setTimeout(
        () => this.#stop(camId).catch((err) => console.error(`[publisher] ${camId} 정리 실패:`, err.message)),
        config.publishIdleTtlMin * 60 * 1000
      );
    }
  }

  async #start(cam, entry) {
    entry.state = 'starting';
    entry.stopping = false;
    this.emit('change', cam.id, entry.state);
    try {
      const { ingressId, rtmpUrl } = await createCameraIngress(cam);
      entry.ingressId = ingressId;
      entry.rtmpUrl = rtmpUrl;
      this.#spawnFfmpeg(cam, entry);
    } catch (err) {
      console.error(`[publisher] ${cam.id} ingress 생성 실패:`, err.message);
      entry.state = 'error';
      this.emit('change', cam.id, entry.state);
      this.#scheduleRetry(cam, entry);
    }
  }

  #spawnFfmpeg(cam, entry) {
    const proc = spawn('ffmpeg', ffmpegArgs(cam, entry.rtmpUrl), { stdio: ['ignore', 'ignore', 'pipe'] });
    entry.proc = proc;
    entry.state = 'live';
    this.emit('change', cam.id, entry.state);

    let stderrTail = '';
    proc.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-2000);
    });
    proc.on('exit', (code) => {
      entry.proc = null;
      if (entry.stopping) return;
      console.error(`[publisher] ${cam.id} ffmpeg 종료(code=${code}): ${stderrTail.split('\n').slice(-3).join(' / ')}`);
      entry.state = 'retrying';
      this.emit('change', cam.id, entry.state);
      this.#scheduleRetry(cam, entry);
    });
  }

  #scheduleRetry(cam, entry) {
    if (entry.holders.size === 0) return;
    const delay = Math.min(RETRY_BASE_MS * 2 ** entry.retries, RETRY_MAX_MS);
    entry.retries++;
    setTimeout(() => {
      if (entry.holders.size === 0 || entry.stopping) return;
      if (entry.rtmpUrl && entry.ingressId) {
        this.#spawnFfmpeg(cam, entry);
      } else {
        this.#start(cam, entry);
      }
    }, delay);
  }

  async #stop(camId) {
    const entry = this.entries.get(camId);
    if (!entry) return;
    entry.stopping = true;
    entry.retries = 0;
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
    if (entry.proc) {
      entry.proc.kill('SIGTERM');
      entry.proc = null;
    }
    if (entry.ingressId) {
      await deleteIngress(entry.ingressId);
      entry.ingressId = null;
      entry.rtmpUrl = null;
    }
    entry.state = 'stopped';
    this.emit('change', camId, entry.state);
  }

  async stopAll() {
    await Promise.allSettled([...this.entries.keys()].map((id) => this.#stop(id)));
  }
}
