# Stetch Figma Studio

Figma 안에 글·이미지 카드 디자인을 바로 그려 주는 macOS 앱입니다.
사용하는 AI(Gemini · OpenAI · Claude)에게 디자인 명령을 만들게 하고, 로컬 피그마 브리지를 통해 캔버스에 배치합니다.
브라우저가 아니라 macOS 내장 WebKit 기반의 **자체 네이티브 앱 창**으로 열리며, 외부 패키지 설치가 필요 없습니다.

## 다운로드

1. 이 저장소 오른쪽의 **Releases** 로 들어갑니다.
2. 최신 Release 에 첨부된 `stetch-figma-studio-mac.zip` 을 내려받습니다.

## 설치 (macOS 11 이상)

1. 내려받은 `stetch-figma-studio-mac.zip` 의 압축을 풉니다. (파인더 기본 압축 해제를 쓰세요. 실행 권한이 유지됩니다)
2. **Stetch Figma Studio.app** 을 `응용 프로그램` 폴더로 옮깁니다.
3. 앱을 **우클릭 → 열기** 로 한 번 실행합니다. (서명 없는 앱이라 처음 한 번만 필요합니다. 이후에는 더블클릭)

앱이 "손상되었습니다" 또는 열리지 않으면 터미널에서 아래를 한 번 실행하세요.

```bash
chmod +x "/Applications/Stetch Figma Studio.app/Contents/MacOS/StetchFigmaStudio"
xattr -dr com.apple.quarantine "/Applications/Stetch Figma Studio.app"
```

맥에 기본 `python3` 만 있으면 됩니다. 없다면 터미널에서 `xcode-select --install` 을 실행하세요.

## 첫 실행 세팅

앱을 처음 열면 3단계 세팅 화면이 뜹니다. 상단 **초기 세팅** 버튼으로 언제든 다시 들어갈 수 있습니다.

1. **AI 선택과 키** — Gemini / OpenAI / Claude 중 쓸 것을 고르고 API 키를 넣습니다. 건너뛰어도 됩니다.
2. **피그마 브리지와 ngrok** — ngrok 무료 가입 후 authtoken 을 넣습니다. 비워두면 로컬에서만 씁니다.
3. **피그마 연결** — **피그마 연결 시작** 을 누르면 터미널이 열리고 릴레이 서버와 피그마 플러그인이 자동으로 준비됩니다.

플러그인은 피그마에서 **Plugins → Development → Import plugin from manifest…** 로
`~/Documents/figma-bridge/plugin/manifest.json` 을 한 번 등록하면 됩니다.

## 사용

1. 상단에서 AI 엔진을 고릅니다.
2. 캔버스 크기를 고릅니다 — 카드뉴스 1080×1350, 모바일 390×844, 웹 1440×900, 자유.
3. 프롬프트를 쓰고 참고 이미지와 링크를 붙입니다.
4. **피그마로 바로 그리기** 를 누르면 AI가 명령을 만들고 브리지가 피그마에 그립니다.
5. JSON 만 먼저 보고 싶으면 **JSON만 생성**, 직접 고친 JSON 은 **수동 JSON** 탭에서 실행합니다.

`⌘ + Enter` 로 바로 실행할 수 있습니다.

### Antigravity 로 그리기 (API 키 없이)

AI 엔진에서 **Antigravity** 를 고르면 MCP 설정 JSON 과 프롬프트를 원클릭으로 복사할 수 있습니다.

1. Antigravity 설정의 MCP 서버 항목에 복사한 JSON 을 넣습니다 (`stetch-figma`).
2. Antigravity 에서 `~/Documents/figma-bridge` 폴더를 엽니다. `AGENTS.md` 가 디자인 규칙과 명령 규약을 알려 줍니다.
3. 앱에서 **Antigravity 프롬프트 복사** → Antigravity 채팅창에 붙여넣으면 피그마에 바로 그립니다.

MCP 서버는 `~/Documents/figma-bridge/mcp_server.py` 이고 Python 표준 라이브러리만 사용합니다.

- **설정** 에서 API 키·모델·브리지 주소·토큰을 저장합니다. 저장 위치는 `~/.stetch-figma-studio/config.json` (권한 600)입니다.
- 키는 앱 화면에 다시 표시되지 않고 `저장됨 · sk-…abcd` 형태로만 보입니다.

## 자동 업데이트

상단 **업데이트** 버튼을 누르면 이 저장소의 `main` 브랜치에 있는 `version.json` 을 확인해 새 버전이 있으면 알려 줍니다.
**지금 업데이트** 를 누르면 `ui.html`, `app_server.py`, `window.js`, `version.json` 을 내려받아 검증한 뒤 앱에 적용하고 자동으로 다시 시작합니다.
저장소에 `bridge/mcp_server.py`, `bridge/AGENTS.md` 가 있으면 그 파일도 함께 적용합니다. (없으면 건너뜁니다)
새 버전이 있으면 앱을 켤 때마다 버튼에 작은 점이 표시됩니다.

