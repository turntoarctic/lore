"""练习域 contracts:题库生成 + SRS-lite 复习。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class GenerateRequest(BaseModel):
    doc_id: str
    count: int = Field(default=5, ge=1, le=10)


class AttemptCreate(BaseModel):
    grade: Literal["again", "hard", "good", "easy"]


class QuestionInfo(BaseModel):
    # options 服务侧解析(DB 存 JSON 字符串,解析失败/NULL → None),故显式构造
    id: str
    doc_id: str | None
    question: str
    options: list[str] | None
    answer: str
    explanation: str | None
    kind: str
    interval_days: int
    next_due: datetime | None
    created_at: datetime


class QuestionList(BaseModel):
    items: list[QuestionInfo]


class AttemptInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    question_id: str
    grade: str
    created_at: datetime


class PracticeSummary(BaseModel):
    total: int
    due: int
    mistakes: int
    mistake_ids: list[str] = []
