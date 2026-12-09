"""Document upload/list/delete endpoints, scoped under /api/workspaces/{wid}."""

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile

from lore.api.contracts import DocumentInfo, DocumentList, UploadResponse
from lore.api.routers.workspaces import get_workspace_or_404
from lore.db.models import Workspace
from lore.knowledge import service as knowledge_service

router = APIRouter()


@router.post("/workspaces/{wid}/documents", status_code=201)
async def upload_document(
    file: UploadFile,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> UploadResponse:
    raw = await file.read()
    content = raw.decode("utf-8", errors="replace")
    app = request.app
    async with app.state.session_factory() as session:
        doc = await knowledge_service.upload_document(
            session,
            store=app.state.store,
            embedder=app.state.embedder,
            settings=app.state.settings,
            workspace_id=workspace.id,
            filename=file.filename or "upload.txt",
            content=content,
        )
    return UploadResponse(id=doc.id, filename=doc.filename, chunk_count=doc.chunk_count)


@router.get("/workspaces/{wid}/documents")
async def list_documents(
    request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> DocumentList:
    async with request.app.state.session_factory() as session:
        docs = await knowledge_service.list_documents(session, workspace.id)
    return DocumentList(items=[DocumentInfo.model_validate(doc) for doc in docs])


@router.delete("/workspaces/{wid}/documents/{doc_id}", status_code=204)
async def delete_document(
    doc_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    app = request.app
    async with app.state.session_factory() as session:
        deleted = await knowledge_service.delete_document(
            session, store=app.state.store, doc_id=doc_id, workspace_id=workspace.id
        )
    if not deleted:
        raise HTTPException(status_code=404, detail="document not found")
