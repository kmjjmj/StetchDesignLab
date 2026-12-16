#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Stetch Figma MCP server — Antigravity / AI editor 용 stdio JSON-RPC 2.0 서버.

Python 3 표준 라이브러리만 사용한다. 외부 패키지 설치가 필요 없다.

    python3 mcp_server.py            # MCP stdio 서버 (stdin/stdout, newline-delimited JSON)
    python3 mcp_server.py selftest   # initialize + tools/list + tools/call 자체 점검

지원 메서드: initialize, notifications/initialized, ping, tools/list, tools/call
제공 툴:
    figma_health  GET  /health                     로컬 피그마 브리지 상태 확인
    figma_exec    POST /exec (없으면 /command)     단일 피그마 명령 실행
    figma_batch   POST /exec (없으면 /command)     여러 피그마 명령 순차/배치 실행

환경 변수:
    FIGMA_BRIDGE_URL    기본 http://127.0.0.1:3055
    FIGMA_BRIDGE_TOKEN  기본 BfZOqjWE0e93rHTN9FA8pbifFYWhKxAZ
"""

import json
import os
import sys
import urllib.error
import urllib.request

VERSION = "1.2.0"
PROTOCOL_VERSION = "2024-11-05"
DEFAULT_BRIDGE_URL = "http://127.0.0.1:3055"
DEFAULT_BRIDGE_TOKEN = "BfZOqjWE0e93rHTN9FA8pbifFYWhKxAZ"
SERVER_NAME = "stetch-figma"
MAX_RESPONSE_BYTES = 8 * 1024 * 1024

TOOLS = [
    {
        "name": "figma_health",
        "description": (
            "로컬 피그마 브리지(http://127.0.0.1:3055/health) 상태를 확인한다. "
            "ok 와 plugin_connected 가 true 면 Figma 플러그인이 연결되어 바로 그릴 수 있다."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "name": "figma_exec",
        "description": (
            "피그마 브리지 POST /exec 로 피그마 명령 하나를 실행한다. "
            "action 예: ping, get_document_info, get_selection, get_node, "
            "create_frame, create_rectangle, create_text, update_node, "
            "duplicate_node, delete_node, export_png, list_fonts."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "description": "피그마 브리지 action 이름 (예: create_frame, create_text, ping)",
                },
                "params": {
                    "type": "object",
                    "description": "action 에 전달할 파라미터 객체",
                    "additionalProperties": True,
                },
                "timeout": {
                    "type": "number",
                    "description": "플러그인 응답 대기 초 (기본 60, 최대 300)",
                },
            },
            "required": ["action"],
            "additionalProperties": False,
        },
    },
    {
        "name": "figma_batch",
        "description": (
            "여러 피그마 명령을 순서대로 한 번에(배치로) 실행한다. "
            "commands 는 [{action, params}, ...] 배열이며 앞 단계에서 만든 노드는 "
            "{\"$ref\": 단계번호} 또는 \"$prev\" 로 참조한다."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "commands": {
                    "type": "array",
                    "description": "실행할 명령 배열 [{action, params}, ...]",
                    "items": {
                        "type": "object",
                        "properties": {
                            "action": {"type": "string"},
                            "params": {"type": "object", "additionalProperties": True},
                        },
                        "required": ["action"],
                    },
                },
                "stopOnError": {
                    "type": "boolean",
                    "description": "true 면 실패한 단계에서 멈춘다 (기본 false)",
                },
                "timeout": {
                    "type": "number",
                    "description": "배치 응답 대기 초 (기본 120, 최대 300)",
                },
            },
            "required": ["commands"],
            "additionalProperties": False,
        },
    },
]


# --------------------------------------------------------------------- bridge


def bridge_base():
    return (os.environ.get("FIGMA_BRIDGE_URL") or DEFAULT_BRIDGE_URL).rstrip("/")


def bridge_token():
    return (os.environ.get("FIGMA_BRIDGE_TOKEN") or DEFAULT_BRIDGE_TOKEN).strip()


def clamp_timeout(value, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number <= 0:
        return default
    return min(300.0, max(1.0, number))


def http_json(method, path, payload=None, timeout=30.0):
    """(status, body_dict) 반환. 연결 실패는 status=0."""
    url = bridge_base() + path
    headers = {
        "Accept": "application/json",
        "User-Agent": "stetch-figma-mcp/" + VERSION,
    }
    data = None
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if path != "/health":
        headers["Authorization"] = "Bearer " + bridge_token()
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(MAX_RESPONSE_BYTES)
            body = json.loads(raw.decode("utf-8")) if raw else {}
            return response.status, body
    except urllib.error.HTTPError as exc:
        try:
            raw = exc.read(256 * 1024)
            body = json.loads(raw.decode("utf-8")) if raw else {}
        except ValueError:
            body = {"raw": raw.decode("utf-8", "replace")[:800]}
        return exc.code, body
    except Exception as exc:  # noqa: BLE001 - 연결/시간 초과/파싱 실패를 같은 형태로
        return 0, {"ok": False, "error": "unreachable", "detail": str(exc)}


def bridge_post(path, payload, timeout):
    """/exec 로 보내고, 구버전 릴레이가 404 면 /command 로 한 번 더 시도한다."""
    status, body = http_json("POST", path, payload, timeout)
    if path == "/exec" and status in (404, 405, 501):
        status, body = http_json("POST", "/command", payload, timeout)
    return status, body


def text_result(payload, is_error=False):
    if isinstance(payload, str):
        text = payload
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2)
    return {"content": [{"type": "text", "text": text}], "isError": bool(is_error)}


# ---------------------------------------------------------------------- tools


def tool_figma_health(args):
    status, body = http_json("GET", "/health", timeout=6.0)
    if status == 0:
        return text_result({
            "ok": False,
            "reachable": False,
            "url": bridge_base() + "/health",
            "detail": (body or {}).get("detail") or (body or {}).get("error") or "브리지에 연결할 수 없습니다.",
        }, True)
    if status != 200:
        return text_result({"ok": False, "reachable": True, "status": status, "body": body}, True)
    return text_result(body, not bool((body or {}).get("ok")))


def tool_figma_exec(args):
    action = args.get("action")
    if not isinstance(action, str) or not action.strip():
        return text_result({"ok": False, "error": "action (문자열) 이 필요합니다."}, True)
    params = args.get("params")
    if params is None:
        params = {}
    if not isinstance(params, dict):
        return text_result({"ok": False, "error": "params 는 JSON object 여야 합니다."}, True)
    timeout = clamp_timeout(args.get("timeout"), 60.0)
    payload = {"action": action.strip(), "params": params, "timeout": timeout}
    status, body = bridge_post("/exec", payload, timeout + 45.0)
    if status == 0:
        return text_result({
            "ok": False,
            "error": "unreachable",
            "detail": (body or {}).get("detail") or "브리지에 연결할 수 없습니다.",
            "url": bridge_base(),
        }, True)
    body = body if isinstance(body, dict) else {"value": body}
    ok = status == 200 and body.get("ok") is True
    if not ok and "status" not in body:
        body = dict(body)
        body["status"] = status
    return text_result(body, not ok)


def tool_figma_batch(args):
    commands = args.get("commands")
    if not isinstance(commands, list) or not commands:
        return text_result({"ok": False, "error": "commands (비어 있지 않은 배열) 가 필요합니다."}, True)
    cleaned = []
    for index, item in enumerate(commands):
        if not isinstance(item, dict) or not isinstance(item.get("action"), str):
            return text_result({"ok": False,
                                "error": "commands[%d] 에 action (문자열) 이 없습니다." % index}, True)
        params = item.get("params")
        if params is None:
            params = {key: value for key, value in item.items() if key != "action"}
        if not isinstance(params, dict):
            return text_result({"ok": False,
                                "error": "commands[%d].params 는 JSON object 여야 합니다." % index}, True)
        cleaned.append({"action": item["action"], "params": params})
    timeout = clamp_timeout(args.get("timeout"), 120.0)
    payload = {
        "commands": cleaned,
        "stopOnError": bool(args.get("stopOnError")),
        "timeout": timeout,
    }
    status, body = bridge_post("/exec", payload, timeout + 60.0)
    if status == 0:
        return text_result({
            "ok": False,
            "error": "unreachable",
            "detail": (body or {}).get("detail") or "브리지에 연결할 수 없습니다.",
            "url": bridge_base(),
        }, True)
    body = body if isinstance(body, dict) else {"value": body}
    ok = status == 200 and body.get("ok") is True
    if not ok and "status" not in body:
        body = dict(body)
        body["status"] = status
    return text_result(body, not ok)


TOOL_HANDLERS = {
    "figma_health": tool_figma_health,
    "figma_exec": tool_figma_exec,
    "figma_batch": tool_figma_batch,
}


# ---------------------------------------------------------------------- JSON-RPC


def error_response(msg_id, code, message, data=None):
    error = {"code": code, "message": message}
    if data is not None:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": msg_id, "error": error}


def handle_message(message):
    """JSON-RPC 메시지 하나를 처리한다. 알림(notification)이면 None."""
    if isinstance(message, list):
        responses = []
        for item in message:
            response = handle_message(item)
            if response is not None:
                responses.append(response)
        return responses or None
    if not isinstance(message, dict):
        return error_response(None, -32600, "Invalid Request")

    method = message.get("method")
    is_notification = "id" not in message
    msg_id = message.get("id")

    if is_notification:
        # notifications/initialized, notifications/cancelled 등은 응답하지 않는다.
        return None

    if method == "initialize":
        params = message.get("params")
        requested = params.get("protocolVersion") if isinstance(params, dict) else None
        protocol = requested if isinstance(requested, str) and requested else PROTOCOL_VERSION
        if protocol not in ("2024-11-05", "2025-03-26", "2025-06-18"):
            protocol = PROTOCOL_VERSION
        result = {
            "protocolVersion": protocol,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": SERVER_NAME, "version": VERSION},
            "instructions": (
                "스테치스튜디오 피그마 브리지 MCP 서버. figma_health 로 연결을 확인한 뒤 "
                "figma_exec 또는 figma_batch 로 피그마 캔버스에 그린다. "
                "한글 폰트는 Pretendard, 기본 토큰은 #111315 / #9CA3AF / #4FFFB0, "
                "카드뉴스 규격은 1080×1350. 자세한 규칙은 AGENTS.md 를 읽는다."
            ),
        }
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    if method == "ping":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {}}

    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {"tools": TOOLS}}

    if method == "tools/call":
        params = message.get("params")
        if not isinstance(params, dict):
            return error_response(msg_id, -32602, "Invalid params")
        name = params.get("name")
        arguments = params.get("arguments")
        if arguments is None:
            arguments = {}
        if not isinstance(arguments, dict):
            return error_response(msg_id, -32602, "arguments must be an object")
        handler = TOOL_HANDLERS.get(name)
        if handler is None:
            return error_response(msg_id, -32602, "Unknown tool: %s" % name)
        try:
            result = handler(arguments)
        except Exception as exc:  # noqa: BLE001 - 툴 실행 오류는 결과로 돌려준다
            result = text_result({"ok": False, "error": str(exc)}, True)
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    return error_response(msg_id, -32601, "Method not found: %s" % method)


def write_response(response):
    if response is None:
        return
    sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def serve():
    while True:
        line = sys.stdin.readline()
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            write_response(error_response(None, -32700, "Parse error"))
            continue
        write_response(handle_message(message))


# --------------------------------------------------------------------- selftest


def selftest():
    """자기 자신을 subprocess 로 띄워 stdio JSON-RPC initialize + tools/list 를 검증한다."""
    import select
    import subprocess

    passed, failed = [], []

    def check(name, condition, detail=""):
        if condition:
            passed.append(name)
            print("  PASS  %s" % name)
        else:
            failed.append(name + (" :: " + str(detail) if detail else ""))
            print("  FAIL  %s  %s" % (name, detail))

    env = dict(os.environ)
    proc = subprocess.Popen(
        [sys.executable, os.path.abspath(__file__)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, encoding="utf-8", env=env,
    )

    def send(message):
        proc.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
        proc.stdin.flush()

    def receive(timeout=8.0):
        ready, _, _ = select.select([proc.stdout], [], [], timeout)
        if not ready:
            return None
        line = proc.stdout.readline()
        if not line:
            return None
        try:
            return json.loads(line)
        except ValueError:
            return {"_raw": line}

    try:
        send({
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "selftest", "version": VERSION},
            },
        })
        init = receive()
        check("initialize 응답", isinstance(init, dict) and init.get("id") == 1
              and "result" in init, init)
        result = (init or {}).get("result") or {}
        check("initialize serverInfo",
              (result.get("serverInfo") or {}).get("name") == SERVER_NAME
              and (result.get("serverInfo") or {}).get("version") == VERSION,
              result.get("serverInfo"))
        check("initialize capabilities.tools",
              isinstance((result.get("capabilities") or {}).get("tools"), dict),
              result.get("capabilities"))
        check("initialize protocolVersion", bool(result.get("protocolVersion")),
              result.get("protocolVersion"))

        # 알림은 응답이 없어야 한다.
        send({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}})

        send({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        listed = receive()
        tools = ((listed or {}).get("result") or {}).get("tools") or []
        names = [tool.get("name") for tool in tools if isinstance(tool, dict)]
        check("tools/list 응답", isinstance(listed, dict) and listed.get("id") == 2, listed)
        check("tools 3종", names == ["figma_health", "figma_exec", "figma_batch"], names)
        schemas_ok = all(isinstance(tool.get("inputSchema"), dict)
                         and tool.get("inputSchema", {}).get("type") == "object"
                         for tool in tools) and len(tools) == 3
        check("tools inputSchema", schemas_ok, tools)

        # tools/call(unknown) → JSON-RPC 오류
        send({"jsonrpc": "2.0", "id": 3, "method": "tools/call",
              "params": {"name": "nope", "arguments": {}}})
        unknown = receive()
        check("unknown tool 오류",
              isinstance(unknown, dict) and (unknown.get("error") or {}).get("code") == -32602,
              unknown)

        # tools/call(figma_health) — 브리지가 꺼져 있어도 프로토콜 응답은 와야 한다.
        send({"jsonrpc": "2.0", "id": 4, "method": "tools/call",
              "params": {"name": "figma_health", "arguments": {}}})
        health = receive()
        content = (((health or {}).get("result") or {}).get("content") or [])
        check("figma_health 응답",
              isinstance(health, dict) and health.get("id") == 4
              and bool(content) and content[0].get("type") == "text",
              health)
    finally:
        try:
            proc.stdin.close()
        except Exception:  # noqa: BLE001
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("\n결과: %d 통과 · %d 실패" % (len(passed), len(failed)))
    for item in failed:
        print("  -", item)
    return 0 if not failed else 1


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stdin.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    if "selftest" in argv:
        return selftest()
    serve()
    return 0


if __name__ == "__main__":
    sys.exit(main())
