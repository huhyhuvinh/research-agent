from urllib.parse import quote_plus
from dotenv import load_dotenv
from pydantic_settings import BaseSettings

load_dotenv()


class Settings(BaseSettings):
    # Database
    postgres_uri: str = ""

    # JWT
    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7

    # Session (required by Authlib during the OAuth2 redirect flow)
    session_secret_key: str

    # OAuth2 providers
    google_client_id: str = ""
    google_client_secret: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""

    # Where to redirect the browser after a successful OAuth2 login
    frontend_url: str = "http://localhost:5173"

    class Config:
        env_prefix = ""
        case_sensitive = False


settings = Settings()
