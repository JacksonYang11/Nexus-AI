"""Private conversations and replayable Agent events, independent of business audit entries."""

from hashlib import sha256
import json
from time import sleep
from fastapi import HTTPException
from .store import Store, check, connection, dump, now, uid

TERMINAL = {"done", "needs_input", "failed", "interrupted"}


def legacy_id(s, month):
    scope = dump([s.client, s.user.name, month]).encode()
    return "legacy-" + sha256(scope).hexdigest()[:24]


def own_messages(s, month=None):
    s.access(active=False)
    return [
        m
        for m in reversed(s.all("message"))
        if m["author"] == s.user.name and (month is None or m["month"] == month)
    ]


def message_view(s, item):
    """Old month-scoped messages remain available as completed legacy turns."""
    return dict(
        item,
        conversation_id=item.get("conversation_id") or legacy_id(s, item["month"]),
        status=item.get("status", "done"),
        created=item.get("created", item.get("updated")),
    )


def conversations(s, month=None):
    s.access(active=False)
    entries = {
        c["id"]: dict(c, message_count=0)
        for c in s.all("conversation")
        if c["owner"] == s.user.name and (month is None or c["month"] == month)
    }
    for message in own_messages(s, month):
        item = message_view(s, message)
        key = item["conversation_id"]
        if key not in entries:
            entries[key] = dict(
                id=key,
                owner=s.user.name,
                client=s.client,
                month=item["month"],
                title="历史对话",
                created=item["created"],
                updated=item.get("updated"),
                message_count=0,
            )
        entry = entries[key]
        entry["message_count"] = entry.get("message_count", 0) + 1
        entry["updated"] = max(entry.get("updated") or "", item.get("updated") or "")
    return sorted(entries.values(), key=lambda c: c.get("updated") or "", reverse=True)


def conversation(s, key):
    item = next((c for c in conversations(s) if c["id"] == key), None)
    check(item, "会话不存在或无权查看", 404)
    return item


def create(s, month, title):
    with s.db:
        s.begin()
        return s.save(
            "conversation",
            dict(
                id=uid(),
                client=s.client,
                owner=s.user.name,
                month=month,
                title=title,
                created=now(),
            ),
        )


def turns(s, key):
    item = conversation(s, key)
    return [
        message_view(s, m)
        for m in own_messages(s, item["month"])
        if message_view(s, m)["conversation_id"] == key
    ]


def get_message(s, key):
    s.access(active=False)
    item = s.fetch("message", key)
    check(item["author"] == s.user.name, "无权查看此消息", 404)
    return message_view(s, item)


def add_event(db, client, message, stage, summary, details=None):
    body = dict(stage=stage, summary=summary, details=details or {}, at=now())
    db.execute(
        "INSERT INTO chat_events(client,message,body) VALUES(?,?,?)",
        (client, message, dump(body)),
    )


def event(s, key, stage, summary, details=None):
    with s.db:
        s.begin()
        get_message(s, key)
        add_event(s.db, s.client, key, stage, summary, details)


def accept(s, body, conversation_id=None):
    check(not body.model or body.cleared, "请确认消息已经脱敏", 422)
    with s.db:
        s.begin()
        key = conversation_id or legacy_id(s, body.month)
        if conversation_id:
            item = conversation(s, key)
            check(item["month"] == body.month, "会话与工资月份不一致", 422)
        elif not any(c["id"] == key for c in s.all("conversation")):
            s.save(
                "conversation",
                dict(
                    id=key,
                    client=s.client,
                    owner=s.user.name,
                    month=body.month,
                    title="历史对话",
                    created=now(),
                ),
            )
        payload = body.model_dump(
            mode="json", exclude={"request_id", "conversation_id"}
        )
        messages = turns(s, key)
        if body.request_id:
            duplicate = next(
                (m for m in messages if m.get("request_id") == body.request_id), None
            )
            if duplicate:
                check(duplicate.get("request") == payload, "请求编号已被其他消息使用")
                return duplicate, False
        check(
            not any(m["status"] in ("queued", "running") for m in messages),
            "此会话仍有消息处理中",
        )
        for attachment in body.attachments:
            check(
                s.db.execute(
                    "SELECT 1 FROM files WHERE client=? AND id=?",
                    (s.client, attachment),
                ).fetchone(),
                "附件不存在或不属于当前客户",
                422,
            )
        record = s.save(
            "message",
            dict(
                id=uid(),
                client=s.client,
                conversation_id=key,
                month=body.month,
                author=s.user.name,
                text=body.text,
                from_agent=body.agent,
                agent=body.agent,
                action=body.intent,
                attachments=body.attachments,
                request_id=body.request_id,
                request=payload,
                status="queued",
                created=now(),
            ),
        )
        add_event(s.db, s.client, record["id"], "message.accepted", "已收到消息")
        return record, True


def start(s, key):
    with s.db:
        s.begin()
        record = get_message(s, key)
        if record["status"] != "queued":
            return None
        record["status"] = "running"
        record = s.save("message", record)
        add_event(s.db, s.client, key, "message.started", "开始办理")
        return record


