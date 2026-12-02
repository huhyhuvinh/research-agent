from fastapi import Request, Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError

from auth.security import decode_token


oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


def get_graph(request: Request):
    return request.app.state.graph


def get_pool(request: Request):
    return request.app.state.pool


async def get_current_user(request: Request, token: str = Depends(oauth2_scheme)) -> dict:
    try:
        payload = decode_token(token)
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user_id = payload.get("sub")
    except JWTError:
        raise HTTPException(status_code=401, detail="Could not validate credentials")

    pool = request.app.state.pool
    async with pool.connection() as conn:
        cur = await conn.execute(
            "SELECT id, email FROM users WHERE id= %s", (user_id,)
        )
        row = await cur.fetchone()

    if not row:
        raise HTTPException(status_code=401, detail="User not found")

    return row
