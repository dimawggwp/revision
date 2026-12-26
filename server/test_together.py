from unittest.mock import patch
import unittest
from test_web import client, register, add
import store, study


class Together(unittest.TestCase):
    def test_expiry_does_not_renew_and_releases_slots(self):
        c = client()
        register(c, "expiry@example.org")
        f = add(c).json()["files"][0]
        self.assertEqual(f["expires"] - f["uploaded"], 129600)
        with store.db() as db:
            uid = db.execute("select id from members where email='expiry@example.org'").fetchone()[
                0
            ]
        stale = store.Account((uid, "expiry@example.org"))
        with patch("store.time.time", return_value=f["expires"] - 2):
            self.assertEqual(c.get("/api/me").json()["files"][0]["expires"], f["expires"])
            second = add(c).json()["files"][1]
        with patch("store.time.time", return_value=f["expires"]):
            store.cleanup()
            self.assertEqual(c.get("/api/me").json()["files"], [second])
            bad = c.post(
                "/api/create",
                json=dict(files=[f["id"]], mode=0, lang=0, grade=2, date="", format=0),
            )
            self.assertEqual(bad.status_code, 422)
            self.assertEqual(add(c).status_code, 200)
            with self.assertRaises(store.HTTPException):
                stale.save()

    def test_old_files_grace(self):
        doc = {"files": [{"id": "legacy"}], "courses": [{"title": "keep"}]}
        self.assertEqual(store.prune(doc, 100), 129700)
        self.assertEqual(store.prune(doc, 1000), 129700)
        self.assertIsNone(store.prune(doc, 129700))
        self.assertEqual(doc["courses"], [{"title": "keep"}])

    def test_private_pair(self):
        A, B, C = client(), client(), client()
        base = "/api/study/"
        for c, n in zip((A, B, C), ("Anya", "Dima", "Eve")):
            register(c, n.lower() + "@example.org")
            r = c.post(
                base + "profile", json=dict(nickname=n, subject="Физика", lang=0, visible=c is B)
            )
            self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(B.get(base + "lobby").json()["people"], [])
        peers = A.get(base + "lobby?q=физ").json()["people"]
        self.assertEqual(len(peers), 1)
        self.assertNotIn("email", peers[0])
        target = {"handle": peers[0]["handle"]}
        rid = A.post(base + "invite", json=target).json()["id"]
        path = base + "room/" + rid

        def act(c, action, **data):
            return c.post(path, json=dict(action=action, **data))

        self.assertEqual(act(A, "accept").status_code, 403)
        self.assertEqual(act(A, "message", text="no").status_code, 403)
        self.assertEqual(C.get(path).status_code, 404)
        self.assertEqual(act(C, "accept").status_code, 404)
        self.assertEqual(B.get(base + "count").json()["count"], 1)
        self.assertEqual(act(B, "accept").json()["status"], "active")
        act(A, "message", text="hello")
        self.assertEqual(B.get(path).json()["messages"][0]["text"], "hello")
        res = act(B, "start", question="2+2?", right="4", wrong="5", reason="2 + 2 = 4")
        g = res.json()["game"]
        data = dict(round=g["round"], index=0, choice=g["options"].index("4"))
        self.assertEqual(act(B, "answer", **data).status_code, 200)
        self.assertEqual(act(B, "answer", **data).status_code, 409)
        self.assertEqual(act(A, "next", **data).status_code, 409)
        view = A.get(path).json()["game"]
        for key in ["answers", "correct", "reason", "items"]:
            self.assertNotIn(key, view)
        self.assertEqual(view["score"], [0, 0])
        self.assertEqual(act(A, "answer", **data).json()["game"]["score"], [1, 1])
        act(B, "next", **data)
        f = add(A).json()["files"][0]
        d = A.post(
            "/api/create", json=dict(files=[f["id"]], mode=0, grade=2, date="", format=1, lang=0)
        ).json()
        cid = d["id"]
        self.assertEqual(act(A, "start", cid=cid).status_code, 404)
        while d["stage"] != "result":
            action = "answer" if d.get("options") else "next"
            d = A.post(
                "/api/course/" + cid,
                json=dict(action=action, version=d["version"], value=d.get("options", [""])[0]),
            ).json()
        self.assertEqual(B.get(base + "preview/" + cid).status_code, 404)
        self.assertEqual(len(A.get(base + "preview/" + cid).json()["items"]), 5)
        self.assertEqual(act(B, "start", cid=cid).status_code, 404)
        self.assertEqual(act(A, "start", cid=cid).json()["game"]["total"], 5)
        self.assertNotIn("test.txt", B.get(path).text)
        self.assertEqual(act(C, "close").status_code, 404)
        self.assertEqual(act(A, "block").status_code, 200)
        self.assertEqual(B.get(path).status_code, 404)
        self.assertEqual(A.post(base + "invite", json=target).status_code, 409)
        self.assertEqual(A.get(base + "lobby").json()["people"], [])

    def test_timers_visibility_and_simultaneous_answers(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        A, B = client(), client()
        root = "/api/study/"
        for c, n in [(A, "Max"), (B, "Lina")]:
            register(c, n.lower() + "@example.org")
            card = dict(nickname=n, subject="История", lang=0, visible=True)
            self.assertEqual(c.post(root + "profile", json=card).status_code, 200)
        peer = next(p for p in A.get(root + "lobby").json()["people"] if p["nickname"] == "Lina")

        def invite():
            return (
                root
                + "room/"
                + A.post(root + "invite", json={"handle": peer["handle"]}).json()["id"]
            )

        path = invite()
        with patch("store.time.time", return_value=study.now() + 86402):
            self.assertEqual(B.post(path, json={"action": "accept"}).status_code, 404)
            store.cleanup()
        path = invite()
        B.post(path, json={"action": "accept"})
        B.post(root + "profile", json={**card, "visible": False})
        self.assertEqual(A.get(path).status_code, 200)
        game = A.post(
            path, json=dict(action="start", question="2+2?", right="4", wrong="3")
        ).json()["game"]
        payload = dict(
            action="answer", index=0, round=game["round"], choice=game["options"].index("4")
        )
        barrier = Barrier(2, timeout=10)
        original = study.change

        def concurrent_change(table, key, ident, values, rev=None):
            if rev == 2:
                barrier.wait()
            return original(table, key, ident, values, rev)

        with patch("study.change", side_effect=concurrent_change), ThreadPoolExecutor(
            max_workers=2
        ) as pool:
            res = list(pool.map(lambda c: c.post(path, json=payload), [A, B]))
        self.assertEqual([r.status_code for r in res], [200, 200])
        self.assertEqual(A.get(path).json()["game"]["score"], [1, 1])
        with patch("store.time.time", return_value=study.now() + 129602):
            store.cleanup()
            self.assertEqual(A.get(path).status_code, 404)
            self.assertNotIn(peer["handle"], A.get(root + "lobby").text)
        with patch("study.now", return_value=study.now() + 604801):
            self.assertFalse(A.get(root + "lobby").json()["mine"]["visible"])
