"""Offline API tests. Keep test accounts separate from the running installation."""

import os, tempfile, unittest, json, httpx
from unittest.mock import patch
from pathlib import Path

temp = tempfile.TemporaryDirectory()
os.environ.update(
    DATA_DIR=temp.name, DB_MODE="local", PUBLIC_ORIGIN="", PYTHON_DOTENV_DISABLED="1"
)
from fastapi.testclient import TestClient
import main, store, tutor


def client():
    return TestClient(main.app, headers={"X-Revision": "1"})


def register(c, email):
    r = c.post(
        "/api/auth",
        json={"email": email, "password": "example-test-password", "signup": True},
    )
    assert r.status_code == 200, r.text


def add(c):
    return c.post(
        "/api/file", files={"file": ("test.txt", Path("sample.txt").read_bytes())}
    )


class Checks(unittest.TestCase):
    def test_limits(self):
        c = client()
        self.assertEqual(c.get("/api/me").status_code, 401)
        self.assertEqual(c.get("/.env").status_code, 404)
        register(c, "limits@example.org")
        for _ in range(5):
            self.assertEqual(add(c).status_code, 200)
        self.assertEqual(add(c).status_code, 409)
        with store.db() as db:
            db.execute("update members set plan='pro' where email='limits@example.org'")
        for _ in range(15):
            self.assertEqual(add(c).status_code, 200)
        self.assertEqual(add(c).status_code, 409)
        file = c.get("/api/me").json()["files"][0]["id"]
        self.assertEqual(c.delete("/api/file/" + file).status_code, 200)
        self.assertEqual(add(c).status_code, 200)

    def test_course(self):
        c = client()
        register(c, "alice@example.org")
        f = add(c).json()["files"][0]
        opt = dict(
            files=[f["id"]],
            gaps=True,
            lang=0,
            mode=1,
            format=1,
            grade=1,
            date="",
        )
        d = c.post("/api/create", json=opt).json()
        url = "/api/course/" + d["id"]
        other = client()
        register(other, "bob@example.org")
        self.assertEqual(other.get(url).status_code, 404)
        self.assertEqual(other.post("/api/create", json=opt).status_code, 422)
        for _ in range(25):
            if d["stage"] == "result":
                break
            if d["stage"] == "exam":
                self.assertNotIn("rows", d)
                self.assertNotIn("points", d)
                self.assertIsNone(c.get("/api/me").json()["courses"][0]["points"])
                self.assertEqual(
                    c.post(
                        url, json=dict(action="hint", version=d["version"])
                    ).status_code,
                    409,
                )
            op = dict(action="next", version=d["version"])
            if "options" in d:
                op.update(action="answer", value=d["options"][0])
            d = c.post(url, json=op).json()
            self.assertEqual(c.post(url, json=op).status_code, 409)
        self.assertEqual(len(d["rows"]), 12)
        drill = "/api/repeat/" + d["id"]
        card = c.post(drill, json=dict(index=0)).json()
        self.assertNotIn("answer", card)
        retry = c.post(
            drill,
            json=dict(index=0, version=card["version"], value=d["rows"][0]["answer"]),
        ).json()
        self.assertTrue(retry["ok"])
        self.assertEqual(len(retry["course"]["cards"]), 12)
        c.post("/api/logout", json={})
        self.assertEqual(c.get(url).status_code, 401)

    def test_ai_and_voice_contracts(self):
        item = dict(
            topic="Example",
            question="Question?",
            options=["A", "B", "C", "D"],
            correct=1,
            reason="Detailed reasoning.",
            hint="Think",
            source=0,
        )
        text = json.dumps(
            dict(
                title="Demo",
                hook="Why?",
                example="Example",
                trap="Mistake",
                check="Explain",
                summary="A detailed test example.",
                questions=[item],
            )
        )
        payload = {"candidates": [{"content": {"parts": [{"text": text}]}}]}
        with patch.dict(os.environ, GEMINI_API_KEY="dummy"), patch(
            "httpx.post", return_value=httpx.Response(200, json=payload)
        ):
            self.assertEqual(tutor.call_ai("prompt", "data")["title"], "Demo")
        with patch.dict(os.environ, ELEVENLABS_API_KEY="dummy"), patch(
            "httpx.post", return_value=httpx.Response(200, content=b"audio")
        ):
            self.assertEqual(
                main.voice(main.Speech(text="test"), ("alice", "email")).body, b"audio"
            )

    def test_supabase_contract(self):
        replies = [
            httpx.Response(200, json={"access_token": "dummy", "user": {"id": "A"}}),
            httpx.Response(201),
            httpx.Response(
                200, json=[dict(plan="pro", rev=2, library=dict(files=[], courses=[]))]
            ),
            httpx.Response(200, json=[dict(id="A")]),
        ]
        with patch.object(store, "remote", True), patch(
            "httpx.request", side_effect=replies
        ) as fake, patch.dict(
            os.environ,
            SUPABASE_SECRET_KEY="private-test",
            SUPABASE_PUBLISHABLE_KEY="public-test",
        ):
            uid = store.authenticate("sample@example.org", "password-test", False)
            a = store.Account((uid, "email"))
            self.assertEqual(a.cap, 20)
            a.save()
            self.assertIn("rev=eq.2", fake.call_args.args[1])
            self.assertEqual(fake.call_args.kwargs["headers"]["apikey"], "private-test")


if __name__ == "__main__":
    unittest.main()
