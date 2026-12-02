from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordRequestForm
from fastapi.responses import RedirectResponse
from jose import JWTError

from auth.oauth import oauth
from auth.schemas import RegisterRequest, Token, UserOut, RefreshRequest
from auth.security import (
    hash_password,
    verify_password,
    create_access_token,
    create_refresh_token,
    decode_token,
)
from auth.service import get_user_by_email, create_local_user, upsert_oauth_user
from utils.config import settings
from utils.deps import get_pool

router = APIRouter(prefix="/auth", tags=["auth"])


# ---------------------------------------------------------------------------
# Local email/password
# ---------------------------------------------------------------------------

@router.post("/register", response_model=UserOut, status_code=201)
async def register(body: RegisterRequest, pool=Depends(get_pool)):
    if await get_user_by_email(pool, body.email):
        raise HTTPException(status_code=400, detail="Email already registered")

    user = await create_local_user(pool, body.email, hash_password(body.password))
    return UserOut(id=user["id"], email=user["email"])


@router.post("/login", response_model=Token)
async def login(form: OAuth2PasswordRequestForm = Depends(), pool=Depends(get_pool)):
    user = await get_user_by_email(pool, form.username)

    if not user or not user["hashed_password"] or not verify_password(form.password, user["hashed_password"]):
        raise HTTPException(status_code=401, detail="Incorrect email or password")

    return Token(
        access_token=create_access_token(str(user["id"])),
        refresh_token=create_refresh_token(str(user["id"])),
    )


@router.post("/refresh", response_model=Token)
async def refresh(body: RefreshRequest):
    try:
        payload = decode_token(body.refresh_token)
        if payload.get("type") != "refresh":
            raise HTTPException(status_code=401, detail="Invalid token type")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")

    user_id = payload["sub"]
    return Token(
        access_token=create_access_token(user_id),
        refresh_token=create_refresh_token(user_id),
    )


# ---------------------------------------------------------------------------
# OAuth2 social login (Google, GitHub)
# ---------------------------------------------------------------------------

@router.get("/{provider}/login")
async def oauth_login(provider: str, request: Request):
    client = oauth.create_client(provider)
    if not client:
        raise HTTPException(status_code=404, detail="Unknown provider")

    redirect_uri = request.url_for("oauth_callback", provider=provider)
    return await client.authorize_redirect(request, redirect_uri)


@router.get("/{provider}/callback", name="oauth_callback")
async def oauth_callback(provider: str, request: Request, pool=Depends(get_pool)):
    client = oauth.create_client(provider)
    if not client:
        raise HTTPException(status_code=404, detail="Unknown provider")

    token = await client.authorize_access_token(request)

    if provider == "google":
        profile = token["userinfo"]

        if not profile.get("email_verified"):
            raise HTTPException(status_code=400, detail="Google account email not verified")

        email, provider_id = profile["email"], profile["sub"]

    elif provider == "github":
        resp = await client.get("user", token=token)
        profile = resp.json()
        provider_id = str(profile["id"])
        
        emails_resp = await client.get("user/emails", token=token)
        emails = emails_resp.json()

        email = next(
            (e["email"] for e in emails if e["primary"] and e["verified"]),
            None,
        )
    
    else:
        raise HTTPException(status_code=404, detail="Unknown provider")

    if not email:
        raise HTTPException(status_code=400, detail="Provider did not return an email")

    user = await upsert_oauth_user(pool, email=email, provider=provider, provider_id=provider_id)

    access = create_access_token(str(user["id"]))
    refresh_token = create_refresh_token(str(user["id"]))

    # Frontend nhận token qua query string rồi tự lưu (localStorage/cookie tùy kiến trúc).
    return RedirectResponse(
        f"{settings.frontend_url}/oauth-success?access_token={access}&refresh_token={refresh_token}"
    )
