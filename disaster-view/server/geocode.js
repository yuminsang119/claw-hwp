import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const table = JSON.parse(
  readFileSync(path.join(__dirname, '..', 'data', 'daejeon-regions.json'), 'utf8')
);

// 이름·별칭을 펼쳐서 [별칭, 지역] 목록으로.
// 매칭 우선순위: 동 단위 > 구 단위 > 시 단위 (같은 급이면 긴 별칭 우선)
const rankOf = (name) => (name.endsWith('동') ? 3 : name.endsWith('구') ? 2 : 1);
const entries = [];
for (const region of table.regions) {
  entries.push([region.name, region]);
  for (const alias of region.aliases || []) entries.push([alias, region]);
}

/** 내장 테이블에서 지역명 부분 문자열 매칭 (외부 키 불필요) */
export function resolveFromTable(text) {
  if (!text) return null;
  let best = null;
  let bestScore = -1;
  for (const [key, region] of entries) {
    if (!text.includes(key)) continue;
    const score = rankOf(region.name) * 1000 + key.length;
    if (score > bestScore) {
      bestScore = score;
      best = region;
    }
  }
  if (!best) return null;
  return { lat: best.lat, lon: best.lon, matched: best.name, source: 'table' };
}

async function geocodeVworld(text, key) {
  const url = new URL('https://api.vworld.kr/req/address');
  url.search = new URLSearchParams({
    service: 'address', request: 'getcoord', version: '2.0',
    crs: 'epsg:4326', type: 'road', address: text, key,
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) return null;
  const body = await res.json();
  const point = body?.response?.result?.point;
  if (!point) return null;
  return { lat: Number(point.y), lon: Number(point.x), matched: text, source: 'vworld' };
}

async function geocodeKakao(text, key) {
  const url = new URL('https://dapi.kakao.com/v2/local/search/address.json');
  url.searchParams.set('query', text);
  const res = await fetch(url, {
    headers: { Authorization: `KakaoAK ${key}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const body = await res.json();
  const doc = body?.documents?.[0];
  if (!doc) return null;
  return { lat: Number(doc.y), lon: Number(doc.x), matched: text, source: 'kakao' };
}

/**
 * 지역명/주소 → 좌표.
 * 외부 지오코더 키가 있으면 우선 시도, 실패하면 내장 대전 테이블로 폴백.
 * 아무것도 못 찾으면 null (기본 좌표 강제는 호출부 판단).
 */
export async function resolveLocation(text, { vworldKey, kakaoKey } = {}) {
  if (!text) return null;
  if (vworldKey) {
    try {
      const hit = await geocodeVworld(text, vworldKey);
      if (hit) return hit;
    } catch { /* 폴백 진행 */ }
  }
  if (kakaoKey) {
    try {
      const hit = await geocodeKakao(text, kakaoKey);
      if (hit) return hit;
    } catch { /* 폴백 진행 */ }
  }
  return resolveFromTable(text);
}

export const defaultCenter = { lat: table.default.lat, lon: table.default.lon };
