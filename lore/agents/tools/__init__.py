"""Tool seam: one capability per file in this package.

A `Tool` pairs a JSON-schema declaration (what the model sees) with an async
handler (what actually runs). Add a new capability by creating
`tools/<name>.py` with a `build_xxx(...) -> Tool` factory and wiring it into
an agent builder (see runner.py); no other layer needs to change.
`to_anthropic_schema` renders the declaration for the Anthropic Messages API.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]  # JSON schema for the tool input
    handler: Callable[[dict[str, Any]], Awaitable[str]]

    def to_anthropic_schema(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": self.parameters,
        }
