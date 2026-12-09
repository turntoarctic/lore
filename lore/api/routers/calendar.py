"""Calendar endpoints, scoped under /api/workspaces/{wid}:

- GET    .../calendar/events?from=&to= — list (ISO datetime range, both ends
  inclusive; absent = all), ascending by start_at
- POST   .../calendar/events — create (201)
- PATCH  .../calendar/events/{event_id} — partial update
- DELETE .../calendar/events/{event_id} — remove (204)

All inherit auth + workspace ownership from get_workspace_or_404.
"""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from lore.api.contracts import (
    CalendarEventCreate,
    CalendarEventInfo,
    CalendarEventList,
    CalendarEventUpdate,
)
from lore.api.routers.workspaces import get_workspace_or_404
from lore.calendar import service as calendar_service
from lore.db.models import Workspace

router = APIRouter()


@router.get("/workspaces/{wid}/calendar/events")
async def list_events(
    request: Request,
    from_at: datetime | None = Query(default=None, alias="from"),
    to_at: datetime | None = Query(default=None, alias="to"),
    workspace: Workspace = Depends(get_workspace_or_404),
) -> CalendarEventList:
    async with request.app.state.session_factory() as session:
        events = await calendar_service.list_events(
            session, workspace.id, from_at, to_at
        )
    return CalendarEventList(items=[CalendarEventInfo.model_validate(e) for e in events])


@router.post("/workspaces/{wid}/calendar/events", status_code=201)
async def create_event(
    body: CalendarEventCreate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> CalendarEventInfo:
    async with request.app.state.session_factory() as session:
        event = await calendar_service.create_event(session, workspace.id, body)
    return CalendarEventInfo.model_validate(event)


@router.patch("/workspaces/{wid}/calendar/events/{event_id}")
async def update_event(
    event_id: str,
    body: CalendarEventUpdate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> CalendarEventInfo:
    async with request.app.state.session_factory() as session:
        event = await calendar_service.update_event(
            session, workspace.id, event_id, body
        )
    if event is None:
        raise HTTPException(status_code=404, detail="event not found")
    return CalendarEventInfo.model_validate(event)


@router.delete("/workspaces/{wid}/calendar/events/{event_id}", status_code=204)
async def delete_event(
    event_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await calendar_service.delete_event(session, workspace.id, event_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="event not found")
