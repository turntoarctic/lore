"""Task board domain: workspace-scoped kanban cards (CRUD + archive)."""

import uuid

from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.api.contracts.tasks import TaskCreate, TaskUpdate
from lore.db.models import Task, utcnow

# 看板列序:todo < doing < done(未知值落 todo 桶)
_STATUS_RANK = case((Task.status == "doing", 1), (Task.status == "done", 2), else_=0)


async def list_tasks(
    session: AsyncSession, workspace_id: str, archived: bool = False
) -> list[Task]:
    """列任务:默认仅未归档,archived=True 仅归档(过滤而非并集)。

    排序:status 列序 → position 升序 → created_at 升序。
    """
    result = await session.execute(
        select(Task)
        .where(Task.workspace_id == workspace_id, Task.archived == archived)
        .order_by(_STATUS_RANK, Task.position, Task.created_at)
    )
    return list(result.scalars())


async def create_task(
    session: AsyncSession, workspace_id: str, data: TaskCreate
) -> Task:
    task = Task(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        created_at=utcnow(),
        **data.model_dump(),
    )
    session.add(task)
    await session.commit()
    return task


async def update_task(
    session: AsyncSession, workspace_id: str, task_id: str, data: TaskUpdate
) -> Task | None:
    """部分更新:只改请求体里出现的字段;跨区/不存在返回 None。"""
    task = await session.get(Task, task_id)
    if task is None or task.workspace_id != workspace_id:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(task, field, value)
    await session.commit()
    return task


async def delete_task(
    session: AsyncSession, workspace_id: str, task_id: str
) -> bool:
    """删除任务;跨区/不存在返回 False。"""
    task = await session.get(Task, task_id)
    if task is None or task.workspace_id != workspace_id:
        return False
    await session.delete(task)
    await session.commit()
    return True
