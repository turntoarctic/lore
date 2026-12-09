from datetime import datetime

from pydantic import BaseModel, ConfigDict


class CalendarEventCreate(BaseModel):
    title: str
    all_day: bool = False
    start_at: datetime
    end_at: datetime | None = None
    notes: str | None = None
    color: str | None = None


class CalendarEventUpdate(BaseModel):
    # 全可选:PATCH 只动请求体里出现的字段(default None = 未传)。
    # NOT NULL 列不用 | None:显式传 null 被校验拒成 422,而不是
    # setattr(None) 炸 IntegrityError 变 500;可空列保留 | None 供清空。
    title: str = None
    notes: str | None = None
    color: str | None = None
    all_day: bool = None
    start_at: datetime = None
    end_at: datetime | None = None


class CalendarEventInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    notes: str | None
    color: str | None
    all_day: bool
    start_at: datetime
    end_at: datetime | None
    created_at: datetime


class CalendarEventList(BaseModel):
    items: list[CalendarEventInfo]