업데이트가 받아지는 저장소는 **설정 → 업데이트** 에서 바꿀 수 있습니다. (기본값 `kmjjmj/StetchDesignLab`)

> **주의**: 앱 안 업데이트 버튼은 `Contents/Resources` 안의 파일만 교체합니다.
> 실행 진입점(`Contents/MacOS/StetchFigmaStudio`)이 바뀐 버전은 Release 의 zip 으로 **.app 을 통째로 교체**해야 합니다. (v1.2.1 이 해당)

## 실행 안정화 (v1.2.1)

- 3056 포트에 남아 있던 **좀비·구버전 서버**(`ui.html 을 찾을 수 없습니다`)를 앱이 켜질 때 자동으로 정리하고 현재 앱 서버를 새로 띄웁니다.
- 런처가 서버 기동 후 **JXA 창 프로세스로 교체(exec)** 되어 macOS 의 **"응용 프로그램이 응답하지 않음"** 이 발생하지 않습니다.
- 창을 닫으면 이번에 띄운 서버만 종료하고, 이미 켜져 있던 서버는 그대로 둡니다.

### 새 버전 배포하기 (저장소 관리자용)

1. 이 저장소의 `version.json` 에서 `version` 을 올리고 `notes` 에 변경 내용을 적습니다.
2. `ui.html`, `app_server.py`, `window.js`, `version.json`, 그리고 `bridge/mcp_server.py`, `bridge/AGENTS.md` 를 `main` 브랜치 루트에 올립니다.
   **실행 진입점(`StetchFigmaStudio`)을 고쳤다면** 앱 내 업데이트로는 적용되지 않으니 Release zip 으로 .app 교체를 안내합니다.
3. 앱 zip 을 새로 만들었다면 Releases 에 `stetch-figma-studio-mac.zip` 으로 첨부합니다.

## 구성

```
version.json          현재 버전과 변경 사항
app_server.py         로컬 서버 + AI 호출 + 브리지 전송 + 자동 업데이트 (표준 라이브러리만 사용)
ui.html               앱 화면 (스튜디오 + 초기 세팅 + 설정 + 업데이트)
window.js             JXA(WKWebView) 네이티브 창 스크립트 (메뉴·창·파일 선택)
bridge/               자동 업데이트로 함께 배포되는 브리지 파일 (mcp_server.py, AGENTS.md)
```

세팅으로 만들어지는 것:

- `~/Documents/figma-bridge/` — 릴레이 서버, 피그마 플러그인, ngrok
- `~/.stetch-figma-studio/config.json` — API 키·모델·브리지 주소·토큰·업데이트 저장소 (600)
- `~/.stetch-figma-studio/setup.sh` — 터미널에서 실행되는 세팅 스크립트
- `~/.stetch-figma-studio/app.log`, `relay.log`

서버는 `127.0.0.1:3056` 에서만 열리고 외부에 노출되지 않습니다.

## 문제 해결

| 증상 | 해결 |
|---|---|
| 앱이 열리지 않음 | `~/.stetch-figma-studio/app.log` 확인. python3 가 없으면 `xcode-select --install` |
| `ui.html 을 찾을 수 없습니다` | v1.2.1 은 3056 포트의 좀비 서버를 자동으로 정리합니다. 계속되면 `pkill -f app_server.py` 후 재실행 |
| "응용 프로그램이 응답하지 않음" | v1.2.1 은 런처가 바뀌는 업데이트입니다. Release 의 zip 으로 .app 을 교체해야 적용됩니다 |
| "확인되지 않은 개발자" | 앱을 우클릭 → 열기 |
| 터미널이 안 열림 | 시스템 설정 → 개인정보 보호 및 보안 → 자동화 에서 터미널 제어를 허용 |
| 릴레이가 안 뜸 | `~/.stetch-figma-studio/relay.log` 확인 |
| 브리지 꺼짐 | 릴레이가 켜져 있는지, 주소가 `http://localhost:3055` 인지 확인 |
| 플러그인 대기 | 피그마에서 플러그인 창을 열고 Connect |
| 3056 포트 사용 중 | 다른 프로그램을 끄거나 `STETCH_PORT=3057` 로 실행 |
| AI 오류 401 | 설정에서 해당 엔진 키를 다시 저장 |
| 업데이트 확인 실패 | 인터넷 연결과 설정의 업데이트 저장소(`owner/repo`)를 확인 |
