# 🚒 대전 재난 영상 매칭 대시보드 (disaster-view)

재난 발생 시 **재난 위치 주변의 CCTV·소방드론 영상을 자동으로 골라 실시간으로 보여주는** 상황실용 대시보드입니다.

- **영상 전송**: [LiveKit](https://livekit.io) 셀프호스팅 (WebRTC) — 외부 클라우드 불필요, 내부망 운영 가능
- **CCTV 연결**: 보유한 RTSP 주소를 설정 파일에 등록 → `ffmpeg → LiveKit Ingress` 자동 릴레이
- **재난 매칭**: ① 행안부 재난문자 API 자동 수집(대전 필터) ② 지도 클릭/주소 입력 수동 지정
- **온디맨드 송출**: 재난에 매칭됐거나 요청된 카메라만 송출 → 카메라가 많아도 서버 부하 최소화

```
재난문자 API ─┐                        ┌─ ffmpeg ── CCTV(RTSP)
   지도 클릭 ─┼→ 재난 이벤트 → 반경 매칭 ─┤
   주소 입력 ─┘        │                └─ ffmpeg ── 드론/소방차
                       ▼                      │ RTMP
              브라우저 대시보드 ◀── WebRTC ── LiveKit ◀── Ingress
```

## 빠른 시작 (데모 — 실카메라 0대)

요구사항: Docker + Docker Compose

```bash
cd disaster-view
cp .env.example .env        # LIVEKIT_API_SECRET 등 수정 권장
./scripts/demo.sh           # 스택 기동 + 자체 검증 + 모의 재난 발화
```

브라우저에서 `http://localhost:3000` 접속:

1. 좌측 **재난 상황** 목록에서 이벤트 클릭 → 매칭된 카메라 영상 그리드 표시
2. **지도 클릭** → "이 지점에 수동 재난 지정" → 주변 영상 자동 배열
3. 상단 **주소 입력** (예: `서구 둔산동`) → 지역명 기반 수동 지정
4. 좌측 **카메라** 목록 클릭 → 해당 카메라 단독 시청 (온디맨드 송출)

데모 프로필은 mediamtx + ffmpeg 테스트 패턴으로 가짜 드론 RTSP 2채널을 만들어
전체 흐름(RTSP → Ingress → WebRTC)을 실카메라 없이 검증합니다.

종료: `docker compose --profile demo down`

## 실제 CCTV 연결

`config/cameras.yaml`에 보유한 RTSP 주소를 등록합니다:

```yaml
cameras:
  - id: cctv-my-cam        # 영문/숫자/-/_
    name: ○○네거리          # 화면 표시명
    type: cctv             # cctv | drone | truck
    lat: 36.3504           # 위도/경도 — 재난 매칭에 사용
    lon: 127.3845
    rtsp: rtsp://user:pass@10.x.x.x:554/stream
    # transcode: true      # 카메라가 H.265 등일 때만 (CPU 사용 증가)
```

- 기본은 **재인코딩 없이**(`-c:v copy`) 릴레이하므로 카메라당 CPU 부담이 거의 없습니다.
- H.264가 아닌 카메라(H.265/MJPEG)는 `transcode: true`를 켜세요.
- 등록 후 `docker compose restart backend`.

드론/소방차 영상은 장비가 정해지면 `rtsp:` 주소만 교체하면 됩니다.
(RTMP 송출형 장비라면 LiveKit Ingress의 RTMP 주소로 직접 송출하도록 구성할 수도 있습니다.)

## 재난문자 자동 수집

[공공데이터포털](https://www.data.go.kr) / [안전데이터](https://www.safetydata.go.kr)에서
**재난문자방송 발령현황**(DSSP-IF-00247) 활용 신청 후 발급받은 키를 `.env`에 설정:

```
DISASTER_API_KEY=발급받은키
```

- 30초 간격(조정: `POLL_INTERVAL_MS`)으로 수집, `대전` 포함 지역만 이벤트 생성
- 재난문자의 지역명은 **내장 대전 구/동 좌표 테이블**(`data/daejeon-regions.json`)로 변환
  — 외부 지오코딩 키 없이 동작하며, `VWORLD_KEY` 또는 `KAKAO_KEY` 설정 시 정밀 주소 변환 우선
- 키가 없으면 자동 수집만 꺼지고 수동 지정은 그대로 동작합니다
- 키 없이 자동 흐름을 시험하려면: `POST /api/debug/inject-alert {"regionText":"대전광역시 서구 둔산동"}`

## 주요 설정 (.env)

| 변수 | 기본값 | 설명 |
|---|---|---|
| `LIVEKIT_API_KEY/SECRET` | devkey/… | **운영 전 반드시 변경** (시크릿 32자+) |
| `LIVEKIT_WS_URL_PUBLIC` | ws://localhost:7880 | 브라우저가 접속할 LiveKit 주소 (상황실 PC 기준) |
| `MATCH_RADIUS_M` | 1500 | 재난 지점 반경 몇 m 안의 카메라를 매칭할지 |
| `MATCH_MAX_CAMERAS` | 9 | 이벤트당 최대 카메라 수 (3×3 그리드) |
| `EVENT_TTL_MIN` | 60 | 재난 이벤트 자동 종료 시간 |
| `PUBLISH_IDLE_TTL_MIN` | 10 | 시청자 없는 카메라 송출 유지 시간 |
| `TILE_URL` | OSM | 지도 타일 서버 (아래 '내부망' 참고) |

## 내부망(오프라인) 운영

- **지도 타일**: 기본 OSM 타일은 인터넷이 필요합니다. 내부망에서는
  [tileserver-gl-light](https://github.com/maptiler/tileserver-gl) 등으로 대전 지역 MBTiles를 서빙하고
  `TILE_URL=http://내부타일서버/{z}/{x}/{y}.png`로 지정하세요.
  타일이 없어도 마커·매칭·영상은 정상 동작합니다(빈 배경).
- **영상·API**: LiveKit/Ingress/백엔드는 전부 내부망에서 자급자족합니다.
  재난문자 API만 인터넷(정부망 프록시)이 필요하며, 안 되면 수동 지정 모드로 운영하세요.
- 브라우저 정적 자산(Leaflet, livekit-client)은 모두 로컬 번들 — CDN 접속 없음.

## 개발 모드 (docker 없이 백엔드만)

```bash
docker compose up -d redis livekit ingress   # 인프라만
npm install
npm run build                                 # 프론트 번들
LIVEKIT_WS_URL=ws://localhost:7880 npm run dev
npm test                                      # 단위 테스트 (매칭·지오코딩·API 정규화)
```

## API 요약

| 메서드/경로 | 설명 |
|---|---|
| `GET /api/health` | LiveKit 연결·폴러·카메라 송출 상태 |
| `GET /api/cameras` | 카메라 목록+상태 |
| `GET/POST /api/events` | 이벤트 목록 / 수동 생성 (`{lat,lon}` 또는 `{address}`) |
| `POST /api/events/:id/close` | 이벤트 종료 |
| `GET /api/stream` | SSE 실시간 상태 푸시 |
| `GET /api/token` | 뷰어용 LiveKit 토큰 |
| `POST /api/cameras/:id/watch` | 카메라 온디맨드 송출 시작 |
| `GET /api/geocode?q=` | 지역명 → 좌표 (내장 테이블) |
| `POST /api/debug/inject-alert` | 재난문자 모의 주입 (훈련·시험용) |

## 구조

```
disaster-view/
├── server/          # Express 백엔드 (토큰·매칭·폴링·ffmpeg 관리)
├── web/             # 대시보드 프론트 (Leaflet 지도 + LiveKit 영상 그리드)
├── config/          # cameras.yaml, livekit.yaml, mediamtx.yml
├── data/            # 대전 구/동 좌표 테이블, 런타임 상태
├── scripts/         # demo.sh(E2E 검증), build-web.mjs
└── docker-compose.yml
```

주의: 좌표 테이블(`daejeon-regions.json`)의 동 중심 좌표는 근사값입니다.
정밀한 위치가 필요하면 VWorld/Kakao 지오코딩 키를 설정하거나 좌표를 보정하세요.
