"""Opt-in study partners. Only FastAPI uses the administrative database connection."""

import json
import secrets
import sqlite3
import time
from typing import Literal
from fastapi import APIRouter, Depends, Query, HTTPException
from pydantic import BaseModel, Field, ConfigDict
import store
from store import Account, current, db, fail, limit, sb

router = APIRouter(prefix="/api/study")
DAY = 86400
ROOM_TTL = 36 * 3600
P = "revision_profiles"
R = "revision_rooms"
RETURN = {"Prefer": "return=representation"}


def now():
    return int(time.time())


def rows(table, query, where, args, fields="*", order=""):
    # PostgREST filters below contain only server-generated identifiers and integers.
    if store.remote:
        return sb("GET", f"/rest/v1/{table}?select={fields}&{query}")
    with db() as c:
        c.row_factory = sqlite3.Row
        items = [
            dict(row)
            for row in c.execute(f"select {fields} from {table} where {where} {order}", args)
        ]
        for row in items:
            if "state" in row:
                row["state"] = json.loads(row["state"])
        return items


def insert(table, values):
    if store.remote:
        return sb("POST", "/rest/v1/" + table, values, headers=RETURN)
    try:
        with db() as c:
            c.execute(
                f"insert into {table} ({','.join(values)}) values ({','.join('?' for _ in values)})",
                [
                    json.dumps(v, ensure_ascii=False) if isinstance(v, dict) else v
                    for v in values.values()
                ],
            )
    except sqlite3.IntegrityError:
        fail(409, "Пара уже существует. Обновите список.")


def change(table, key, ident, values, rev=None):
    # CAS prevents concurrent answers, chat posts and room closures from overwriting each other.
    if store.remote:
        path = f"/rest/v1/{table}?{key}=eq.{ident}&select={key}"
        if rev is not None:
            path += f"&rev=eq.{rev}"
        ok = sb("PATCH" if values else "DELETE", path, values or None, headers=RETURN)
    else:
        args = [
            json.dumps(v, ensure_ascii=False) if isinstance(v, dict) else v for v in values.values()
        ]
        sql = (
            (f"update {table} set " + ",".join(k + "=?" for k in values))
            if values
            else f"delete from {table}"
        )
        sql += f" where {key}=?"
        args.append(ident)
        if rev is not None:
            sql += " and rev=?"
            args.append(rev)
        with db() as c:
            ok = c.execute(sql, args).rowcount
    if not ok:
        fail(409, "Комната обновилась. Повторите действие.")


def profile(uid):
    result = rows(P, f"uid=eq.{uid}", "uid=?", (uid,))
    return result[0] if result else None


def public(p):
    return {k: p[k] for k in ("handle", "nickname", "subject", "lang")}


def available(p):
    return bool(p["visible"] and p["renewed"] > now() - 7 * DAY)


def participant(room, uid):
    if uid not in (room["host"], room["guest"]):
        fail(404, "Комната недоступна.")
    return 0 if uid == room["host"] else 1


def rooms(uid):
    return rows(
        R,
        f"or=(host.eq.{uid},guest.eq.{uid})",
        "host=? or guest=?",
        (uid, uid),
        "id,host,guest,expires,status,rev",
    )


def fetch(rid, uid):
    if len(rid) != 24 or any(c not in "0123456789abcdef" for c in rid):
        fail(404, "Комната недоступна.")
    matches = rows(R, f"id=eq.{rid}", "id=?", (rid,))
    if not matches or matches[0]["expires"] <= now() or matches[0]["status"] == "blocked":
        fail(404, "Комната закрыта.")
    room = matches[0]
    participant(room, uid)
    return room


