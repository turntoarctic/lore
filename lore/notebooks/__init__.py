"""笔记本(收藏夹)域:workspace-scoped notebooks + 收纳记录。"""

from lore.notebooks.service import (
    add_record,
    create_notebook,
    delete_notebook,
    delete_record,
    list_notebooks,
    list_records,
    update_notebook,
)

__all__ = [
    "add_record",
    "create_notebook",
    "delete_notebook",
    "delete_record",
    "list_notebooks",
    "list_records",
    "update_notebook",
]
