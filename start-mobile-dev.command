#!/bin/zsh
set -eu
cd "$(dirname "$0")"
LAN_IP="$(ipconfig getifaddr en0 || ipconfig getifaddr en1 || true)"
if [[ -z "$LAN_IP" || ! -x .venv/bin/python || ! -x mobile/node_modules/.bin/expo ]]; then
  echo "Wi-Fi 연결과 .venv, mobile/node_modules 설치를 확인해 주세요."
  read -r "?Enter를 누르면 닫힙니다. "
  exit 1
fi
export PORT=8765
export MALSSUMCUT_DEV_URL="http://${LAN_IP}:${PORT}"
export MALSSUMCUT_DATA_DIR="$PWD/.local-dev-data"
export BETA_INVITE_CODE="$(.venv/bin/python -c 'import secrets; print(secrets.token_hex(4))')"
export EXPO_PUBLIC_API_URL="$MALSSUMCUT_DEV_URL"
export REACT_NATIVE_PACKAGER_HOSTNAME="$LAN_IP"
export EXPO_NO_TELEMETRY=1
echo "같은 Wi-Fi에서 Expo Go로 QR을 스캔하세요."
echo "가입 초대 코드: $BETA_INVITE_CODE"
echo "서버 주소: $MALSSUMCUT_DEV_URL"
echo "테스트용 이메일과 재사용하지 않는 비밀번호만 사용하세요. 종료는 Ctrl+C입니다."
.venv/bin/python local_server.py &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM
sleep 1
if ! kill -0 "$SERVER_PID" 2>/dev/null; then
  echo "서버 시작에 실패했어요. 8765 포트 사용 여부를 확인해 주세요."
  exit 1
fi
cd mobile
./node_modules/.bin/expo start --lan --port 8081
