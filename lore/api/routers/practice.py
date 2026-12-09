"""练习域(题库)endpoints, scoped under /api/workspaces/{wid}:

- POST   .../practice/generate — generate questions from a document (502 on parse/provider failure)
- GET    .../practice/questions?due= — list (?due=true = only due)
- POST   .../practice/questions/{qid}/attempt — record a graded attempt
- DELETE .../practice/questions/{qid} — remove, cascades its attempts (204)
- GET    .../practice/summary — {total, due, mistakes}

All inherit auth + workspace ownership from get_workspace_or_404.
"""

from fastapi import APIRouter, Depends, HTTPException, Request

from lore.api.contracts import (
    AttemptCreate,
    AttemptInfo,
    GenerateRequest,
    PracticeSummary,
    QuestionList,
)
from lore.api.routers.workspaces import get_workspace_or_404
from lore.db.models import Workspace
from lore.practice import service as practice_service

router = APIRouter()


@router.post("/workspaces/{wid}/practice/generate")
async def generate_questions(
    body: GenerateRequest,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> QuestionList:
    async with request.app.state.session_factory() as session:
        try:
            questions = await practice_service.generate_questions(
                session,
                request.app.state.provider,
                workspace.id,
                body.doc_id,
                body.count,
            )
        except practice_service.GenerationError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
    if questions is None:
        raise HTTPException(status_code=404, detail="document not found")
    return QuestionList(items=[practice_service.question_info(q) for q in questions])


@router.get("/workspaces/{wid}/practice/questions")
async def list_questions(
    request: Request,
    due: bool = False,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> QuestionList:
    async with request.app.state.session_factory() as session:
        questions = await practice_service.list_questions(
            session, workspace.id, due_only=due
        )
    return QuestionList(items=[practice_service.question_info(q) for q in questions])


@router.post("/workspaces/{wid}/practice/questions/{question_id}/attempt")
async def record_attempt(
    question_id: str,
    body: AttemptCreate,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> AttemptInfo:
    async with request.app.state.session_factory() as session:
        attempt = await practice_service.record_attempt(
            session, workspace.id, question_id, body.grade
        )
    if attempt is None:
        raise HTTPException(status_code=404, detail="question not found")
    return AttemptInfo.model_validate(attempt)


@router.delete("/workspaces/{wid}/practice/questions/{question_id}", status_code=204)
async def delete_question(
    question_id: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await practice_service.delete_question(
            session, workspace.id, question_id
        )
    if not deleted:
        raise HTTPException(status_code=404, detail="question not found")


@router.get("/workspaces/{wid}/practice/summary")
async def summary(
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> PracticeSummary:
    async with request.app.state.session_factory() as session:
        counts = await practice_service.summary(session, workspace.id)
    return PracticeSummary(**counts)
