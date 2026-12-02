from fastapi import APIRouter, FastAPI
from fastapi.responses import JSONResponse
from starlette.middleware.sessions import SessionMiddleware
from fastapi.middleware.cors import CORSMiddleware

from chat.router import router as chat_router
from auth.router import router as auth_router
from utils.database import lifespan_db
from utils.config import settings
from utils.errors import register_exception_handlers

app = FastAPI(title="Research Assistant API", lifespan=lifespan_db)

app.add_middleware(SessionMiddleware, secret_key=settings.session_secret_key)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

api_router = APIRouter(prefix="/api")
api_router.include_router(chat_router)
api_router.include_router(auth_router)

@api_router.get("/health")
async def health():
    return {"status": "ok"}


app.include_router(api_router)
