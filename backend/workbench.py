"""Work queue and delegated operations. Page and agent use identical payroll transitions."""

import json
import os
import sqlite3
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from .engine import Label, Month, Schema
from .store import actor, scoped, check, connection, Store

router = APIRouter(prefix="/v1")
customer = "/clients/{client}"
task = customer + "/batches/{batch}"
NEXT = {
    "images": "wen",
    "tables": "wen",
    "review": "shen",
    "confirmed": "cai",
    "audited": "clerk",
    "archived": "done",
    "paused": "paused",
}


class Transfer(Schema):
    owner: Label


class Change(Schema):
    revision: int
    action: Literal["take", "return", "pause", "resume"]
    reason: Label


class RequestItem(Schema):
    client: Label
    mode: Literal["tables", "images"]


class Group(Schema):
    month: Month
    items: list[RequestItem] = Field(min_length=1, max_length=300)
    execute: bool = False


@router.get("/me")
def me(user=Depends(actor)):
    return user


@router.post(customer + "/assign")
def assign(body: Transfer, s: Store = Depends(scoped)):
    s.user.require("manager")
    users = json.loads(os.environ.get("NEXUS_ACCOUNTS", "{}"))
    check(users.get(body.owner, [None])[0] == "clerk", "请选择有效业务员", 422)
    with s.db:
        s.begin()
        old = s.access()
        s.db.execute(
            "INSERT OR IGNORE INTO client_info(client,creator) VALUES(?,?)",
            (s.client, old),
        )
        try:
            s.db.execute(
                "UPDATE clients SET owner=? WHERE id=?", (body.owner, s.client)
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "目标业务员已有同名客户") from exc
        s.log(s.client, f"assigned:{old}->{body.owner}")
        return dict(owner=body.owner)


@router.post(customer + "/disable")
def disable(s: Store = Depends(scoped)):
    with s.db:
        s.begin()
        owner = s.access()
        check(
            all(b["status"] == "archived" for b in s.all("batch"))
            and not any(r["status"] == "pending" for r in s.all("rule")),
            "仍有在办事项，请先处理",
        )
        s.db.execute(
            "INSERT OR IGNORE INTO client_info(client,creator) VALUES(?,?)",
            (s.client, owner),
        )
        s.db.execute("UPDATE client_info SET inactive=1 WHERE client=?", (s.client,))
        s.log(s.client, "disabled")
        return dict(inactive=True)


@router.delete(customer)
def remove(confirm_name: str, s: Store = Depends(scoped)):
    s.user.require("clerk")
    with s.db:
        s.begin()
        row = s.db.execute(
            """SELECT name,coalesce(creator,owner) AS creator FROM clients
                  LEFT JOIN client_info ON client=id WHERE id=?""",
            (s.client,),
        ).fetchone()
        check(row["creator"] == s.user.name, "仅创建者可删除", 403)
        check(row["name"] == confirm_name, "请核对公司名称")
        check(
            not s.all("batch")
            and not any(r["status"] == "pending" for r in s.all("rule")),
            "存在核算记录或待审版本，无法删除",
        )
        s.db.execute(
            "DELETE FROM seen WHERE seq IN (SELECT seq FROM events WHERE client=?)",
            (s.client,),
        )
        for table in ("files", "records", "events", "client_info", "chat_events"):
            s.db.execute(f"DELETE FROM {table} WHERE client=?", (s.client,))
        s.db.execute("DELETE FROM clients WHERE id=?", (s.client,))
        return {"deleted": s.client}


@router.post(task + "/transition")
def transition(batch: str, body: Change, s: Store = Depends(scoped)):
    with s.db:
        s.begin()
        b = s.fetch("batch", batch)
        check(
            b["revision"] == body.revision and b["status"] != "archived",
            "批次已更新或归档",
        )
        if body.action == "take":
            s.user.require("manager")
            check(not b.get("handler"), "已被接管")
            b["handler"] = s.user.name
        else:
            check(b.get("handler", s.access()) == s.user.name, "当前无办理权限", 403)
            if body.action == "return":
                s.user.require("manager")
                b.pop("handler")
            elif body.action == "pause":
                check(b["status"] != "paused", "已暂停")
                b["resume_to"], b["status"] = b["status"], "paused"
            else:
                check(b["status"] == "paused", "当前未暂停")
                b["status"] = b.pop("resume_to")
        b.setdefault("transitions", []).append(
            dict(by=s.user.name, **body.model_dump())
        )
        return s.save("batch", b, "batch." + body.action)


