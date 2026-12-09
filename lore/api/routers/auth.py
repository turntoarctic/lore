"""Auth endpoints: register (closed), login, logout, me."""

from fastapi import APIRouter, HTTPException, Request

from lore.api.contracts import AuthUser, LoginRequest, LoginResponse
from lore.auth import service as auth_service

router = APIRouter()


def _bearer_token(request: Request) -> str:
    header = request.headers.get("authorization", "")
    return header[7:].strip() if header.lower().startswith("bearer ") else ""


@router.post("/auth/register")
async def register(payload: LoginRequest) -> None:
    raise HTTPException(status_code=403, detail="registration not open yet")


@router.post("/auth/login")
async def login(payload: LoginRequest, request: Request) -> LoginResponse:
    async with request.app.state.session_factory() as session:
        result = await auth_service.login(session, payload.username, payload.password)
    if result is None:
        raise HTTPException(status_code=401, detail="invalid credentials")
    token, user = result
    return LoginResponse(token=token, user=AuthUser(id=user.id, username=user.username))


@router.post("/auth/logout", status_code=204)
async def logout(request: Request) -> None:
    token = _bearer_token(request)
    async with request.app.state.session_factory() as session:
        if await auth_service.user_for_token(session, token) is None:
            raise HTTPException(status_code=401, detail="not authenticated")
        await auth_service.logout(session, token)


@router.get("/auth/me")
async def me(request: Request) -> AuthUser:
    async with request.app.state.session_factory() as session:
        user = await auth_service.user_for_token(session, _bearer_token(request))
    if user is None:
        raise HTTPException(status_code=401, detail="not authenticated")
    return AuthUser(id=user.id, username=user.username)
