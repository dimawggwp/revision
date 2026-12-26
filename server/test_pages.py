"""Start an isolated API in Pages mode and check the browser session contract."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class Pages(unittest.TestCase):
    def test_pages_session(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(
                [sys.executable, str(Path(__file__).resolve())],
                check=True,
                timeout=60,
                env=dict(
                    os.environ,
                    DB_MODE="local",
                    DATA_DIR=directory,
                    PUBLIC_ORIGIN="https://student.github.io",
                    PYTHON_DOTENV_DISABLED="1",
                ),
            )


def check_session():
    from fastapi.testclient import TestClient
    import main

    origin = os.environ["PUBLIC_ORIGIN"]
    headers = {"Origin": origin, "X-Revision": "1", "Sec-Fetch-Site": "cross-site"}
    with TestClient(main.app, headers=headers) as client:
        preflight = {
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,x-revision,content-type",
        }
        res = client.options("/api/auth", headers=preflight)
        assert res.status_code == 200 and res.headers["access-control-allow-origin"] == origin
        wrong = {"Origin": "https://other.example.org"}
        assert client.options("/api/auth", headers={**preflight, **wrong}).status_code == 400
        assert client.post("/api/auth", headers=wrong, json={}).status_code == 403
        auth = client.post(
            "/api/auth",
            json={"email": "sample@example.org", "password": "test-password", "signup": True},
        )
        assert auth.status_code == 200 and "set-cookie" not in auth.headers
        assert auth.headers["cache-control"] == "no-store"
        assert client.get("/api/me").status_code == 401
        client.headers["Authorization"] = "Bearer " + auth.json()["sessionToken"]
        assert client.get("/api/me").status_code == 200
        assert client.get("/api/me", headers=wrong).status_code == 403
        assert client.post("/api/logout", json={}).status_code == 200
        assert client.get("/api/me").status_code == 401


if __name__ == "__main__":
    check_session()
