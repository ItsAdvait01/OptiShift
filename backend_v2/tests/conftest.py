import os
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit, urlunsplit
from uuid import uuid4

import psycopg
from psycopg import sql
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def database_path(tmp_path: Path) -> Iterator[Path | str]:
    """Provide isolated SQLite files or PostgreSQL schemas per test."""
    app_url = os.getenv("OPTISHIFT_TEST_DATABASE_URL")
    if not app_url:
        yield tmp_path / "optishift-test.sqlite3"
        return

    admin_url = os.getenv("OPTISHIFT_TEST_DATABASE_ADMIN_URL", app_url)
    schema = f"test_{uuid4().hex}"
    app_user = unquote(urlsplit(app_url).username or "")
    with psycopg.connect(admin_url) as connection:
        connection.execute(sql.SQL("CREATE SCHEMA {} ").format(sql.Identifier(schema)))
        connection.execute(
            sql.SQL("GRANT USAGE, CREATE ON SCHEMA {} TO {} ").format(
                sql.Identifier(schema), sql.Identifier(app_user)
            )
        )

    parsed = urlsplit(app_url)
    query = parse_qsl(parsed.query, keep_blank_values=True)
    query.append(("options", f"-csearch_path={schema},public"))
    test_url = urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlencode(query), parsed.fragment)
    )
    try:
        yield test_url
    finally:
        with psycopg.connect(admin_url) as connection:
            connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


@pytest.fixture
def client(database_path: Path) -> Iterator[TestClient]:
    settings = Settings(
        database_path=database_path,
        cors_origins=("http://localhost:5176",),
        default_workspace_name="OptiShift Test Workspace",
        default_workspace_location="Mumbai",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
    )
    app = create_app(settings)
    with TestClient(app) as test_client:
        yield test_client
