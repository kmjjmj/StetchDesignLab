# 스테치스튜디오 피그마 브리지 — Antigravity 작업 지침

> 이 파일은 Antigravity 같은 AI 에디터가 `~/Documents/figma-bridge` 폴더를 열었을 때 바로 읽고 피그마에 그릴 수 있도록 쓰인 설계 지침입니다.
> English guide follows the Korean section.

## 1. 연결 구조

- 로컬 릴레이: `http://127.0.0.1:3055` (Stetch Figma Studio 앱이 켜 두면 자동 실행)
- 상태 확인: `GET http://127.0.0.1:3055/health` → `{"ok": true, "plugin_connected": true, ...}`
  - `plugin_connected` 가 `true` 여야 Figma 플러그인이 연결된 것입니다.
- 명령 실행: `POST http://127.0.0.1:3055/exec` (구버전 릴레이는 `POST /command`)
  - 헤더: `Authorization: Bearer <토큰>`, `Content-Type: application/json`
  - 단일 명령: `{"action": "create_frame", "params": {...}, "timeout": 60}`
  - 배치 명령: `{"commands": [{"action": "...", "params": {...}}, ...], "stopOnError": false, "timeout": 120}`
- 기본 토큰: `BfZOqjWE0e93rHTN9FA8pbifFYWhKxAZ` (환경 변수 `FIGMA_BRIDGE_TOKEN` 이 있으면 그 값 우선)
- 주소 변경 시: 환경 변수 `FIGMA_BRIDGE_URL`

## 2. MCP 서버 (권장)

같은 폴더의 `mcp_server.py` 는 표준 라이브러리만 쓰는 MCP stdio 서버입니다.
MCP 설정 JSON:

```json
{
  "mcpServers": {
    "stetch-figma": {
      "command": "python3",
      "args": ["~/Documents/figma-bridge/mcp_server.py"]
    }
  }
}
```

제공 툴:
| 툴 | 하는 일 |
|---|---|
| `figma_health` | `GET /health` 로 릴레이·플러그인 연결 상태 확인 |
| `figma_exec` | `action`, `params` 로 피그마 명령 하나 실행 (`POST /exec`) |
| `figma_batch` | `commands` 배열을 순서대로 한 번에 실행 (`POST /exec`) |

- 작업 순서: 먼저 `figma_health` 로 `plugin_connected` 확인 → `figma_batch` 로 프레임과 내용을 한 번에 그리기 → 실패한 단계가 나오면 `figma_exec` 로 고칩니다.
- MCP 를 쓰지 않을 때는 위 HTTP 주소로 직접 `curl` 해도 됩니다. 예:
  ```bash
  curl -s http://127.0.0.1:3055/health
  curl -s -X POST http://127.0.0.1:3055/exec \
    -H "Authorization: Bearer $FIGMA_BRIDGE_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"action":"ping"}'
  ```
  (`FIGMA_BRIDGE_TOKEN` 이 비어 있으면 기본 토큰을 export 해서 쓰세요.)

## 3. 주요 액션

| action | 주요 params | 하는 일 |
|---|---|---|
| `ping` | – | 연결·파일·페이지 확인 |
| `get_document_info` | `limit` | 현재 페이지 이름과 최상위 레이어 요약 |
| `get_selection` | `limit` | 선택한 레이어 정보 |
| `get_node` | `nodeId`, `depth` | 레이어 하나와 하위 트리 |
| `create_frame` | `name`, `x`, `y`, `width`, `height`, `fillHex`, `cornerRadius`, `layoutMode`, `padding`, `itemSpacing`, `strokeHex`, `parentId` | 프레임 생성 (오토레이아웃 지원) |
| `create_rectangle` | `name`, `x`, `y`, `width`, `height`, `fillHex`, `cornerRadius`, `parentId` | 사각형 생성 |
| `create_text` | `text`, `x`, `y`, `width`, `fontSize`, `fontFamily`, `fontStyle`, `fillHex`, `lineHeight`, `letterSpacing`, `parentId` | 텍스트 생성 |
| `update_node` | `nodeId`, `x`, `y`, `width`, `height`, `fillHex`, `text`, `name`, `opacity`, `cornerRadius`, `fontSize`, `layoutMode`, `padding`, `itemSpacing` | 레이어 수정 |
| `duplicate_node` | `nodeId`, `x`, `y`, `parentId` | 레이어 복제 |
| `delete_node` | `nodeId` | 레이어 삭제 |
| `run_batch` | `commands`, `stopOnError` | 여러 명령을 한 번에 순서대로 |
| `export_png` | `nodeId`, `scale` | PNG(base64) 로 내보내기 |
| `list_fonts` | `query`, `limit` | 사용 가능한 폰트 목록 |

