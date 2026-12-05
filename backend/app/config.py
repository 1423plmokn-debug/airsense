"""Backend configuration loaded from the repository root .env file."""

from __future__ import annotations

from pathlib import Path
from dotenv import load_dotenv
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
ROOT_ENV_FILE = PROJECT_ROOT / ".env"

# Load root .env into environment if present without overriding explicit env vars.
if ROOT_ENV_FILE.exists():
    load_dotenv(ROOT_ENV_FILE, override=False)


class Settings(BaseSettings):
    """Application settings sourced from environment variables and root .env."""

    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    sqlite_db_path: str = Field(default="backend/data/airsense.db")
    serial_port: str = Field(default="")
    serial_baud_rate: int = Field(default=115200, ge=300, le=4000000)
    gemini_model: str = Field(default="gemini-3.5-flash-lite")
    ai_daily_limit: int = Field(default=50, ge=0)
    gemini_api_key: str = Field(default="", repr=False)

    @property
    def resolved_db_path(self) -> Path:
        """Resolve relative SQLite DB paths against the repository root."""
        path = Path(self.sqlite_db_path)
        if not path.is_absolute():
            path = PROJECT_ROOT / path
        return path

    @property
    def gemini_key_configured(self) -> bool:
        """Return whether a non-empty Gemini API key is configured without exposing it."""
        return bool(self.gemini_api_key and self.gemini_api_key.strip())


def get_settings() -> Settings:
    """Create a fresh Settings instance from the current environment."""
    return Settings()
