import { AccessToken, IngressClient, IngressInput, RoomServiceClient } from 'livekit-server-sdk';
import { config } from './config.js';

function httpUrl() {
  return config.livekit.wsUrl.replace(/^ws/, 'http');
}

const ingressClient = new IngressClient(httpUrl(), config.livekit.apiKey, config.livekit.apiSecret);
const roomClient = new RoomServiceClient(httpUrl(), config.livekit.apiKey, config.livekit.apiSecret);

export async function viewerToken(identity) {
  const token = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity,
    ttl: '12h',
  });
  token.addGrant({
    roomJoin: true,
    room: config.roomName,
    canSubscribe: true,
    canPublish: false,
    canPublishData: false,
  });
  return token.toJwt();
}

/** 카메라용 RTMP ingress 생성 → { ingressId, rtmpUrl } */
export async function createCameraIngress(cam) {
  const info = await ingressClient.createIngress(IngressInput.RTMP_INPUT, {
    name: `cam-${cam.id}`,
    roomName: config.roomName,
    participantIdentity: `cam-${cam.id}`,
    participantName: cam.name,
  });
  return { ingressId: info.ingressId, rtmpUrl: `${info.url}/${info.streamKey}` };
}

export async function deleteIngress(ingressId) {
  try {
    await ingressClient.deleteIngress(ingressId);
  } catch (err) {
    // 이미 없는 ingress는 무시
    if (!/not found/i.test(String(err?.message))) throw err;
  }
}

/** 부팅 시: 이전 실행이 남긴 cam-* ingress 정리 (ffmpeg 프로세스는 이미 죽었으므로 전부 고아) */
export async function cleanupOrphanIngresses() {
  const list = await ingressClient.listIngress({});
  let removed = 0;
  for (const info of list) {
    if (info.name?.startsWith('cam-') && info.roomName === config.roomName) {
      await deleteIngress(info.ingressId);
      removed++;
    }
  }
  return removed;
}

/** 헬스체크용: LiveKit 서버 도달 여부 */
export async function livekitReachable() {
  try {
    await roomClient.listRooms();
    return true;
  } catch {
    return false;
  }
}