def finish(s, record, result, status, summary):
    """Commit the validated reply and terminal event atomically."""
    with s.db:
        s.db.execute("BEGIN IMMEDIATE")
        # A reassignment must not publish the result or another user's business data.
        current = s.db.execute(
            "SELECT body FROM records WHERE client=? AND type='message' AND id=?",
            (s.client, record["id"]),
        ).fetchone()
        if not current:
            raise HTTPException(404, "消息不存在")
        item = json.loads(current[0])
        if item["status"] in TERMINAL:
            return item
        try:
            s.access(active=False)
        except HTTPException:
            status, summary, result = (
                "failed",
                "客户访问权限已变更",
                {"error": "客户访问权限已变更", "error_status": 403},
            )
        scope = result.pop("_review_scope", None)
        if scope:
            latest = s.current(item["month"])
            if not latest or [latest["id"], latest["revision"]] != scope:
                if result.get("action") == "calculate":
                    result.pop("advice", None)
                    result["review_error"] = "资料已变更，请重新复核"
                    if result.get("reply"):
                        result["reply"]["text"] = result["review_error"]
                    status, summary = "needs_input", result["review_error"]
                else:
                    status, summary = "failed", "资料已变更，请重新核实"
                    result = {"error": summary, "error_status": 409}
        item.update(result, status=status, updated=now(), revision=item["revision"] + 1)
        s.db.execute(
            "UPDATE records SET body=? WHERE client=? AND type='message' AND id=?",
            (dump(item), s.client, item["id"]),
        )
        if status in ("done", "needs_input") and result.get("answer"):
            add_event(
                s.db,
                s.client,
                item["id"],
                "analysis.result",
                "已形成可核实的答复",
                {"agent": result.get("agent"), "answer": result["answer"]},
            )
        if status in ("done", "needs_input") and result.get("advice"):
            add_event(
                s.db,
                s.client,
                item["id"],
                "analysis.result",
                "已形成异常分析与核对依据",
                {
                    "agent": "shen",
                    "refs": [
                        issue["ref"] for issue in result["advice"].get("issues", [])
                    ],
                },
            )
        if status == "needs_input":
            add_event(
                s.db,
                s.client,
                item["id"],
                "human.required",
                "处理结果需要业务员核实",
                {
                    "questions": result.get("questions", []),
                    "review_questions": result.get("advice", {}).get("questions", []),
                    "review_error": result.get("review_error"),
                },
            )
        add_event(s.db, s.client, item["id"], "message." + status, summary)
        return item


def context(s, record):
    # A prior turn is reused externally only if its own text was explicitly cleared.
    # Keep only consecutive approved user messages; never include identifiable result rows.
    recent = []
    for item in reversed(turns(s, record["conversation_id"])):
        if item["id"] == record["id"]:
            continue
        if not item.get("request", {}).get("cleared"):
            break
        if item["status"] in ("done", "needs_input"):
            entry = {"user": item["text"], "action": item.get("action")}
            if item.get("answer"):
                entry["assistant"] = item["answer"]
            if item.get("questions"):
                entry["questions"] = item["questions"]
            recent.append(entry)
            if len(recent) == 3:
                break
    return list(reversed(recent))


def events(s, key, after=0):
    # Read the reply and the corresponding event from the same SQLite snapshot.
    with s.db:
        s.db.execute("BEGIN")
        message = get_message(s, key)
        rows = s.db.execute(
            "SELECT seq,body FROM chat_events WHERE client=? AND message=? AND seq>? ORDER BY seq LIMIT 200",
            (s.client, key, after),
        )
        result = [
            dict(json.loads(row["body"]), seq=row["seq"], message_id=key)
            for row in rows
        ]
    for item in result:
        if item["stage"].removeprefix("message.") in TERMINAL:
            item["message"] = message
    return result, message


def stream(client, user, key, after):
    """Read committed events with an independent connection on every poll."""
    while True:
        gen = connection()
        try:
            s = Store(next(gen), client, user)
            items, message = events(s, key, after)
        except HTTPException:
            yield 'event: error\ndata: {"error":"消息不存在或访问权限已变更"}\n\n'
            return
        finally:
            gen.close()
        for item in items:
            after = item["seq"]
            yield f"id: {after}\nevent: {item['stage']}\ndata: {dump(item)}\n\n"
        if message["status"] in TERMINAL and len(items) < 200:
            return
        if not items:
            yield ": heartbeat\n\n"
            sleep(0.5)


def recover(db):
    """A single-process restart interrupts in-flight messages; never rerun writes blindly."""
    with db:
        db.execute("BEGIN IMMEDIATE")
        for row in db.execute(
            "SELECT client,body FROM records WHERE type='message' AND json_extract(body,'$.status') IN ('queued','running')"
        ).fetchall():
            item = json.loads(row["body"])
            item.update(
                status="interrupted",
                error="服务已重启，请先检查业务状态再提交新消息",
                updated=now(),
                revision=item["revision"] + 1,
            )
            db.execute(
                "UPDATE records SET body=? WHERE client=? AND id=?",
                (dump(item), row["client"], item["id"]),
            )
            add_event(
                db, row["client"], item["id"], "message.interrupted", item["error"]
            )
