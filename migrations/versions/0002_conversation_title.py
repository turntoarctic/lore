"""conversations.title (session list rows show it; first user message)

Revision ID: 0002_conversation_title
Revises: 0001_initial
Create Date: 2026-12-09

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0002_conversation_title"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("conversations", sa.Column("title", sa.String(length=256), nullable=True))


def downgrade() -> None:
    op.drop_column("conversations", "title")
