from fastapi import APIRouter

from lore import VERSION

router = APIRouter()


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "version": VERSION}
