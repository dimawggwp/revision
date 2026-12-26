"""Account persistence. Web sessions stay on the application host."""

from pathlib import Path
import re, os, json, sqlite3, time, secrets, hashlib, hmac
from contextlib import contextmanager
from fastapi import HTTPException, Request
from dotenv import load_dotenv
import httpx

load_dotenv()
env = os.getenv
remote = env("DB_MODE", "local") == "supabase"
origin = env("PUBLIC_ORIGIN", "").rstrip("/")
url = env("SUPABASE_URL", "").rstrip("/")
if env("DB_MODE", "local") not in ("local", "supabase"):
    raise RuntimeError("DB_MODE must be local or supabase")
if remote and not (
    url.startswith("https://") and env("SUPABASE_SECRET_KEY") and env("SUPABASE_PUBLISHABLE_KEY")
):
    raise RuntimeError("Fill Supabase settings in .env")
if remote and not origin:
    raise RuntimeError("Set PUBLIC_ORIGIN to the HTTPS origin of your GitHub Pages site")
if origin and not re.fullmatch(
    r"https://[a-zA-Z0-9.-]+(?::[0-9]+)?|http://(?:localhost|127\.0\.0\.1):[0-9]+", origin
):
    raise RuntimeError("PUBLIC_ORIGIN must be a single HTTPS origin without the repository path")
root = Path(env("DATA_DIR", "data"))
root.mkdir(mode=0o700, parents=True, exist_ok=True)


@contextmanager
def db():
    c = sqlite3.connect(root / "revision.db", timeout=8)
    c.execute("pragma foreign_keys=on")
    try:
        with c:
            yield c
    finally:
        c.close()


with db() as c:
    c.executescript("""
    create table if not exists members(id text primary key,email text unique, salt blob, pwd blob,plan text default 'free', rev integer default 0,library text);
    create table if not exists sessions(token text primary key,uid text,email text,expiry integer);
    create table if not exists limits(k text primary key,n integer,expiry integer);
    create table if not exists revision_profiles(
        uid text primary key references members(id) on delete cascade,
        handle text unique not null,nickname text not null,subject text not null,
        lang integer not null,visible integer not null,renewed integer not null);
    create table if not exists revision_rooms(
        id text primary key,host text not null references revision_profiles(uid) on delete cascade,
        guest text not null references revision_profiles(uid) on delete cascade,
        status text not null,expires integer not null,rev integer not null default 0,state text not null,
        check(host<>guest));
    create unique index if not exists revision_one_pair on revision_rooms(min(host,guest),max(host,guest));
    create index if not exists revision_host on revision_rooms(host,expires);
    create index if not exists revision_guest on revision_rooms(guest,expires);
    """)
    if "next_expiry" not in {r[1] for r in c.execute("pragma table_info(members)")}:
        c.execute("alter table members add column next_expiry integer")
        c.execute("update members set next_expiry=0")
    c.execute("create index if not exists due_files on members(next_expiry)")


FILE_TTL = 36 * 3600


def prune(data, now):
    live = []
    for f in data["files"]:
        stamp = f.setdefault("uploaded", now)
        f["expires"] = stamp + FILE_TTL
        if f["expires"] > now:
            live.append(f)
    data["files"][:] = live
    return min((f["expires"] for f in live), default=None)


def cleanup():
    now = int(time.time())
    with db() as c:
        c.execute("delete from sessions where expiry<=?", (now,))
        c.execute("delete from limits where expiry<=?", (now,))
        if not remote:
            c.execute("delete from revision_rooms where expires<=? and status!='blocked'", (now,))
            for uid, raw in c.execute(
                "select id,library from members where next_expiry<=?", (now,)
            ).fetchall():
                data = json.loads(raw)
                due = prune(data, now)
                c.execute(
                    "update members set library=?,rev=rev+1,next_expiry=? where id=?",
                    (json.dumps(data, ensure_ascii=False), due, uid),
                )
    if remote:
        sb("POST", "/rest/v1/rpc/revision_cleanup", {})


def fail(status, msg):
    raise HTTPException(status, msg)


def limit(key, count, window):
    now = int(time.time())
    with db() as c:
        c.execute("delete from limits where expiry<=?", (now,))
        c.execute(
            "insert into limits values(?,1,?) on conflict(k) do update set n=n+1",
            (key, now + window),
        )
        if c.execute("select n from limits where k=?", (key,)).fetchone()[0] > count:
            fail(429, "Лимит запросов исчерпан. Попробуйте позже.")


