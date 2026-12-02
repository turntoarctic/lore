from pydantic import BaseModel


class LoginRequest(BaseModel):
    username: str
    password: str


class AuthUser(BaseModel):
    id: str
    username: str


class LoginResponse(BaseModel):
    token: str
    user: AuthUser
