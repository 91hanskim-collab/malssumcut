# 말씀컷 모바일

iOS·Android용 Expo 앱입니다. 실제 영상 분석과 편집은 HTTPS로 연결된 말씀컷 서버에서 실행합니다.

## 개발 실행

1. 서버를 배포하고 `MALSSUMCUT_PUBLIC_URL`을 HTTPS 원본으로 설정하세요.
2. `mobile/.env.example`을 참고해 `mobile/.env.local`에 서버 주소를 입력하세요.
3. `cd mobile && npm ci && npx expo start`로 실행하세요. 기기에서 Expo Go로 열 수 있습니다.
4. 로그인 화면에서 계정을 만들거나 로그인하세요. 영상 선택 후 AI 분석, 최대 두 구간 조정, 편집, 공유를 진행하세요.

## 스토어 준비

`app.json`의 `com.malssumcut.app`은 임시 식별자입니다. 첫 스토어 등록 전에 소유 가능한 고유 식별자로 확정하세요.

Expo 계정과 Apple Developer Program 또는 Google Play Console 계정이 필요합니다. 계정 등록과 약관 동의는 소유자가 진행해야 합니다. `npx eas-cli@latest login`, `npx eas-cli@latest init`으로 프로젝트를 연결한 뒤 EAS 프로젝트 환경 변수에 `EXPO_PUBLIC_API_URL`을 설정하세요. 내부 테스트 빌드는 `npx eas-cli@latest build --profile preview --platform all`입니다. 스토어용은 `npx eas-cli@latest build --profile production --platform all`입니다. 제출 전에 각 콘솔에서 개인정보 안내 URL, 지원 연락처, 스크린샷, 데이터 공개 항목과 심사 정보를 완성하세요. 빌드와 제출은 비용이나 서명 자격 증명이 필요할 수 있습니다.

모바일 편집 결과는 기기 공유 메뉴로 저장·전달할 수 있습니다. YouTube 직접 업로드는 현재 웹 편집기에 있습니다. 모바일 Google OAuth 직접 업로드는 별도 구현과 심사가 필요합니다.
