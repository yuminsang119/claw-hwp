#!/usr/bin/env bash
# E2E 데모/검증 스크립트 — 실카메라 0대로 전체 흐름 확인
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "▶ .env 없음 → .env.example 복사"
  cp .env.example .env
fi

echo "▶ 스택 기동 (demo 프로필: 가짜 드론 RTSP 포함)"
docker compose --profile demo up -d --build --wait || {
  echo "!! 기동 실패 — docker compose --profile demo logs 확인"; exit 1; }

echo "▶ 헬스체크"
curl -fsS localhost:3000/api/health | head -c 500; echo

echo "▶ 지오코딩 자체 테스트 (외부 키 불필요)"
curl -fsS 'localhost:3000/api/geocode?q=%EB%8C%80%EC%A0%84%EA%B4%91%EC%97%AD%EC%8B%9C%20%EC%84%9C%EA%B5%AC%20%EB%91%94%EC%82%B0%EB%8F%99'; echo

echo "▶ 수동 재난 이벤트 발화 (대전시청, 훈련상황)"
curl -fsS -X POST localhost:3000/api/events \
  -H 'Content-Type: application/json' \
  -d '{"lat":36.3504,"lon":127.3845,"title":"훈련상황"}'; echo

echo "▶ 재난문자 모의 주입 (자동 흐름 검증)"
curl -fsS -X POST localhost:3000/api/debug/inject-alert \
  -H 'Content-Type: application/json' \
  -d '{"regionText":"대전광역시 동구 판암동","text":"모의 화재 발생"}'; echo

sleep 8
echo "▶ 송출 상태"
curl -fsS localhost:3000/api/health | python3 -m json.tool 2>/dev/null || curl -fsS localhost:3000/api/health; echo

cat <<'EOF'

✅ 준비 완료.
   브라우저에서 http://localhost:3000 을 열어:
   1. 좌측 '재난 상황'에서 이벤트 클릭 → 매칭된 카메라 영상 그리드 표시
   2. 지도 클릭 → '이 지점에 수동 재난 지정'
   3. 상단 주소 입력 → 지역명 기반 수동 지정

   종료: docker compose --profile demo down
EOF