def sb(method, path, payload=None, auth=False, headers=None):
    key = env("SUPABASE_PUBLISHABLE_KEY" if auth else "SUPABASE_SECRET_KEY")
    h = {"apikey": key, **(headers or {})}
    try:
        r = httpx.request(method, url + path, headers=h, json=payload, timeout=18)
    except httpx.HTTPError:
        fail(503, "Нет связи с Supabase.")
    if not r.is_success:
        if r.status_code == 409:
            fail(409, "Данные обновились. Повторите действие.")
        if r.status_code == 429:
            fail(429, "Supabase ограничил частоту запросов.")
        if auth and r.status_code in (400, 422):
            fail(400, "Проверьте почту, пароль и подтверждение адреса.")
        fail(503, "Проверьте настройки Supabase и миграцию supabase.sql.")
    return r.json() if r.content else None


def authenticate(email, password, signup):
    if remote:
        data = sb(
            "POST",
            "/auth/v1/" + ("signup" if signup else "token?grant_type=password"),
            dict(email=email, password=password),
            True,
        )
        if not data.get("access_token"):
            return None
        uid = data["user"]["id"]
        sb(
            "POST",
            "/rest/v1/revision_accounts",
            {"id": uid},
            headers={"Prefer": "resolution=ignore-duplicates,return=minimal"},
        )
        return uid
    with db() as c:
        row = c.execute("select id,salt,pwd from members where email=?", (email,)).fetchone()
        salt = row[1] if row else secrets.token_bytes(16)
        pwd = hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=67108864)
        if signup and not row:
            uid = secrets.token_hex(16)
            try:
                c.execute(
                    "insert into members(id,email,salt,pwd,library) values (?,?,?,?,?)",
                    (uid, email, salt, pwd, '{"files":[],"courses":[]}'),
                )
            except sqlite3.IntegrityError:
                fail(409, "Этот адрес уже используется.")
            return uid
        if signup:
            fail(409, "Этот адрес уже используется. Войдите в аккаунт.")
        if row and hmac.compare_digest(pwd, row[2]):
            return row[0]
        fail(401, "Неверная почта или пароль.")


def digest(token):
    return hashlib.sha256(((url if remote else "local") + "|" + token).encode()).hexdigest()


def request_token(req: Request):
    if not origin:
        return req.cookies.get("rv", "")
    scheme, _, value = req.headers.get("authorization", "").partition(" ")
    return value if scheme.lower() == "bearer" and len(value) == 48 else ""


def session(req: Request, response, uid=None, email=None):
    with db() as c:
        c.execute(
            "delete from sessions where token=? or expiry<=?",
            (digest(request_token(req)), time.time()),
        )
        if not uid:
            if not origin:
                response.delete_cookie("rv")
            return
        token = secrets.token_urlsafe(36)
        ttl = 7 * 86400
        c.execute(
            "insert into sessions values(?,?,?,?)",
            (digest(token), uid, email, time.time() + ttl),
        )
        if origin:
            # Pages and the API can be on unrelated domains. No third-party cookies.
            return token
        response.set_cookie(
            "rv", token, httponly=True, samesite="lax", secure=bool(origin), max_age=ttl
        )


def current(req: Request):
    with db() as c:
        row = c.execute(
            "select uid,email from sessions where token=? and expiry>?",
            (digest(request_token(req)), time.time()),
        ).fetchone()
    if not row:
        fail(401, "Войдите в аккаунт.")
    return row


def path(uid):
    return "/rest/v1/revision_accounts?id=eq." + uid


class Account:
    def __init__(self, user):
        self.id, self.email = user
        if remote:
            rows = sb("GET", path(self.id) + "&select=plan,rev,library")
            if not rows:
                fail(401, "Аккаунт недоступен.")
            self.plan, self.rev, self.data = [rows[0][k] for k in ("plan", "rev", "library")]
        else:
            with db() as c:
                self.plan, self.rev, raw = c.execute(
                    "select plan,rev,library from members where id=?", (self.id,)
                ).fetchone()
                self.data = json.loads(raw)
        self.cap = 20 if self.plan == "pro" else 5
        self.files = self.data["files"]
        self.courses = self.data["courses"]
        old = [(f.get("uploaded"), f.get("expires")) for f in self.files]
        prune(self.data, int(time.time()))
        if old != [(f["uploaded"], f["expires"]) for f in self.files]:
            self.save()

    def save(self):
        due = prune(self.data, int(time.time()))
        if remote:
            ok = sb(
                "PATCH",
                path(self.id) + "&rev=eq." + str(self.rev) + "&select=id",
                dict(library=self.data, rev=self.rev + 1),
                headers={"Prefer": "return=representation"},
            )
        else:
            with db() as c:
                ok = c.execute(
                    "update members set library=?,next_expiry=?,rev=rev+1 where id=? and rev=?",
                    (json.dumps(self.data, ensure_ascii=False), due, self.id, self.rev),
                ).rowcount
        if not ok:
            fail(409, "Данные изменились в другой вкладке. Обновите страницу.")
        self.rev += 1
