"""Exercise the local staging API over HTTP.

Usage:
  OPTISHIFT_STAGING_API_URL=http://127.0.0.1:8002 \
  PYTHONPATH=. ../backend/venv/bin/python scripts/local_staging_smoke.py

The default path bootstraps a disposable owner account. To reuse an existing
staging database, set both OPTISHIFT_STAGING_OWNER_EMAIL and
OPTISHIFT_STAGING_OWNER_PASSWORD; the script will log in instead.
"""

from __future__ import annotations

import os
import secrets

import httpx


def _check(response: httpx.Response, expected: int, action: str) -> None:
    if response.status_code != expected:
        raise SystemExit(f"{action} failed: HTTP {response.status_code}: {response.text[:240]}")


def main() -> None:
    base_url = os.getenv("OPTISHIFT_STAGING_API_URL", "http://127.0.0.1:8002").rstrip("/")
    allowed_origin = os.getenv("OPTISHIFT_STAGING_ALLOWED_ORIGIN", "http://localhost:5176")
    owner_email = os.getenv("OPTISHIFT_STAGING_OWNER_EMAIL")
    owner_password = os.getenv("OPTISHIFT_STAGING_OWNER_PASSWORD")

    if bool(owner_email) != bool(owner_password):
        raise SystemExit(
            "Set both OPTISHIFT_STAGING_OWNER_EMAIL and "
            "OPTISHIFT_STAGING_OWNER_PASSWORD, or set neither for a fresh database."
        )

    with httpx.Client(base_url=base_url, timeout=10.0) as client:
        _check(client.get("/health"), 200, "liveness")

        ready = client.get("/ready")
        _check(ready, 200, "readiness")
        ready_body = ready.json()
        if ready_body.get("database") != "postgresql":
            raise SystemExit(f"staging is not using PostgreSQL: {ready_body}")
        if "001_initial" not in ready_body.get("migrations", []):
            raise SystemExit(f"initial migration is missing: {ready_body}")

        unauthenticated = client.get("/api/v1/workspace")
        _check(unauthenticated, 401, "strict-auth rejection")
        if unauthenticated.headers.get("www-authenticate") != "Bearer":
            raise SystemExit("strict-auth rejection did not advertise Bearer authentication")

        preflight = client.options(
            "/api/v1/workspace",
            headers={
                "Origin": allowed_origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        _check(preflight, 200, "allowed CORS preflight")
        if preflight.headers.get("access-control-allow-origin") != allowed_origin:
            raise SystemExit("CORS did not echo the configured exact origin")

        rejected_preflight = client.options(
            "/api/v1/workspace",
            headers={
                "Origin": "https://not-allowed.example",
                "Access-Control-Request-Method": "GET",
            },
        )
        if rejected_preflight.headers.get("access-control-allow-origin"):
            raise SystemExit("CORS allowed an origin outside the configured allowlist")

        if owner_email and owner_password:
            auth = client.post(
                "/api/v1/auth/login",
                json={"email": owner_email, "password": owner_password},
            )
            _check(auth, 200, "owner login")
        else:
            owner_email = f"phase2-gate-{secrets.token_hex(6)}@example.invalid"
            owner_password = secrets.token_urlsafe(24)
            auth = client.post(
                "/api/v1/auth/bootstrap",
                json={
                    "email": owner_email,
                    "display_name": "Local Staging Gate Owner",
                    "password": owner_password,
                },
            )
            _check(auth, 201, "owner bootstrap")

        token = auth.json().get("access_token")
        if not token:
            raise SystemExit("authentication response did not contain an access token")
        workspace = client.get("/api/v1/workspace", headers={"Authorization": f"Bearer {token}"})
        _check(workspace, 200, "authenticated workspace access")

        security_headers = {
            "x-content-type-options": "nosniff",
            "x-frame-options": "DENY",
            "referrer-policy": "no-referrer",
        }
        missing = [
            name
            for name, expected in security_headers.items()
            if workspace.headers.get(name) != expected
        ]
        if missing:
            raise SystemExit(f"security headers missing or incorrect: {', '.join(missing)}")

    print("Local staging smoke passed: PostgreSQL, migration, readiness, strict auth, CORS, and headers")


if __name__ == "__main__":
    main()
