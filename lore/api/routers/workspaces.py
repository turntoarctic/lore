"""Workspace CRUD + the auth-scoped dependency shared by nested routes.

Ownership model: the built-in default workspace (user_id NULL) is a shared
fallback every authenticated user can see and use; personal workspaces are
private to their owner. get_workspace_or_404 chains get_current_user, so
every nested route (documents/chat/research/conversations) 401s without a
valid token and 404s on foreign workspaces without leaking existence.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, or_, select

from lore.api.contracts import CreateWorkspaceRequest, WorkspaceInfo, WorkspaceList
from lore.api.routers.auth import get_current_user
from lore.db.models import Conversation, Document, User, Workspace, utcnow

router = APIRouter()


async def get_workspace_or_404(
    wid: str, request: Request, user: User = Depends(get_current_user)
) -> Workspace:
    """Resolve the path wid to a row the caller may touch, so nested routes
    never trust caller ids. Foreign/missing rows both 404 (no existence leak)."""
    async with request.app.state.session_factory() as session:
        workspace = await session.get(Workspace, wid)
    if workspace is None or not (workspace.user_id is None or workspace.user_id == user.id):
        raise HTTPException(status_code=404, detail="workspace not found")
    return workspace


@router.get("/workspaces")
async def list_workspaces(
    request: Request, user: User = Depends(get_current_user)
) -> WorkspaceList:
    async with request.app.state.session_factory() as session:
        rows = (
            await session.execute(
                select(Workspace)
                .where(or_(Workspace.user_id == user.id, Workspace.user_id.is_(None)))
                .order_by(Workspace.created_at)
            )
        ).scalars()
    return WorkspaceList(items=[WorkspaceInfo.model_validate(ws) for ws in rows])


@router.post("/workspaces", status_code=201)
async def create_workspace(
    body: CreateWorkspaceRequest, request: Request, user: User = Depends(get_current_user)
) -> WorkspaceInfo:
    workspace = Workspace(
        id=str(uuid.uuid4()),
        name=body.name,
        user_id=user.id,
        is_default=False,
        created_at=utcnow(),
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