class Card(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    nickname: str = Field(min_length=2, max_length=28, pattern=r"^[\w .-]+$")
    subject: str = Field(min_length=2, max_length=60, pattern=r"^[\w +().,/#-]+$")
    lang: int = Field(ge=0, le=2)
    visible: bool


@router.post("/profile")
def publish(card: Card, user=Depends(current)):
    uid = user[0]
    limit("card:" + uid, 30, 600)
    data = dict(**card.model_dump(), renewed=now())
    if profile(uid):
        change(P, "uid", uid, data)
    else:
        insert(P, dict(uid=uid, handle=secrets.token_hex(12), **data))
    return {"ok": True}


@router.get("/lobby")
def lobby(q: str = Query("", max_length=60), user=Depends(current)):
    uid = user[0]
    mine = profile(uid)
    joined = rooms(uid) if mine else []
    links = {}
    for r in joined:
        if r["status"] != "blocked" and r["expires"] <= now():
            continue
        side = participant(r, uid)
        links[r["host"] if side else r["guest"]] = r
    peers = []
    # Fetch direct contacts separately, including partners who paused discovery.
    ids = [k for k, v in links.items() if v["status"] != "blocked"]
    for start in range(0, len(ids), 20):
        batch = ids[start : start + 20]
        peers.extend(
            rows(
                P,
                "uid=in.(" + ",".join(batch) + ")",
                "uid in (" + ",".join("?" for _ in batch) + ")",
                batch,
            )
        )
    inbox = []
    for p in peers:
        r = links[p["uid"]]
        inbox.append(
            dict(
                **public(p),
                id=r["id"],
                status=r["status"],
                incoming=r["guest"] == uid,
                expires=r["expires"],
            )
        )
    inbox.sort(key=lambda x: -x["expires"])
    since = now() - 7 * DAY
    people = rows(
        P,
        f"visible=eq.true&renewed=gt.{since}&order=renewed.desc&limit=500",
        "visible=1 and renewed>?",
        (since,),
        order="order by renewed desc limit 500",
    )
    found = [
        public(x)
        for x in people
        if x["uid"] != uid
        and x["uid"] not in links
        and q.strip().casefold() in (x["subject"] + " " + x["nickname"]).casefold()
    ]
    if mine:
        found.sort(
            key=lambda x: (
                x["subject"].casefold() != mine["subject"].casefold(),
                x["lang"] != mine["lang"],
            )
        )
    return dict(
        mine=dict(**public(mine), visible=available(mine)) if mine else None,
        people=found[:40],
        rooms=inbox,
    )


class Invite(BaseModel):
    handle: str = Field(pattern="^[0-9a-f]{24}$")


@router.post("/invite")
def invite(form: Invite, user=Depends(current)):
    uid = user[0]
    limit("invite:" + uid, 20, 3600)
    you = profile(uid)
    peers = rows(P, "handle=eq." + form.handle, "handle=?", (form.handle,))
    if not you or not peers or not available(peers[0]) or uid == peers[0]["uid"]:
        fail(409, "Проверьте свой профиль и доступность партнёра.")
    peer = peers[0]
    outgoing = 0
    for row in rooms(uid):
        if peer["uid"] in (row["host"], row["guest"]):
            if row["status"] == "blocked" or row["expires"] > now():
                fail(409, "Приглашение недоступно.")
            change(R, "id", row["id"], {}, row["rev"])
        if row["host"] == uid and row["status"] == "pending" and row["expires"] > now():
            outgoing += 1
    if outgoing >= 10:
        fail(429, "У вас уже 10 приглашений без ответа.")
    rid = secrets.token_hex(12)
    insert(
        R,
        dict(
            id=rid,
            host=uid,
            guest=peer["uid"],
            expires=now() + DAY,
            status="pending",
            state=dict(
                names=[you["nickname"], peer["nickname"]], subject=peer["subject"], messages=[]
            ),
        ),
    )
    return dict(id=rid)


def view(room, uid):
    side = participant(room, uid)
    state = room["state"]
    data = dict(
        id=room["id"],
        rev=room["rev"],
        status=room["status"],
        expires=room["expires"],
        side=side,
        names=state["names"],
        subject=state["subject"],
        messages=state["messages"],
    )
    game = state.get("game")
    if game:
        i = game["index"]
        d = dict(round=game["round"], index=i, total=len(game["items"]), score=game["score"])
        if i < d["total"]:
            q = game["items"][i]
            answers = game["answers"]
            d.update(
                question=q["question"],
                options=q["options"],
                mine=answers[side],
                ready=answers[1 - side] is not None,
            )
            if None not in answers:
                d.update(correct=q["correct"], reason=q["reason"], answers=answers)
        data["game"] = d
    return data


@router.get("/room/{rid}")
def room_data(rid: str, user=Depends(current)):
    return view(fetch(rid, user[0]), user[0])


def questions(user, cid):
    c = next((x for x in Account(user).courses if x["id"] == cid and x["stage"] == "result"), None)
    if not c:
        fail(404, "Выберите своё завершённое занятие.")
    return [
        {k: q[k] for k in ("question", "options", "correct", "reason")} for q in c["questions"][:5]
    ]


@router.get("/preview/{cid}")
def preview(cid: str, user=Depends(current)):
    return dict(items=questions(user, cid))


class Move(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    action: Literal["accept", "close", "block", "message", "start", "answer", "next"]
    text: str = Field("", max_length=600)
    cid: str = Field("", max_length=32)
    question: str = Field("", max_length=300)
    right: str = Field("", max_length=120)
    wrong: str = Field("", max_length=120)
    reason: str = Field("", max_length=300)
    round: str = Field("", max_length=24)
    index: int = -1
    choice: int = -1


@router.post("/room/{rid}")
def move(rid: str, m: Move, user=Depends(current)):
    uid = user[0]
    limit("study:" + uid, 100, 60)
    if m.action == "message":
        limit("chat:" + uid, 30, 60)
    return apply_move(rid, m, user, retry=True)


def apply_move(rid, m, user, retry):
    uid = user[0]
    room = fetch(rid, uid)
    side = participant(room, uid)
    state = room["state"]
    a = m.action
    if a in ("block", "close"):
        changes = (
            {} if a == "close" else dict(status="blocked", state={}, expires=0, rev=room["rev"] + 1)
        )
        change(R, "id", rid, changes, room["rev"])
        return dict(closed=True)
    if room["status"] == "pending":
        if a != "accept" or side != 1:
            fail(403, "Сначала дождитесь согласия партнёра.")
        room["status"] = "active"
    elif a == "message":
        if not m.text:
            fail(422, "Введите сообщение.")
        state["messages"] = (state["messages"] + [dict(side=side, text=m.text, time=now())])[-40:]
    elif a == "start":
        g = state.get("game")
        if g and g["index"] < len(g["items"]):
            fail(409, "Завершите текущий раунд.")
        if m.cid:
            items = questions(user, m.cid)
        else:
            if (
                not m.question
                or not m.right
                or not m.wrong
                or m.right.casefold() == m.wrong.casefold()
            ):
                fail(422, "Нужны вопрос и два разных варианта.")
            opts = [m.right, m.wrong]
            secrets.SystemRandom().shuffle(opts)
            items = [
                dict(
                    question=m.question, options=opts, correct=opts.index(m.right), reason=m.reason
                )
            ]
        state["game"] = dict(
            round=secrets.token_hex(8), items=items, index=0, answers=[None, None], score=[0, 0]
        )
    elif a in ("answer", "next"):
        g = state.get("game")
        if not g or m.round != g["round"] or m.index != g["index"] or m.index >= len(g["items"]):
            fail(409, "Вопрос уже сменился.")
        q = g["items"][m.index]
        if a == "answer":
            if g["answers"][side] is not None or not 0 <= m.choice < len(q["options"]):
                fail(409, "Ответ уже принят или недоступен.")
            g["answers"][side] = m.choice
            if None not in g["answers"]:
                for j, value in enumerate(g["answers"]):
                    g["score"][j] += int(value == q["correct"])
        else:
            if None in g["answers"]:
                fail(409, "Дождитесь второго ответа.")
            g["index"] += 1
            g["answers"] = [None, None]
    else:
        fail(409, "Приглашение уже принято.")
    changes = dict(
        rev=room["rev"] + 1, expires=now() + ROOM_TTL, status=room["status"], state=state
    )
    try:
        change(R, "id", rid, changes, room["rev"])
    except HTTPException as err:
        # Only retry a rejected revision check. Never replay an ambiguous network failure.
        if retry and err.status_code == 409 and a in ("answer", "message"):
            return apply_move(rid, m, user, retry=False)
        raise
    return view(room | changes, uid)


@router.get("/count")
def pending_count(user=Depends(current)):
    uid = user[0]
    return {
        "count": len(
            rows(
                R,
                f"guest=eq.{uid}&status=eq.pending&expires=gt.{now()}",
                "guest=? and status='pending' and expires>?",
                (uid, now()),
                "id",
            )
        )
    }
