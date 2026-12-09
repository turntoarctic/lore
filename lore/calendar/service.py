"""Calendar domain: workspace-scoped events (CRUD + range intersection)."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.api.contracts.calendar import CalendarEventCreate, CalendarEventUpdate
from lore.db.models import CalendarEvent, utcnow


def _utc_naive(dt: datetime) -> datetime:
    # SQLite DATETIME 丢时区:入库/过滤前统一成 UTC 墙钟,混合偏移量才不会比较错乱
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


async def list_events(
    session: AsyncSession,
    workspace_id: str,
    from_at: datetime | None,
    to_at: datetime | None,
) -> list[CalendarEvent]:
    """列事件,start_at 升序;给定 from/to 时按交集过滤(两端含)。

    命中条件:start_at <= to 且 (end_at or start_at) >= from。
    """
    query = select(CalendarEvent).where(CalendarEvent.workspace_id == workspace_id)
    if to_at is not None:
        query = query.where(CalendarEvent.start_at <= _utc_naive(to_at))
    if from_at is not None:
        query = query.where(
            func.coalesce(CalendarEvent.end_at, CalendarEvent.start_at)
            >= _utc_naive(from_at)
        )
    result = await session.execute(query.order_by(CalendarEvent.start_at))
    return list(result.scalars())


async def create_event(
    session: AsyncSession, workspace_id: str, data: CalendarEventCreate
) -> CalendarEvent:
    fields = data.model_dump()
    fields["start_at"] = _utc_naive(fields["start_at"])
    if fields["end_at"] is not None:
        fields["end_at"] = _utc_naive(fields["end_at"])
    event = CalendarEvent(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        created_at=utcnow(),
        **fields,
    )
    session.add(event)
    await session.commit()
    return event


async def update_event(
    session: AsyncSession, workspace_id: str, event_id: str, data: CalendarEventUpdate
) -> CalendarEvent | None:
    """部分更新:只改请求体里出现的字段;跨区/不存在返回 None。"""
    event = await session.get(CalendarEvent, event_id)
    if event is None or event.workspace_id != workspace_id:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        if field in ("start_at", "end_at") and value is not None:
            value = _utc_naive(value)
        setattr(event, field, value)
    await session.commit()
    return event


async def delete_event(
    session: AsyncSession, workspace_id: str, event_id: str
) -> bool:
    """删除事件;跨区/不存在返回 False。"""
    event = await session.get(CalendarEvent, event_id)
    if event is None or event.workspace_id != workspace_id:
        return False
    await session.delete(event)
    await session.commit()
    return True