### 명령 작성 규칙

- 첫 명령은 최상위 `create_frame` (보통 `x: 0, y: 0`, 원하는 크기)으로 만듭니다.
- 자식 좌표는 부모 프레임 기준 상대 좌표입니다. 부모를 먼저 만들고 `parentId` 로 연결하세요.
- 배치에서 앞 단계 노드는 `{"$ref": 단계번호}` (0부터) 또는 `"$prev"` 로 참조합니다.
- `layoutMode` 를 쓰면 자식의 `x`/`y` 는 무시됩니다. 절대 배치가 필요하면 `layoutMode: "NONE"` 을 쓰세요.
- 색은 `#RRGGBB` 형식, 투명은 `"none"`.
- 한글 폰트는 `fontFamily: "Pretendard"`, `fontStyle` 은 `Regular` / `Medium` / `SemiBold` / `Bold` / `ExtraBold` 중 하나.
- 한 배치는 60개 안팎의 명령으로 나누는 편이 안전합니다.
- 플러그인 창이 열려 있어야 명령이 실행됩니다.

## 4. 스테치스튜디오 디자인 토큰

| 이름 | 값 | 용도 |
|---|---|---|
| Gray | `#9CA3AF` | 카드뉴스 배경 회색 (사진이 들어갈 자리) |
| Mint | `#4FFFB0` | 포인트 — 민트 바, 강조 표식 |
| Ink | `#111315` | 제목·본문 잉크색 |
| Body | `#3A4048` | 회색 배경 위 보조 텍스트 |
| Hair | `#E9EBEE` | 카드 내부 구분선 (1px) |
| White | `#FFFFFF` | 카드 면 |

- 폰트: **Pretendard** — 제목 ExtraBold/Bold, 본문 Regular/SemiBold.
- 태도: 모노톤 + 민트 한 점. 그라데이션·그림자가 화려한 장식은 쓰지 않습니다.
- 여백은 8의 배수, 카드 모서리 16~24px, 얇은 1px 구분선.

### 카드뉴스 규격 (기본)

- 프레임 크기: **1080 × 1350 px** (4:5 인스타 카드뉴스)
- 좌우 여백: 96 px, 콘텐츠 폭 888 px
- 배경: `#9CA3AF` (회색), 사진·이미지는 대표가 직접 얹습니다 — 자리만 비워 두고 임의 사진을 넣지 않습니다.
- 상단: 민트 세로 바(`#4FFFB0`, 8×44 px) + 작은 라벨, 그 아래 큰 제목(`#111315`).
- 제목: fontSize 72~96 ExtraBold, 본문 28~34 Regular/SemiBold, 캡션 20~24.
- 강조하고 싶은 한 줄에만 민트 `#4FFFB0` 바를 씁니다.
- 다른 규격: 모바일 390×844, 웹 1440×900.

## 5. 작업 절차

1. `figma_health` — `plugin_connected: true` 인지 확인합니다. (앱과 Figma 플러그인이 켜져 있어야 합니다.)
2. 필요하면 `figma_exec` `get_document_info` 로 현재 페이지를 봅니다.
3. `figma_batch` 로 프레임 → 배경/바 → 텍스트 순서로 한 번에 그립니다.
4. 결과의 `steps` / `failed` 를 확인하고, 실패 단계는 `figma_exec` (`update_node` 등)로 고칩니다.
5. 응답의 `ids` 로 만든 레이어를 알려 줍니다.

## 6. 예시 — 카드뉴스 한 장

