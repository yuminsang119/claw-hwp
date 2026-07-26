import { Room, RoomEvent, Track } from 'livekit-client';

/**
 * LiveKit 룸 1회 접속(autoSubscribe: false) 후,
 * setDesired(camIds)로 지정된 카메라의 비디오 트랙만 선택 구독해 타일에 붙인다.
 * 카메라 참가자(cam-<id>)는 ingress 기동 후 뒤늦게 들어오므로
 * ParticipantConnected / TrackPublished 이벤트에서도 desired 목록을 재적용한다.
 */
export class VideoGrid {
  constructor(gridEl) {
    this.gridEl = gridEl;
    this.room = null;
    this.desired = new Map(); // camId -> { name, distanceM }
    this.tiles = new Map(); // camId -> { tile, video, placeholder }
  }

  async connect(wsUrl, token) {
    this.room = new Room({ adaptiveStream: true });
    this.room
      .on(RoomEvent.ParticipantConnected, () => this.#apply())
      .on(RoomEvent.TrackPublished, () => this.#apply())
      .on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
        if (track.kind !== Track.Kind.Video) return;
        const camId = participant.identity.replace(/^cam-/, '');
        const tile = this.tiles.get(camId);
        if (!tile) return;
        tile.placeholder.style.display = 'none';
        track.attach(tile.video);
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => track.detach())
      .on(RoomEvent.ParticipantDisconnected, (participant) => {
        const camId = participant.identity.replace(/^cam-/, '');
        const tile = this.tiles.get(camId);
        if (tile) tile.placeholder.style.display = 'flex';
      });
    await this.room.connect(wsUrl, token, { autoSubscribe: false });
  }

  /** @param {Array<{id, name, distanceM?}>} cams */
  setDesired(cams) {
    this.desired = new Map(cams.map((c) => [c.id, c]));
    // 타일 재구성
    this.gridEl.innerHTML = '';
    this.tiles.clear();
    if (cams.length === 0) {
      this.gridEl.innerHTML = '<p class="empty">재난을 선택하면 주변 영상이 표시됩니다</p>';
    }
    for (const cam of cams) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      const video = document.createElement('video');
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      const placeholder = document.createElement('div');
      placeholder.className = 'placeholder';
      placeholder.textContent = '연결 중…';
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = cam.distanceM != null ? `${cam.name} · ${cam.distanceM}m` : cam.name;
      tile.append(video, placeholder, label);
      this.gridEl.append(tile);
      this.tiles.set(cam.id, { tile, video, placeholder });
    }
    this.#apply();
  }

  #apply() {
    if (!this.room) return;
    for (const participant of this.room.remoteParticipants.values()) {
      const camId = participant.identity.replace(/^cam-/, '');
      const wanted = this.desired.has(camId);
      for (const pub of participant.trackPublications.values()) {
        if (pub.kind !== Track.Kind.Video) continue;
        if (pub.isSubscribed !== wanted) pub.setSubscribed(wanted);
        if (wanted && pub.track) {
          const tile = this.tiles.get(camId);
          if (tile) {
            tile.placeholder.style.display = 'none';
            pub.track.attach(tile.video);
          }
        }
      }
    }
  }
}
