"""笔记本(收藏夹)endpoints, scoped under /api/workspaces/{wid}:

- GET    .../notebooks — list
- POST   .../notebooks — create (201)
- PATCH  .../notebooks/{nid} — partial update (name/color)
- DELETE .../notebooks/{nid} — remove, cascades its records (204)
- GET|POST .../notebooks/{nid}/records — list / add (201)
- DELETE .../notebooks/{nid}/records/{rid} — remove record (204)

Record routes resolve the notebook by (workspace_id, notebook_id) first —
not found → 404. All inherit auth + workspace ownership from get_workspace_or_404.
"""

from fastapi import APIRouter, Depends, HTTPException, Request

from lore.api.contracts import (
    NotebookCreate,
    NotebookInfo,
    NotebookList,
    NotebookRecordInfo,
    NotebookRecordList,
    NotebookUpdate,
    RecordCreate,
)
from lore.api.routers.workspaces import get_workspace_or_404
from lore.db.models import Workspace
from lore.notebooks import service as notebook_service

router = APIRouter()


@router.get("/workspaces/{wid}/notebooks")
async def list_notebooks(
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> NotebookList:
    async with request.app.state.session_factory() as session:
        notebooks = await notebook_service.list_notebooks(session, workspace.id)
    return NotebookList(items=[NotebookInfo.model_validate(n) for n in notebooks])


@router.post("/workspaces/{wid}/notebooks", status_code=201)
async def create_notebook(
    body: NotebookCreate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> NotebookInfo:
    async with request.app.state.session_factory() as session:
        notebook = await notebook_service.create_notebook(session, workspace.id, body)
    return NotebookInfo.model_validate(notebook)


@router.patch("/workspaces/{wid}/notebooks/{notebook_id}")
async def update_notebook(
    notebook_id: str,
    body: NotebookUpdate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> NotebookInfo:
    async with request.app.state.session_factory() as session:
        notebook = await notebook_service.update_notebook(
            session, workspace.id, notebook_id, body
        )
    if notebook is None:
        raise HTTPException(status_code=404, detail="notebook not found")
    return NotebookInfo.model_validate(notebook)


@router.delete("/workspaces/{wid}/notebooks/{notebook_id}", status_code=204)
async def delete_notebook(
    notebook_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await notebook_service.delete_notebook(
            session, workspace.id, notebook_id
        )
    if not deleted:
        raise HTTPException(status_code=404, detail="notebook not found")


@router.get("/workspaces/{wid}/notebooks/{notebook_id}/records")
async def list_records(
    notebook_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> NotebookRecordList:
    async with request.app.state.session_factory() as session:
        records = await notebook_service.list_records(session, workspace.id, notebook_id)
    if records is None:
        raise HTTPException(status_code=404, detail="notebook not found")
    return NotebookRecordList(
        items=[NotebookRecordInfo.model_validate(r) for r in records]
    )


@router.post("/workspaces/{wid}/notebooks/{notebook_id}/records", status_code=201)
async def add_record(
    notebook_id: str,
    body: RecordCreate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> NotebookRecordInfo:
    async with request.app.state.session_factory() as session:
        record = await notebook_service.add_record(
            session, workspace.id, notebook_id, body
        )
    if record is None:
        raise HTTPException(status_code=404, detail="notebook not found")
    return NotebookRecordInfo.model_validate(record)


@router.delete(
    "/workspaces/{wid}/notebooks/{notebook_id}/records/{record_id}", status_code=204
)
async def delete_record(
    notebook_id: str,
    record_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await notebook_service.delete_record(
            session, workspace.id, notebook_id, record_id
        )
    if not deleted:
        raise HTTPException(status_code=404, detail="record not found")
