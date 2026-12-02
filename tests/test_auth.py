"""Auth 域:register 未开放 403 / login / me / logout + hash 往返(Task 2.5)。"""

from lore.auth.service import hash_password, verify_password
from lore.db.models import User, utcnow


async def _seed_user(app, username: str = "alice", password: str = "wonderland") -> None:
    async with app.state.session_factory() as session:
        session.add(
            User(
                id=f"u-{username}",
                username=username,
                password_hash=hash_password(password),
                created_at=utcnow(),
            )
        )
        await session.commit()


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_register_returns_403(client) -> None:
    resp = await client.post(
        "/api/auth/register", json={"username": "bob", "password": "builder"}
    )
    assert resp.status_code == 403
    assert resp.json() == {"detail": "registration not open yet"}


async def test_login_unknown_user_401(client) -> None:
    resp = await client.post("/api/auth/login", json={"username": "ghost", "password": "pw"})
    assert resp.status_code == 401
    assert resp.json() == {"detail": "invalid credentials"}


async def test_login_wrong_password_401(app, client) -> None:
    await _seed_user(app)
    resp = await client.post("/api/auth/login", json={"username": "alice", "password": "nope"})
    assert resp.status_code == 401


async def test_login_me_flow(app, client) -> None:
    await _seed_user(app, username="alice", password="wonderland")
    login = await client.post(
        "/api/auth/login", json={"username": "alice", "password": "wonderland"}
    )
    assert login.status_code == 200
    body = login.json()
    assert body["user"] == {"id": "u-alice", "username": "alice"}
    assert body["token"]

    me = await client.get("/api/auth/me", headers=_bearer(body["token"]))
    assert me.status_code == 200
    assert me.json() == {"id": "u-alice", "username": "alice"}

    assert (await client.get("/api/auth/me")).status_code == 401
    assert (await client.get("/api/auth/me", headers=_bearer("forged"))).status_code == 401


async def test_logout_revokes_token(app, client) -> None:
    await _seed_user(app)
    login = await client.post(
        "/api/auth/login", json={"username": "alice", "password": "wonderland"}
    )
    token = login.json()["token"]

    assert (await client.post("/api/auth/logout")).status_code == 401
    out = await client.post("/api/auth/logout", headers=_bearer(token))
    assert out.status_code == 204
    assert out.content == b""

    assert (await client.get("/api/auth/me", headers=_bearer(token))).status_code == 401


async def test_password_hash_roundtrip() -> None:
    stored = hash_password("s3cret")
    assert stored != "s3cret"
    salt, _, digest = stored.partition("$")
    assert len(salt) == 32 and len(digest) == 64
    assert verify_password("s3cret", stored)
    assert not verify_password("wrong", stored)
    assert not verify_password("s3cret", "garbage")


async def test_ensure_default_user_idempotent_and_loginable(app, client) -> None:
    from lore.auth.service import ensure_default_user
    from lore.core.config import Settings

    settings = Settings(default_username="user@example.com", default_password="dev-secret")
    async with app.state.session_factory() as session:
        await ensure_default_user(session, settings=settings)
        await ensure_default_user(session, settings=settings)  # 幂等:第二次不重建

    resp = await client.post(
        "/api/auth/login",
        json={"username": settings.default_username, "password": settings.default_password},
    )
    assert resp.status_code == 200
    assert resp.json()["user"]["username"] == "user@example.com"
