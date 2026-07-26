import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { matchCameras } from './matcher.js';

/**
 * 재난 이벤트 저장소.
 * open() → 카메라 매칭 + publisher.acquire, close() → release.
 * 인메모리 + data/state.json 영속 (재기동 시 활성 이벤트·처리된 재난문자 SN 복원).
 */
export class EventStore extends EventEmitter {
  constructor(cameras, publisher) {
    super();
    this.cameras = cameras;
    this.publisher = publisher;
    this.events = new Map(); // id -> event
    this.seenAlerts = new Set(); // 재난문자 일련번호 dedupe
    this.nextId = 1;
    this.#load();
    this.sweepTimer = setInterval(() => this.#sweep(), 60 * 1000);
    this.sweepTimer.unref();
  }

  list() {
    return [...this.events.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id) {
    return this.events.get(id) || null;
  }

  hasSeenAlert(sn) {
    return this.seenAlerts.has(String(sn));
  }

  markAlertSeen(sn) {
    this.seenAlerts.add(String(sn));
    // 무한 증가 방지: 오래된 것부터 정리
    if (this.seenAlerts.size > 5000) {
      const it = this.seenAlerts.values();
      for (let i = 0; i < 1000; i++) this.seenAlerts.delete(it.next().value);
    }
    this.#save();
  }

  /** @param {{title, lat, lon, source, text?, regionText?, alertSn?}} input */
  async open(input) {
    const id = `ev-${this.nextId++}`;
    const matched = matchCameras(input.lat, input.lon, this.cameras, {
      radiusM: config.match.radiusM,
      max: config.match.maxCameras,
    });
    const event = {
      id,
      status: 'active',
      title: input.title || '재난 상황',
      text: input.text || '',
      regionText: input.regionText || '',
      source: input.source || 'manual', // manual | auto
      alertSn: input.alertSn || null,
      lat: input.lat,
      lon: input.lon,
      cameras: matched,
      createdAt: new Date().toISOString(),
      closedAt: null,
    };
    this.events.set(id, event);
    const results = await Promise.allSettled(
      matched.map((cam) => this.publisher.acquire(cam.id, `event:${id}`))
    );
    for (const [i, r] of results.entries()) {
      if (r.status === 'rejected') {
        console.error(`[events] ${id} 카메라 ${matched[i].id} 송출 시작 실패:`, r.reason?.message);
      }
    }
    this.#save();
    this.emit('change');
    return event;
  }

  close(id) {
    const event = this.events.get(id);
    if (!event || event.status === 'closed') return event || null;
    event.status = 'closed';
    event.closedAt = new Date().toISOString();
    for (const cam of event.cameras) this.publisher.release(cam.id, `event:${id}`);
    this.#save();
    this.emit('change');
    return event;
  }

  #sweep() {
    const cutoff = Date.now() - config.eventTtlMin * 60 * 1000;
    for (const event of this.events.values()) {
      if (event.status === 'active' && Date.parse(event.createdAt) < cutoff) {
        console.log(`[events] ${event.id} TTL 경과 → 자동 종료`);
        this.close(event.id);
      }
    }
    // 종료된 지 24시간 지난 이벤트는 목록에서 제거
    const purge = Date.now() - 24 * 60 * 60 * 1000;
    for (const [id, event] of this.events) {
      if (event.status === 'closed' && Date.parse(event.closedAt) < purge) this.events.delete(id);
    }
  }

  /** 재기동 시 활성 이벤트의 카메라 송출 재개 */
  async resume() {
    for (const event of this.events.values()) {
      if (event.status !== 'active') continue;
      await Promise.allSettled(
        event.cameras.map((cam) => this.publisher.acquire(cam.id, `event:${event.id}`))
      );
    }
  }

  #load() {
    try {
      const raw = JSON.parse(readFileSync(config.statePath, 'utf8'));
      for (const event of raw.events || []) this.events.set(event.id, event);
      for (const sn of raw.seenAlerts || []) this.seenAlerts.add(sn);
      this.nextId = raw.nextId || this.events.size + 1;
    } catch {
      // 첫 실행 — 상태 파일 없음
    }
  }

  #save() {
    try {
      mkdirSync(path.dirname(config.statePath), { recursive: true });
      writeFileSync(
        config.statePath,
        JSON.stringify({
          nextId: this.nextId,
          events: [...this.events.values()],
          seenAlerts: [...this.seenAlerts],
        })
      );
    } catch (err) {
      console.error('[events] 상태 저장 실패:', err.message);
    }
  }
}
