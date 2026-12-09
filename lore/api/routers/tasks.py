"""Task board endpoints, scoped under /api/workspaces/{wid}:

- GET    .../tasks — board list (default: non-archived; ?archived=true: archived only)
- POST   .../tasks — create (201)
- PATCH  .../tasks/{task_id} — partial update (status/due_date/color/archive/reorder)
- DELETE .../tasks/{task_id} — remove (204)

All inherit auth + workspace ownership from get_workspace_or_404.
"""

from fastapi import APIRouter, Depends, HTTPException, Request

from lore.api.contracts import TaskCreate, TaskInfo, TaskList, TaskUpdate
from lore.api.routers.workspaces import get_workspace_or_404
from lore.db.models import Workspace
from lore.tasks import service as task_service

router = APIRouter()


@router.get("/workspaces/{wid}/tasks")
async def list_tasks(
    request: Request,
    archived: bool = False,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> TaskList:
    async with request.app.state.session_factory() as session:
        tasks = await task_service.list_tasks(session, workspace.id, archived)
    return TaskList(items=[TaskInfo.model_validate(task) for task in tasks])


@router.post("/workspaces/{wid}/tasks", status_code=201)
async def create_task(
    body: TaskCreate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> TaskInfo:
    async with request.app.state.session_factory() as session:
        task = await task_service.create_task(session, workspace.id, body)
    return TaskInfo.model_validate(task)


@router.patch("/workspaces/{wid}/tasks/{task_id}")
async def update_task(
    task_id: str,
    body: TaskUpdate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> TaskInfo:
    async with request.app.state.session_factory() as session:
        task = await task_service.update_task(session, workspace.id, task_id, body)
    if task is None:
        raise HTTPException(status_code=404, detail="task not found")
    return TaskInfo.model_validate(task)


@router.delete("/workspaces/{wid}/tasks/{task_id}", status_code=204)
async def delete_task(
    task_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await task_service.delete_task(session, workspace.id, task_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="task not found")
