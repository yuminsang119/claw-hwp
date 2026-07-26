import { api, subscribeStream } from './api.js';
import { createMap } from './map.js';
import { VideoGrid } from './grid.js';

const $ = (sel) => document.querySelector(sel);

let cfg;
let mapCtl;
let grid;
let state = { events: [], cameras: [], publishers: {}, selectedEvent: null };

function setStatus(text, cls) {
  const el = $('#conn-status');
  el.textContent = text;
  el.className = `badge ${cls || ''}`;
}

function renderEvents() {
  const ul = $('#event-list');
  ul.innerHTML = '';
  if (state.events.length === 0) {
    ul.innerHTML = '<li class="empty">활성 재난 없음 — 지도를 클릭하거나 주소를 입력해 수동 지정</li>';
    return;
  }
  for (const ev of state.events) {
    const li = document.createElement('li');
    li.className = [
      ev.id === state.selectedEvent ? 'selected' : '',
      ev.status === 'closed' ? 'closed' : '',
    ].join(' ');
    const time = new Date(ev.createdAt).toLocaleTimeString('ko-KR');
    li.innerHTML = `<b>${ev.source === 'auto' ? '📨' : '📍'} ${escapeHtml(ev.title)}</b>
      <span class="meta">${escapeHtml(ev.regionText || '')} · ${time} · 카메라 ${ev.cameras.length}대${ev.status === 'closed' ? ' · 종료됨' : ''}</span>`;
    li.addEventListener('click', () => selectEvent(ev.id));
    if (ev.status === 'active') {
      const btn = document.createElement('button');
      btn.className = 'secondary';
      btn.style.cssText = 'float:right;font-size:11px;padding:2px 8px';
      btn.textContent = '종료';
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.closeEvent(ev.id).catch((err) => alert(err.message));
      });
      li.prepend(btn);
    }
    ul.append(li);
  }
}

function renderCameras() {
  const ul = $('#camera-list');
  ul.innerHTML = '';
  for (const cam of state.cameras) {
    const camState = state.publishers[cam.id]?.state || cam.state || 'stopped';
    const li = document.createElement('li');
    li.innerHTML = `${escapeHtml(cam.name)} <span class="cam-state ${camState}">${stateLabel(camState)}</span>`;
    li.title = '클릭하면 이 카메라만 단독 시청';
    li.addEventListener('click', async () => {
      state.selectedEvent = null;
      $('#grid-title').textContent = `영상 — ${cam.name}`;
      grid.setDesired([{ id: cam.id, name: cam.name }]);
      mapCtl.focus(cam.lat, cam.lon);
      await api.watchCamera(cam.id).catch((err) => alert(err.message));
      renderEvents();
    });
    ul.append(li);
  }
  mapCtl.setCameras(
    state.cameras.map((c) => ({ ...c, state: state.publishers[c.id]?.state || c.state }))
  );
}

function stateLabel(s) {
  return { live: '송출중', starting: '시작중', retrying: '재시도', error: '오류', stopped: '대기' }[s] || s;
}

function selectEvent(id) {
  const ev = state.events.find((e) => e.id === id);
  if (!ev) return;
  state.selectedEvent = id;
  $('#grid-title').textContent = `영상 — ${ev.title} (${ev.cameras.length}대)`;
  grid.setDesired(ev.cameras);
  mapCtl.focus(ev.lat, ev.lon);
  renderEvents();
}

function applyStream(data) {
  const hadSelected = state.selectedEvent;
  state.events = data.events;
  state.publishers = data.publishers;
  renderEvents();
  renderCameras();
  // 새 활성 이벤트가 생겼는데 아무것도 선택 안 된 상태면 자동 선택 (상황실 자동 전환)
  if (!hadSelected) {
    const firstActive = state.events.find((e) => e.status === 'active');
    if (firstActive) selectEvent(firstActive.id);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function main() {
  cfg = await api.config();
  grid = new VideoGrid($('#video-grid'));
  mapCtl = createMap($('#map'), cfg, {
    onManualEvent: async (lat, lon) => {
      const title = prompt('상황명을 입력하세요', '수동 지정 상황');
      if (title === null) return;
      await api.createEvent({ lat, lon, title }).catch((err) => alert(err.message));
    },
  });

  $('#address-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const address = $('#address-input').value.trim();
    if (!address) return;
    try {
      const ev = await api.createEvent({ address, title: `수동 지정 (${address})` });
      $('#address-input').value = '';
      selectEvent(ev.id);
    } catch (err) {
      alert(err.message);
    }
  });

  state.cameras = await api.cameras();
  renderCameras();

  subscribeStream((data) => applyStream(data));

  try {
    const { token, wsUrl } = await api.token();
    await grid.connect(wsUrl, token);
    setStatus('LiveKit 연결됨', 'ok');
  } catch (err) {
    setStatus(`LiveKit 연결 실패: ${err.message}`, 'err');
  }

  state.events = await api.events();
  renderEvents();
  const firstActive = state.events.find((e) => e.status === 'active');
  if (firstActive) selectEvent(firstActive.id);
}

main().catch((err) => {
  setStatus(`초기화 실패: ${err.message}`, 'err');
  console.error(err);
});
