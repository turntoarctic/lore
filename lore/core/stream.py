"""SSE 事件流契约：chat / research 端点共用的事件形状与序列化。

前后端契约单点：这里定义的 JSON 形状与 web/src/contracts/index.ts 的
ChatEvent 判别联合一一对应，两边改任何一边都要同步。
"""

import json
from typing import Any

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}

EVENT_TYPES = (
    "token",  # {"type": "token", "content": str}
    "tool_call",  # {"type": "tool_call", "name": str, "args": dict}
    "tool_result",  # {"type": "tool_result", "name": str, "content": str}
    "citations",  # {"type": "citations", "sources": [{doc_id, filename, score, snippet}]}
    "done",  # {"type": "done", "conversation_id"?: str, "message_id": str}
    "error",  # {"type": "error", "detail": str}
)


def sse(event: dict[str, Any]) -> str:
    """Serialize one event dict to an SSE frame."""
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
