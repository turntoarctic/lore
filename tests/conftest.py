"""Shared fixtures: per-test app on a tmp sqlite db + ASGI httpx client.

Business routes require auth, so router-level tests depend on the auth /
auth_bob fixtures (seed user + real login -> Bearer headers).
"""

from collections.abc import AsyncIterator

import pytest
from asgi_lifespan import LifespanManager
from httpx import ASGITransport, AsyncClient

from lore.auth.service import hash_password
from lore.core.config import get_settings
from lore.db.models import User, utcnow
from lore.main import create_app

TEST_PASSWORD = "wonderland"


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


async def _seed_user(app, username: str) -> None:
    async with app.state.session_factory() as session:
        session.add(
            User(
                id=f"u-{username}",
                username=username,
                password_hash=hash_password(TEST_PASSWORD),
                created_at=utcnow(),
            )
        )
        await session.commit()


async def _login_headers(client: AsyncClient, username: str) -> dict[str, str]:
    resp = await client.post(
        "/api/auth/login", json={"username": username, "password": TEST_PASSWORD}
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['token']}"}


@pytest.fixture
async def auth(app, client) -> dict[str, str]:
    """Bearer headers for alice (seeded, then a real /auth/login round-trip)."""
    await _seed_user(app, "alice")
    return await _login_headers(client, "alice")


@pytest.fixture
async def auth_bob(app, client) -> dict[str, str]:
    """Bearer headers for bob (second user, for cross-user isolation tests)."""
    await _seed_user(app, "bob")
    return await _login_headers(client, "bob")


@pytest.fixture
async def default_wid(client, auth) -> str:
    """Id of the built-in default workspace (nested routes need a real wid)."""
    items = (await client.get("/api/workspaces", headers=auth)).json()["items"]
    return next(w["id"] for w in items if w["is_default"])
