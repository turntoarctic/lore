"""练习域服务:LLM 出题(单轮)+ SRS-lite 复习调度。"""

import json
import uuid
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.api.contracts.practice import QuestionInfo
from lore.core.llm import LLMProvider
from lore.db.models import Attempt, Document, Question, utcnow

# 内容截断:出题上下文上限,控制 token 用量
CONTENT_LIMIT = 6000


class GenerationError(Exception):
    """LLM 输出解析不出题目数组(或 provider 调用失败)。"""


def next_due_for(grade: str, interval_days: int, now: datetime) -> tuple[int, datetime]:
    """SRS-lite 四档调度;纯函数(now 注入,便于测试)。"""
    if grade == "again":
        return 0, now
    if grade == "hard":
        interval = max(1, interval_days)
    elif grade == "good":
        interval = interval_days + 1
    else:  # easy
        interval = max(2, interval_days * 2)
    return interval, now + timedelta(days=interval)


def _strip_fence(text: str) -> str:
    """剥掉 ```json ... ``` 围栏,取围栏内的正文。"""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        first_line_break = cleaned.find("\n")
        if first_line_break != -1:
            cleaned = cleaned[first_line_break + 1 :]
        cleaned = cleaned.rstrip()
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
    return cleaned.strip()


def _validate_question(item: object) -> None:
    """校验单个题目元素;任何不合格 → GenerationError(整包拒绝,不入库半成品)。"""
    if not isinstance(item, dict):
        raise GenerationError(f"题目元素不是对象: {str(item)[:200]}")
    if not (isinstance(item.get("question"), str) and item["question"].strip()):
        raise GenerationError("question 缺失或非字符串")
    if not isinstance(item.get("answer"), str):
        raise GenerationError("answer 缺失或非字符串")
    if not isinstance(item.get("explanation"), (str, type(None))):
        raise GenerationError("explanation 必须是字符串或 null")
    options = item.get("options")
    if options and not (
        isinstance(options, list) and all(isinstance(o, str) for o in options)
    ):
        raise GenerationError("options 必须是字符串数组")


def _parse_questions(text: str) -> list[dict]:
    try:
        data = json.loads(_strip_fence(text))
    except ValueError as exc:
        raise GenerationError(f"LLM 输出不是合法 JSON: {text[:200]}") from exc
    if not isinstance(data, list):
        raise GenerationError(f"LLM 输出不是 JSON 数组: {text[:200]}")
    for item in data:
        _validate_question(item)
    return data


async def generate_questions(
    session: AsyncSession,
    provider: LLMProvider,
    workspace_id: str,
    doc_id: str,
    count: int = 5,
) -> list[Question] | None:
    """取文档内容(截 6000 字)单轮出题;成功才入库。文档跨区/不存在 → None。"""
    doc = await session.get(Document, doc_id)
    if doc is None or doc.workspace_id != workspace_id:
        return None

    text_parts: list[str] = []
    # prompt 里含 JSON 示例的花括号,不能走 .format 模板,直接拼接
    user_content = (
        "你是考研出题助手。基于给定材料生成练习题,"
        "只输出一个 JSON 数组,不要输出任何其他文字。"
        '数组元素形如 {"question": str, "options": [str, ...] | null, '
        '"answer": str, "explanation": str};'
        "options 为选择题选项,简答题为 null。"
        f"\n\n材料:\n{doc.content[:CONTENT_LIMIT]}\n\n请生成 {count} 道题。"
    )
    try:
        async for event in provider.stream_completion(
            system="你是出题助手,只输出 JSON。",
            messages=[{"role": "user", "content": user_content}],
            tools=[],
        ):
            if event.get("type") == "text_delta":
                text_parts.append(event["text"])
    except Exception as exc:  # provider 故障与解析失败同走 502 路径
        raise GenerationError("provider call failed") from exc

    items = _parse_questions("".join(text_parts))
    # 同批题目各给微小时间偏移:新题在前保持 provider 输出顺序,排序确定
    now = utcnow()
    questions = [
        Question(
            id=str(uuid.uuid4()),
            workspace_id=workspace_id,
            doc_id=doc_id,
            question=item["question"],
            options=json.dumps(item["options"], ensure_ascii=False)
            if item.get("options")
            else None,
            answer=item["answer"],
            explanation=item.get("explanation"),
            kind="qa",
            interval_days=0,
            next_due=None,
            created_at=now - timedelta(microseconds=i),
        )
        for i, item in enumerate(items[:count])
    ]
    session.add_all(questions)
    await session.commit()
    return questions


async def list_questions(
    session: AsyncSession, workspace_id: str, due_only: bool = False
) -> list[Question]:
    """题目列表,最新在前;due_only 只留下次复习时间已到(或从未排期)的题。"""
    stmt = select(Question).where(Question.workspace_id == workspace_id)
    if due_only:
        stmt = stmt.where(
            (Question.next_due.is_(None)) | (Question.next_due <= utcnow())
        )
    result = await session.execute(stmt.order_by(Question.created_at.desc()))
    return list(result.scalars())


async def record_attempt(
    session: AsyncSession, workspace_id: str, question_id: str, grade: str
) -> Attempt | None:
    """记录一次作答并按 SRS-lite 推进该题调度;题目跨区/不存在 → None。"""
    question = await session.get(Question, question_id)
    if question is None or question.workspace_id != workspace_id:
        return None
    now = utcnow()
    attempt = Attempt(
        id=str(uuid.uuid4()),
        question_id=question_id,
        workspace_id=workspace_id,
        grade=grade,
        created_at=now,
    )
    question.interval_days, question.next_due = next_due_for(
        grade, question.interval_days, now
    )
    session.add(attempt)
    await session.commit()
    return attempt


async def summary(session: AsyncSession, workspace_id: str) -> dict[str, object]:
    """{total, due, mistakes, mistake_ids};mistakes = 最新一次作答为 again 的题目数,
    mistake_ids 给出这些题的 id(前端错题列表直接过滤)。"""
    total = len(await list_questions(session, workspace_id))
    due = len(await list_questions(session, workspace_id, due_only=True))
    result = await session.execute(
        select(Attempt)
        .where(Attempt.workspace_id == workspace_id)
        .order_by(Attempt.created_at)
    )
    latest: dict[str, str] = {}
    for attempt in result.scalars():
        latest[attempt.question_id] = attempt.grade
    mistake_ids = [qid for qid, grade in latest.items() if grade == "again"]
    return {"total": total, "due": due, "mistakes": len(mistake_ids), "mistake_ids": mistake_ids}


async def delete_question(
    session: AsyncSession, workspace_id: str, question_id: str
) -> bool:
    """删题并级联删其作答记录(FK 未声明 ondelete,显式删子行);跨区/不存在 → False。"""
    question = await session.get(Question, question_id)
    if question is None or question.workspace_id != workspace_id:
        return False
    await session.execute(delete(Attempt).where(Attempt.question_id == question_id))
    await session.delete(question)
    await session.commit()
    return True


def question_info(q: Question) -> QuestionInfo:
    """ORM → 契约;options 从 JSON 字符串解析,失败/NULL → None。"""
    options = None
    if q.options:
        try:
            parsed = json.loads(q.options)
            options = parsed if isinstance(parsed, list) else None
        except ValueError:
            options = None
    return QuestionInfo(
        id=q.id,
        doc_id=q.doc_id,
        question=q.question,
        options=options,
        answer=q.answer,
        explanation=q.explanation,
        kind=q.kind,
        interval_days=q.interval_days,
        next_due=q.next_due,
        created_at=q.created_at,
    )
