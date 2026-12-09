"""Thin HTTP layer: routers (endpoints) + contracts (request/response schemas).

Domains (chat/, knowledge/, research/) hold the logic; this package only
adapts it to HTTP. Add an endpoint = add/extend a file in routers/, its
schema in contracts/.
"""

from fastapi import APIRouter

from lore.api.routers import (
    auth,
    calendar,
    chat,
    documents,
    health,
    notebooks,
    practice,
    research,
    tasks,
    workspaces,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(workspaces.router)
api_router.include_router(chat.router)
api_router.include_router(documents.router)
api_router.include_router(research.router)
api_router.include_router(tasks.router)
api_router.include_router(calendar.router)
api_router.include_router(notebooks.router)
api_router.include_router(practice.router)
api_router.include_router(auth.router)
