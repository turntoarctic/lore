"""笔记本(收藏夹)域:workspace-scoped notebooks + 收纳记录(records)。"""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.api.contracts.notebooks import NotebookCreate, NotebookUpdate, RecordCreate
from lore.db.models import Notebook, NotebookRecord, utcnow


async def list_notebooks(session: AsyncSession, workspace_id: str) -> list[Notebook]:
    result = await session.execute(
        select(Notebook)
        .where(Notebook.workspace_id == workspace_id)
        .order_by(Notebook.created_at)
    )
    return list(result.scalars())


async def create_notebook(
    session: AsyncSession, workspace_id: str, data: NotebookCreate
) -> Notebook:
    notebook = Notebook(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        created_at=utcnow(),
        **data.model_dump(),
    )
    session.add(notebook)
    await session.commit()
    return notebook


async def update_notebook(
    session: AsyncSession, workspace_id: str, notebook_id: str, data: NotebookUpdate
) -> Notebook | None:
    """部分更新:只改请求体里出现的字段;跨区/不存在返回 None。"""
    notebook = await session.get(Notebook, notebook_id)
    if notebook is None or notebook.workspace_id != workspace_id:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(notebook, field, value)
    await session.commit()
    return notebook


async def delete_notebook(
    session: AsyncSession, workspace_id: str, notebook_id: str
) -> bool:
    """删除笔记本并级联删其 records(先删子行,不依赖 DB 级联);跨区/不存在返回 False。"""
    notebook = await session.get(Notebook, notebook_id)
    if notebook is None or notebook.workspace_id != workspace_id:
        return False
    # FK 未声明 ondelete,SQLite 也不会级联 → 显式删子行
    await session.execute(
        delete(NotebookRecord).where(NotebookRecord.notebook_id == notebook_id)
    )
    await session.delete(notebook)
    await session.commit()
    return True


# --- records:一切路由前先按 (workspace_id, notebook_id) 解析笔记本 ---


async def _get_scoped_notebook(
    session: AsyncSession, workspace_id: str, notebook_id: str
) -> Notebook | None:
    notebook = await session.get(Notebook, notebook_id)
    if notebook is None or notebook.workspace_id != workspace_id:
        return None
    return notebook


async def add_record(
    session: AsyncSession, workspace_id: str, notebook_id: str, data: RecordCreate
) -> NotebookRecord | None:
    """往笔记本收纳一条记录;笔记本跨区/不存在返回 None。"""
    if await _get_scoped_notebook(session, workspace_id, notebook_id) is None:
        return None
    record = NotebookRecord(
        id=str(uuid.uuid4()),
        notebook_id=notebook_id,
        workspace_id=workspace_id,
        created_at=utcnow(),
        **data.model_dump(),
    )
    session.add(record)
    await session.commit()
    return record


async def list_records(
    session: AsyncSession, workspace_id: str, notebook_id: str
) -> list[NotebookRecord] | None:
    """列记录(按 created_at 升序);笔记本跨区/不存在返回 None。"""
    if await _get_scoped_notebook(session, workspace_id, notebook_id) is None:
        return None
    result = await session.execute(
        select(NotebookRecord)
        .where(NotebookRecord.notebook_id == notebook_id)
        .order_by(NotebookRecord.created_at)
    )
    return list(result.scalars())


async def delete_record(
    session: AsyncSession, workspace_id: str, notebook_id: str, record_id: str
) -> bool:
    """删记录,按 (workspace_id, notebook_id, record_id) 三元组定位;否则 False。"""
    if await _get_scoped_notebook(session, workspace_id, notebook_id) is None:
        return False
    result = await session.execute(
        delete(NotebookRecord).where(
            NotebookRecord.id == record_id,
            NotebookRecord.workspace_id == workspace_id,
            NotebookRecord.notebook_id == notebook_id,
        )
    )
    await session.commit()
    return result.rowcount > 0