```json
{
  "commands": [
    { "action": "create_frame", "params": { "name": "카드뉴스 01", "x": 0, "y": 0, "width": 1080, "height": 1350, "fillHex": "#9CA3AF", "layoutMode": "NONE" } },
    { "action": "create_rectangle", "params": { "name": "민트 바", "x": 96, "y": 96, "width": 8, "height": 44, "fillHex": "#4FFFB0", "cornerRadius": 4, "parentId": { "$ref": 0 } } },
    { "action": "create_text", "params": { "text": "STETCH STUDIO", "x": 120, "y": 104, "fontSize": 22, "fontFamily": "Pretendard", "fontStyle": "SemiBold", "fillHex": "#111315", "letterSpacing": 3.2, "parentId": { "$ref": 0 } } },
    { "action": "create_text", "params": { "text": "제목을 여기에\n두 줄까지", "x": 96, "y": 200, "width": 888, "fontSize": 88, "fontFamily": "Pretendard", "fontStyle": "ExtraBold", "fillHex": "#111315", "lineHeight": 112, "parentId": { "$ref": 0 } } }
  ]
}
```

## 문제 해결

| 증상 | 해결 |
|---|---|
| `unreachable` / 연결 거부 | Stetch Figma Studio 앱을 켜고 릴레이(`http://127.0.0.1:3055/health`)가 떠 있는지 확인 |
| `plugin_offline` | Figma 에서 플러그인을 열고 Connect — 플러그인 창은 열어 둡니다 |
| `unauthorized` (401) | 토큰 불일치. 앱 초기 세팅 화면의 토큰을 `FIGMA_BRIDGE_TOKEN` 에 넣습니다 |
| `timeout` | 배치를 작게 나누거나 `timeout` 을 늘립니다 (최대 300초) |
| 한글이 네모로 보임 | Pretendard 설치 확인, 없으면 `fontFamily` 를 `"Noto Sans KR"` 로 |

---

# Stetch Studio Figma Bridge — Agent Guide (English)

This folder is the working directory for AI editors driving the local Figma bridge.

## Connection

- Local relay: `http://127.0.0.1:3055`
- Health: `GET http://127.0.0.1:3055/health` — requires `"plugin_connected": true` to draw.
- Exec: `POST http://127.0.0.1:3055/exec` (older relays: `POST /command`)
  - `Authorization: Bearer <FIGMA_BRIDGE_TOKEN>` (default token: `BfZOqjWE0e93rHTN9FA8pbifFYWhKxAZ`)
  - Single: `{"action": "create_frame", "params": {...}, "timeout": 60}`
  - Batch: `{"commands": [{"action": "...", "params": {...}}], "stopOnError": false, "timeout": 120}`
- MCP: run `python3 mcp_server.py` as a stdio MCP server. Tools: `figma_health`, `figma_exec`, `figma_batch`.
  ```json
  {"mcpServers": {"stetch-figma": {"command": "python3", "args": ["~/Documents/figma-bridge/mcp_server.py"]}}}
  ```

## Actions

`ping`, `get_document_info`, `get_selection`, `get_node`, `create_frame`, `create_rectangle`,
`create_text`, `update_node`, `duplicate_node`, `delete_node`, `run_batch`, `export_png`, `list_fonts`.

- Create the top-level `create_frame` first (x=0, y=0, width, height).
- Child coordinates are relative to their parent. Reference earlier nodes with `{"$ref": index}` (0-based) or `"$prev"`.
- `layoutMode` ignores child x/y — use `"NONE"` for absolute placement.
- Korean text: `fontFamily: "Pretendard"`, `fontStyle` in `Regular | Medium | SemiBold | Bold | ExtraBold`.
- Keep batches around 60 commands. The Figma plugin window must stay open.

## Stetch Studio design tokens

- Gray `#9CA3AF` — card-news background (photo placeholder area)
- Mint `#4FFFB0` — single accent (bars, highlights)
- Ink `#111315` — headings and body ink
- Body `#3A4048`, Hair `#E9EBEE` (1px dividers), White `#FFFFFF`
- Font: Pretendard. 8px spacing grid, 16–24px radii, thin 1px borders, no heavy gradients or shadows.
- Card-news frame: **1080 × 1350 px**, 96px side margins (content width 888px), background `#9CA3AF`, title 72–96 ExtraBold, body 28–34, caption 20–24.
- Other presets: mobile 390×844, web 1440×900.

## Workflow

1. Call `figma_health` and confirm `plugin_connected: true`.
2. Optionally inspect the page with `figma_exec` → `get_document_info`.
3. Draw with `figma_batch` (frame → background/bars → text).
4. Check `steps` / `failed`; fix failed nodes with `figma_exec` (`update_node`, ...).
5. Report the returned node `ids`.