def brief(b):
    return dict(
        batch=b["id"],
        month=b["month"],
        status=b["status"],
        revision=b["revision"],
        next=NEXT[b["status"]],
        issues=b.get("issues", []) if b["status"] == "review" else [],
        total=b.get("result", {}).get("total"),
    )


@router.get("/workbench")
def workbench(month: Month, db=Depends(connection), user=Depends(actor)):
    rows = []
    todos = []
    db.execute("BEGIN")
    clients = db.execute(
        """SELECT id,name,owner FROM clients LEFT JOIN client_info ON id=client
        WHERE coalesce(inactive,0)=0 AND (owner=? OR ?='manager') ORDER BY name""",
        (user.name, user.role),
    )
    for client in clients:
        s = Store(db, client["id"], user)
        b = s.current(month)
        versions = s.all("rule")
        published = [
            v for v in versions if v["status"] == "published" and v["month"] <= month
        ]
        active = max(published, key=lambda v: (v["month"], v["updated"]), default={})
        row = dict(client, version=active.get("id"), task=brief(b) if b else None)
        if versions:
            latest = versions[0]
            if (latest["status"], user.role) in (
                ("pending", "manager"),
                ("returned", "clerk"),
            ):
                todos.append(
                    dict(
                        client=s.client,
                        target=latest["id"],
                        action=latest["status"],
                        month=latest["month"],
                        reason=latest.get("comment"),
                    )
                )
        if b and b["status"] != "archived":
            handler = b.get("handler", client["owner"])
            row["handler"] = handler
            if handler == user.name:
                todos.append(
                    dict(
                        client=s.client,
                        target=b["id"],
                        month=month,
                        action="return"
                        if user.role == "manager" and b["status"] == "audited"
                        else b["status"],
                    )
                )
        rows.append(row)
    projects = [x["task"] for x in rows if x["task"]]
    return dict(
        month=month,
        clients=rows,
        todos=todos,
        projects=len(projects),
        archived=sum(x["status"] == "archived" for x in projects),
    )


@router.get("/notifications")
def notifications(after: int = 0, db=Depends(connection), user=Depends(actor)):
    rows = db.execute(
        """SELECT e.*,c.name, s.seq IS NULL AS unread FROM events e
        JOIN clients c ON c.id=e.client LEFT JOIN seen s ON s.user=? AND s.seq=e.seq
        WHERE e.seq>? AND (c.owner=? OR ?='manager') ORDER BY e.seq LIMIT 200""",
        (user.name, after, user.name, user.role),
    )
    return [dict(r) for r in rows]


@router.post("/notifications/{seq}/read")
def read(seq: int, db=Depends(connection), user=Depends(actor)):
    with db:
        db.execute("BEGIN IMMEDIATE")
        allowed = db.execute(
            """SELECT e.seq FROM events e JOIN clients c ON e.client=c.id
                       WHERE seq=? AND (c.owner=? OR ?='manager')""",
            (seq, user.name, user.role),
        ).fetchone()
        check(allowed, "通知不存在", 404)
        db.execute("INSERT OR IGNORE INTO seen VALUES(?,?)", (user.name, seq))
        return {"seq": seq, "unread": False}


def dispatch(s, month, mode, execute):
    from .api import Start, start, Action, compute

    s.access()
    b = s.current(month)
    if not b:
        s.effective(month)
        if not execute:
            return {"status": "ready"}
        b = start(Start(month=month, mode=mode), s)
    check(b["mode"] == mode, "请按已有批次的模式继续")
    if (
        execute
        and b["status"] == "confirmed"
        and b.get("handler", s.access()) == s.user.name
    ):
        b = compute(b["id"], Action(revision=b["revision"]), s)
    return brief(b)


@router.post("/dispatch")
def dispatch_group(body: Group, db=Depends(connection), user=Depends(actor)):
    results = {}
    for item in body.items:
        if item.client in results:
            continue
        try:
            s = scoped(item.client, db, user)
            results[item.client] = dispatch(s, body.month, item.mode, body.execute)
        except (HTTPException, ValueError) as exc:
            results[item.client] = dict(
                status="blocked",
                reason=exc.detail if isinstance(exc, HTTPException) else str(exc),
            )
    return {"results": results, "month": body.month, "executed": body.execute}
