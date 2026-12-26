import os, subprocess, sys, json, re, secrets, time
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, Request, Response, Depends, UploadFile
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import httpx
from store import Account, current, session, authenticate, env, origin, limit, fail
import tutor
import study
import asyncio, logging
from contextlib import asynccontextmanager
from store import cleanup


@asynccontextmanager
async def lifespan(app):
    async def sweep():
        while True:
            try:
                await asyncio.to_thread(cleanup)
            except Exception:
                logging.exception("Revision cleanup failed. Retrying in 60 seconds.")
            await asyncio.sleep(60)

    task = asyncio.create_task(sweep())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


base = Path(__file__).parent
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.include_router(study.router)


@app.middleware("http")
async def protect(req: Request, call_next):
    if origin and req.url.path.startswith("/api/") and req.headers.get("origin") != origin:
        return JSONResponse({"detail": "Недопустимый источник."}, 403)
    if req.method not in ("HEAD", "GET", "OPTIONS"):
        if (
            req.headers.get("x-revision") != "1"
            or (not origin and req.headers.get("sec-fetch-site") == "cross-site")
        ):
            return JSONResponse({"detail": "Недопустимый источник."}, 403)
        size = req.headers.get("content-length", "0" if req.method == "DELETE" else "")
        if not size.isdigit() or int(size) > (
            16 * 1024**2 if req.url.path == "/api/file" else 24000
        ):
            return JSONResponse({"detail": "Слишком большой запрос."}, 413)
    res = await call_next(req)
    res.headers["Cache-Control"] = "no-store" if req.url.path.startswith("/api/") else "no-cache"
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["Referrer-Policy"] = "no-referrer"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'"
    )
    return res


def profile(a):
    return dict(
        serverTime=time.time(),
        email=a.email,
        plan=a.plan,
        cap=a.cap,
        ai=tutor.enabled(),
        voice=bool(env("ELEVENLABS_API_KEY")),
        files=[{k: v for k, v in f.items() if k != "blocks"} for f in a.files],
        courses=[tutor.summary(c) for c in a.courses],
    )


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)
    signup: bool


@app.post("/api/auth")
def auth(form: Credentials, req: Request, response: Response):
    limit("auth:" + req.client.host, 30, 600)
    email = form.email.lower().strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        fail(422, "Проверьте адрес.")
    uid = authenticate(email, form.password, form.signup)
    if not uid:
        return {"confirm": True}
    data = profile(Account((uid, email)))
    token = session(req, response, uid, email)
    if token:
        data["sessionToken"] = token
    return data


@app.post("/api/logout")
def logout(req: Request, response: Response):
    session(req, response)
    return {}


@app.get("/api/me")
def me(user=Depends(current)):
    return profile(Account(user))


@app.post("/api/file")
def upload(file: UploadFile, user=Depends(current)):
    a = Account(user)
    if len(a.files) >= a.cap:
        fail(409, f"Лимит тарифа — {a.cap} файлов.")
    limit("upload:" + a.id, 80, 3600)
    name = (file.filename or "")[:150]
    ext = name.split(".")[-1].lower()
    if ext not in ["pdf", "docx", "pptx", "txt", "md"]:
        fail(422, "Нужен PDF, DOCX, PPTX, TXT или MD.")
    buf = file.file.read(15 * 1024**2 + 1)
    if len(buf) > 15 * 1024**2:
        fail(413, "Максимум 15 МБ.")
    try:
        out = subprocess.run(
            [sys.executable, str(base / "extract.py"), ext],
            input=buf,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=20,
            check=True,
            env={
                k: v
                for k, v in os.environ.items()
                if k in ["PATH", "SystemRoot", "LANG", "TEMP", "TMP", "HOME"]
            },
        )
        blocks = json.loads(out.stdout)
        chars = sum(len(t) for _, t in blocks)
        if chars < 20:
            raise ValueError
    except (subprocess.SubprocessError, ValueError):
        fail(422, "Нет читаемого текста. Проверьте формат, пароль или распознайте скан.")
    a.files.append(
        dict(
            id=secrets.token_hex(12),
            name=name,
            chars=chars,
            blocks=blocks,
            uploaded=int(time.time()),
        )
    )
    a.save()
    return profile(a)


