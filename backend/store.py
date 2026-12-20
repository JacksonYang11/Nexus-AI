import json
import os
import sqlite3
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from fastapi import HTTPException, Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer


def now():
    return datetime.now(timezone.utc).isoformat()


def check(ok, message, status=409):
    if not ok:
        raise HTTPException(status, message)


@dataclass(frozen=True)
class Actor:
    name: str
    role: str

    def require(self, role):
        check(self.role == role, "当前角色无此权限", 403)


def actor(token: HTTPAuthorizationCredentials = Depends(HTTPBearer())):
    keys = json.loads(os.environ.get("NEXUS_ACCOUNTS", "{}"))
    for name, pair in keys.items():
        role, value = pair
        if len(value) >= 24 and secrets.compare_digest(
            token.credentials.encode(), value.encode()
        ):
            return Actor(name, role)
    raise HTTPException(401, "请使用有效的本机访问凭据")


def uid():
    return secrets.token_hex(12)


def dump(value):
    return json.dumps(value, ensure_ascii=False, default=str)


def connection():
    path = Path(
        os.environ.get("NEXUS_DB", Path.home() / ".nexus-payroll" / "local.sqlite3")
    )
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.touch(mode=0o600, exist_ok=True)
    db = sqlite3.connect(path, timeout=15, check_same_thread=False)
    db.executescript("""
      CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY, owner TEXT, name TEXT, UNIQUE(owner,name));
      CREATE TABLE IF NOT EXISTS client_info(
          client TEXT PRIMARY KEY,creator TEXT NOT NULL,inactive INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS seen(user TEXT,seq INTEGER,PRIMARY KEY(user,seq));
      CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, client TEXT, type TEXT, body TEXT);
      CREATE INDEX IF NOT EXISTS lookup ON records(client,type);
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, client TEXT, kind TEXT, content BLOB);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, client TEXT, actor TEXT,
          at TEXT, target TEXT, action TEXT);
      CREATE TABLE IF NOT EXISTS chat_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,
          client TEXT NOT NULL, message TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS chat_event_lookup ON chat_events(client,message,seq);
    """)
    db.row_factory = sqlite3.Row
    try:
        yield db
    finally:
        db.close()


def scoped(client: str, db=Depends(connection), user=Depends(actor)):
    row = db.execute("SELECT owner FROM clients WHERE id=?", (client,)).fetchone()
    check(
        row and (user.role == "manager" or user.name == row["owner"]),
        "无权访问此客户",
        403,
    )
    return Store(db, client, user)


class Store:
    def __init__(self, db, client, user):
        self.db, self.client, self.user = db, client, user

    def access(self, active=True):
        row = self.db.execute(
            """SELECT owner, coalesce(inactive,0) AS inactive
            FROM clients LEFT JOIN client_info ON clients.id=client_info.client
            WHERE clients.id=?""",
            (self.client,),
        ).fetchone()
        check(
            row and (self.user.role == "manager" or row["owner"] == self.user.name),
            "客户权限已变更",
            403,
        )
        check(not active or not row["inactive"], "已停用客户只可查阅")
        return row["owner"]

    def begin(self):
        self.db.execute("BEGIN IMMEDIATE")
        self.access()

    def current(self, month):
        row = self.db.execute(
            """SELECT body FROM records WHERE type='batch' AND client=?
            AND json_extract(body,'$.month')=? ORDER BY rowid DESC LIMIT 1""",
            (self.client, month),
        ).fetchone()
        return json.loads(row[0]) if row else None

    def log(self, target, action):
        self.db.execute(
            "INSERT INTO events(client,actor,at,target,action) VALUES (?,?,?,?,?)",
            (self.client, self.user.name, now(), target, action),
        )

    def fetch(self, kind, key):
        row = self.db.execute(
            "SELECT body FROM records WHERE client=? AND type=? AND id=?",
            (self.client, kind, key),
        ).fetchone()
        check(row, "记录不存在", 404)
        return json.loads(row[0])

    def all(self, kind):
        records = self.db.execute(
            "SELECT body FROM records WHERE client=? AND type=? ORDER BY rowid DESC",
            (self.client, kind),
        )
        return [json.loads(row[0]) for row in records]

    def save(self, kind, obj, action=None):
        self.access()
        obj["revision"] = obj.get("revision", 0) + 1
        obj["updated"] = now()
        self.db.execute(
            "INSERT INTO records VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
            (obj["id"], self.client, kind, dump(obj)),
        )
        if action:
            self.log(obj["id"], action)
        return json.loads(dump(obj))

    def add_file(self, kind, content):
        self.access()
        key = uid()
        self.db.execute(
            "INSERT INTO files VALUES (?,?,?,?)", (key, self.client, kind, content)
        )
        return key

    def read_file(self, key, kind):
        row = self.db.execute(
            "SELECT content FROM files WHERE client=? AND id=? AND kind=?",
            (self.client, key, kind),
        ).fetchone()
        check(row, "附件不存在", 404)
        return row[0]

    def effective(self, month):
        candidates = [
            r
            for r in self.all("rule")
            if r["status"] == "published" and r["month"] <= month
        ]
        check(candidates, "当月无已发布规则")
        return max(candidates, key=lambda r: (r["month"], r["updated"]))
