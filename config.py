import os
from dotenv import load_dotenv

load_dotenv()


class Settings:
    SECRET_KEY: str = os.getenv("SECRET_KEY", "dev-secret-key-change-in-production")
    APP_HOST: str = os.getenv("APP_HOST", "0.0.0.0")
    APP_PORT: int = int(os.getenv("APP_PORT", "8090"))

    # AIS PostgreSQL DB
    AIS_DB_HOST: str = os.getenv("AIS_DB_HOST", "192.168.0.21")
    AIS_DB_PORT: int = int(os.getenv("AIS_DB_PORT", "5432"))
    AIS_DB_NAME: str = os.getenv("AIS_DB_NAME", "ais_database")
    AIS_DB_USER: str = os.getenv("AIS_DB_USER", "ais_user")
    AIS_DB_PASSWORD: str = os.getenv("AIS_DB_PASSWORD", "ais_password")
    AIS_DB_TABLE: str = os.getenv("AIS_DB_TABLE", "ais_data")

    # SQLite local DB
    LOCAL_DB_PATH: str = os.getenv("LOCAL_DB_PATH", "maritime_platform.db")


settings = Settings()
