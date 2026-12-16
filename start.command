#!/bin/zsh
cd "$(dirname "$0")" || exit 1
if [[ ! -x .venv/bin/python ]]; then
  echo "README.md의 로컬 설치를 먼저 진행해 주세요."
  read -r "?Enter를 누르면 닫힙니다. "
  exit 1
fi
if curl -fsS http://localhost:8000/api/status 2>/dev/null | grep -q '"engine": "whisper"'; then
  open "http://localhost:8000"
  exit 0
fi
echo "말씀컷을 http://localhost:8000 에서 엽니다. 종료하려면 Ctrl+C를 누르세요."
(sleep 1; open "http://localhost:8000") &
exec .venv/bin/python local_server.py
