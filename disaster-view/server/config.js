import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import yaml from 'js-yaml';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.join(__dirname, '..');

function num(name, fallback) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export const config = {
  port: num('PORT', 3000),
  roomName: 'daejeon-monitor',

  livekit: {
    apiKey: process.env.LIVEKIT_API_KEY || 'devkey',
    apiSecret: process.env.LIVEKIT_API_SECRET || '',
    wsUrl: process.env.LIVEKIT_WS_URL || 'ws://localhost:7880',
    wsUrlPublic: process.env.LIVEKIT_WS_URL_PUBLIC || process.env.LIVEKIT_WS_URL || 'ws://localhost:7880',
  },

  disasterApi: {
    key: process.env.DISASTER_API_KEY || '',
    url: process.env.DISASTER_API_URL || 'https://www.safetydata.go.kr/V2/api/DSSP-IF-00247',
    regionFilter: process.env.DISASTER_REGION_FILTER || '대전',
    pollIntervalMs: num('POLL_INTERVAL_MS', 30000),
  },

  match: {
    radiusM: num('MATCH_RADIUS_M', 1500),
    maxCameras: num('MATCH_MAX_CAMERAS', 9),
  },

  eventTtlMin: num('EVENT_TTL_MIN', 60),
  publishIdleTtlMin: num('PUBLISH_IDLE_TTL_MIN', 10),

  tileUrl: process.env.TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  vworldKey: process.env.VWORLD_KEY || '',
  kakaoKey: process.env.KAKAO_KEY || '',

  statePath: path.join(rootDir, 'data', 'state.json'),
};

export function loadCameras(filePath = path.join(rootDir, 'config', 'cameras.yaml')) {
  const doc = yaml.load(readFileSync(filePath, 'utf8'));
  const cameras = doc?.cameras;
  if (!Array.isArray(cameras) || cameras.length === 0) {
    throw new Error(`카메라 설정이 비어 있습니다: ${filePath}`);
  }
  const seen = new Set();
  for (const cam of cameras) {
    for (const field of ['id', 'name', 'lat', 'lon', 'rtsp']) {
      if (cam[field] === undefined || cam[field] === null || cam[field] === '') {
        throw new Error(`카메라 설정 오류(${cam.id || '?'}): '${field}' 값이 없습니다`);
      }
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(String(cam.id))) {
      throw new Error(`카메라 id는 영문/숫자/-/_만 허용: ${cam.id}`);
    }
    if (seen.has(cam.id)) throw new Error(`카메라 id 중복: ${cam.id}`);
    seen.add(cam.id);
    cam.lat = Number(cam.lat);
    cam.lon = Number(cam.lon);
    cam.type = cam.type || 'cctv';
    cam.transcode = Boolean(cam.transcode);
  }
  return cameras;
}
