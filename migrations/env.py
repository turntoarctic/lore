"""Alembic 迁移环境:URL 来自 LORE_ 前缀配置,元数据来自 lore.db.models。

运行(仓库根):
    uv run alembic revision --autogenerate -m "..."
    uv run alembic upgrade head
旧库(由 create_all 建出、无 alembic_version 表)先登记当前 schema:
    uv run alembic stamp head
"""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from lore.core.config import get_settings
from lore.db import models  # noqa: F401  (把表注册进 Base.metadata)
from lore.db.base import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# pydantic-settings 负责读 LORE_ 环境变量与仓库根 .env,单一事实来源
config.set_main_option("sqlalchemy.url", get_settings().database_url)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Offline 模式:只产 SQL,不连库。"""
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """aiosqlite 是异步驱动,用 async engine 跑在线迁移。"""
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
