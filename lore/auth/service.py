"""Auth service: PBKDF2 password hashing + token sessions (stdlib only)."""

import hashlib
import hmac
import secrets
import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.core.config import Settings
from lore.db.models import AuthSession, User, utcnow

_ROUNDS = 100_000


async def ensure_default_user(session: AsyncSession, *, settings: Settings) -> None:
    """启动时按 LORE_DEFAULT_USERNAME/PASSWORD 播种默认账户(幂等;未配置则跳过)。"""
    if not settings.default_username or not settings.default_password:
        return
    existing = (
        await session.execute(
            select(User).where(User.username == settings.default_username)
        )
    ).scalar_one_or_none()
    if existing is None:
        session.add(
            User(
                id=str(uuid.uuid4()),
                username=settings.default_username,
                password_hash=hash_password(settings.default_password),
                created_at=utcnow(),
            )
        )
        await session.commit()


def hash_password(raw: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", raw.encode("utf-8"), salt.encode("utf-8"), _ROUNDS)
    return f"{salt}${digest.hex()}"


def verify_password(raw: str, stored: str) -> bool:
    salt, _, expected = stored.partition("$")
    if not salt or not expected:
        return False
    digest = hashlib.pbkdf2_hmac("sha256", raw.encode("utf-8"), salt.encode("utf-8"), _ROUNDS)
    return hmac.compare_digest(digest.hex(), expected)


async def login(
    session: AsyncSession, username: str, password: str
) -> tuple[str, User] | None:
    user = (
        await session.execute(select(User).where(User.username == username))
    ).scalar_one_or_none()
    # 未知用户同样跑一遍哈希,避免存在性时序侧信道
    stored = user.password_hash if user else "0$0"
    if not verify_password(password, stored):
        return None
    token = secrets.token_hex(32)
    session.add(AuthSession(token=token, user_id=user.id, created_at=utcnow()))
    await session.commit()
    return token, user


async def user_for_token(session: AsyncSession, token: str) -> User | None:
    if not token:
        return None
    auth = (
        await session.execute(select(AuthSession).where(AuthSession.token == token))
    ).scalar_one_or_none()
    if auth is None:
        return None
    return await session.get(User, auth.user_id)


async def logout(session: AsyncSession, token: str) -> None:
    await session.execute(delete(AuthSession).where(AuthSession.token == token))
    await session.commit()