@app.delete("/api/{kind}/{ident}")
def remove(kind: Literal["file", "course"], ident: str, user=Depends(current)):
    a = Account(user)
    items = a.files if kind == "file" else a.courses
    items[:] = [x for x in items if x["id"] != ident]
    a.save()
    return profile(a)


class Options(BaseModel):
    files: list[str] = Field(min_length=1, max_length=20)
    gaps: bool = False
    method: Literal["recall", "teach", "mix"] = "recall"
    lang: int = Field(ge=0, le=2)
    grade: int = Field(ge=0, le=5)
    mode: Literal[0, 1]
    format: Literal[0, 1]
    date: str = Field(max_length=10, pattern=r"^(\d{4}-\d{2}-\d{2})?$")


@app.post("/api/create")
def create(opt: Options, user=Depends(current)):
    a = Account(user)
    if len(a.courses) >= 30:
        fail(409, "Удалите старое занятие из истории. Максимум 30.")
    files = [f for f in a.files if f["id"] in opt.files]
    if not len(files) == len(opt.files) <= a.cap:
        fail(422, "Проверьте выбор файлов и тариф.")
    if tutor.enabled() and not opt.gaps:
        limit("ai:" + a.id, 30 if a.cap == 20 else 6, 86400)
        limit("ai-all", int(env("DAILY_AI_LIMIT", "150")), 86400)
    course = tutor.generate(files, opt)
    a.courses.insert(0, course)
    a.save()
    return tutor.visible(course)


def find(a, ident):
    for c in a.courses:
        if c["id"] == ident:
            return c
    fail(404, "Занятие не найдено.")


@app.get("/api/course/{ident}")
def course(ident: str, user=Depends(current)):
    a = Account(user)
    c = find(a, ident)
    if c["stage"] == "exam" and time.time() >= c["until"]:
        tutor.step(c, "expire", "")
        a.save()
    return tutor.visible(c)


class Action(BaseModel):
    action: Literal["next", "answer", "hint"]
    value: str = Field(default="", max_length=550)
    version: int


@app.post("/api/course/{ident}")
def advance(ident: str, op: Action, user=Depends(current)):
    a = Account(user)
    c = find(a, ident)
    if op.version != c["version"]:
        fail(409, "Ответ уже сохранён. Откройте историю.")
    tutor.step(c, op.action, op.value)
    a.save()
    return tutor.visible(c)


class Drill(BaseModel):
    index: int
    value: str | None = Field(default=None, max_length=500)
    version: int | None = None


@app.post("/api/repeat/{ident}")
def repeat(ident: str, op: Drill, user=Depends(current)):
    a = Account(user)
    c = find(a, ident)
    if op.value is not None and op.version != c["version"]:
        fail(409, "Обновите карточку")
    result = tutor.recall(c, op.index, op.value)
    if op.value is not None:
        a.save()
    return result


class Speech(BaseModel):
    text: str = Field(min_length=1, max_length=1800)


@app.post("/api/voice")
def voice(body: Speech, user=Depends(current)):
    key = env("ELEVENLABS_API_KEY")
    if not key:
        fail(503, "Настройте ElevenLabs.")
    limit("tts:" + user[0], 40, 86400)
    limit("tts-all", int(env("DAILY_TTS_LIMIT", "300")), 86400)
    voice_id = env("ELEVENLABS_VOICE_ID") or "JBFqnCBsd6RMkjVDRZzb"
    try:
        r = httpx.post(
            "https://api.elevenlabs.io/v1/text-to-speech/" + voice_id,
            headers={"xi-api-key": key, "Accept": "audio/mpeg"},
            json={
                "text": body.text,
                "model_id": env("ELEVENLABS_MODEL") or "eleven_multilingual_v2",
            },
            timeout=45,
        )
    except httpx.HTTPError:
        fail(502, "Нет связи с ElevenLabs.")
    if not r.is_success:
        fail(502, f"ElevenLabs · HTTP {r.status_code}. Проверьте голос и баланс.")
    return Response(r.content, media_type="audio/mpeg")


@app.get("/health")
def health():
    return {"status": "ok"}


if origin:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[origin],
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Revision"],
        allow_credentials=False,
        max_age=600,
    )
