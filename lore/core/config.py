"""Application settings loaded from LORE_-prefixed environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="LORE_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    anthropic_api_key: str = ""
    llm_model: str = "claude-opus-5-5"
    embedding_provider: Literal["hashing", "openai_compatible"] = "hashing"
    embedding_base_url: str = ""
    embedding_model: str = ""
    embedding_api_key: str = ""
    vector_top_k: int = 4
    chunk_size: int = 800
    chunk_overlap: int = 100
    database_url: str = "sqlite+aiosqlite:///./lore.db"
    max_agent_iterations: int = 8
    # 内置默认账户(启动播种用);两者都非空才播种,代码不携带默认值。
    default_username: str = ""
    default_password: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
