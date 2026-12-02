"""Workspace CRUD + the get_workspace_or_404 dependency shared by nested routes."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select

from lore.api.contracts import CreateWorkspaceRequest, WorkspaceInfo, WorkspaceList
from lore.db.models import Conversation, Document, Workspace, utcnow

router = APIRouter()


async def get_workspace_or_404(wid: str, request: Request) -> Workspace:
    """Resolve the path wid to a real row, so nested routes never trust caller ids."""
    async with request.app.state.session_factory() as session:
        workspace = await session.get(Workspace, wid)
    if workspace is None:
        raise HTTPException(status_code=404, detail="workspace not found")
    return workspace


@router.get("/workspaces")
async def list_workspaces(request: Request) -> WorkspaceList:
    async with request.app.state.session_factory() as session:
        rows = (await session.execute(select(Workspace).order_by(Workspace.created_at))).scalars()
    return WorkspaceList(items=[WorkspaceInfo.model_validate(ws) for ws in rows])


@router.post("/workspaces", status_code=201)
async def create_workspace(body: CreateWorkspaceRequest, request: Request) -> WorkspaceInfo:
    workspace = Workspace(
        id=str(uuid.uuid4()), name=body.name, is_default=False, created_at=utcnow()
    )
    async with request.app.state.session_factory() as session:
        session.add(workspace)
        await session.commit()
    return WorkspaceInfo.model_validate(workspace)


@router.delete("/workspaces/{wid}", status_code=204)
async def delete_workspace(
    request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> None:
    if workspace.is_default:
        raise HTTPException(status_code=400, detail="default workspace cannot be deleted")
    async with request.app.state.session_factory() as session:
        for model in (Document, Conversation):
            count = await session.scalar(
                select(func.count()).select_from(model).where(model.workspace_id == workspace.id)
            )
            if count:
                raise HTTPException(status_code=400, detail="workspace not empty")
        row = await session.get(Workspace, workspace.id)
        await session.delete(row)
        await session.commit()
