"""Shared fixtures: per-test app on a tmp sqlite db + ASGI httpx client."""

from collections.abc import AsyncIterator

import pytest
from asgi_lifespan import LifespanManager
from httpx import ASGITransport, AsyncClient

from lore.core.config import get_settings
from lore.main import create_app


@pytest.fixture
async def app(tmp_path, monkeypatch) -> AsyncIterator:
    monkeypatch.setenv("LORE_DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path / 'test.db'}")
    get_settings.cache_clear()
    application = create_app()
    async with LifespanManager(application):
        yield application
    get_settings.cache_clear()


@pytest.fixture
async def client(app) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as async_client:
        yield async_client
