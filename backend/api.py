"""Local API. A request is a single transaction, events are committed with the state."""

from calendar import monthrange
from contextlib import asynccontextmanager
from typing import Literal
from decimal import Decimal
import json
import sqlite3
from fastapi import FastAPI, Depends, UploadFile, File, Form, HTTPException, Response
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import Field, ValidationError
from docx import Document
from . import agents, sheets, workbench, dialogue, jobs, grid, chat
from .engine import (
    validate_release,
    Rule,
    Inputs,
    Month,
    Label,
    Schema,
    calculate,
    audit,
)
from .store import Store, scoped, actor, connection, check, now, uid


@asynccontextmanager
async def lifespan(app):
    gen = connection()
    try:
        chat.recover(next(gen))
    finally:
        gen.close()
    yield


app = FastAPI(title="Nexus Payroll 本地接口", version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:18837", "http://localhost:18837"],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "Last-Event-ID"],
)
root = "/v1/clients"
prefix = root + "/{client}"
batches = prefix + "/batches"
one = batches + "/{batch}"
Kind = Literal["salary", "meals"]


@app.exception_handler(ValueError)
def invalid(request, error):
    message = (
        "请核对字段类型、必填项和考勤标记"
        if isinstance(error, ValidationError)
        else str(error)
    )
    return JSONResponse(status_code=422, content={"detail": message})


def upload(f):
    data = f.file.read(12000001)
    check(0 < len(data) <= 12000000, "附件为空或超过12MB", 413)
    return data


class Client(Schema):
    name: Label


class Submission(Schema):
    month: Month
    rule: Rule
    draft: str = ""
    draft_revision: int = 0
    source: str = Field(min_length=1, max_length=15000)
    verified: list[str]
    questions: list[str] = Field(default_factory=list)


class Decision(Schema):
    approve: bool
    comment: Label


class Proposal(Schema):
    task: Literal["route", "rules", "audit", "mapping", "consult"]
    redacted_text: str = Field(min_length=1, max_length=30000)
    cleared: Literal[True]


class Start(Schema):
    month: Month
    mode: Literal["images", "tables"]


class Edit(Schema):
    revision: int
    note: str = Field(min_length=1, max_length=2000)


class Review(Edit):
    confirmed: list[str]


class Update(Edit):
    data: Inputs


class Action(Schema):
    revision: int


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get(root)
def directory(inactive: bool = False, db=Depends(connection), user=Depends(actor)):
    return [
        dict(row)
        for row in db.execute(
            """SELECT id, name, owner FROM clients LEFT JOIN client_info ON client=id
            WHERE (owner=? OR ?='manager') AND coalesce(inactive,0)=?""",
            (user.name, user.role, inactive),
        )
    ]


@app.post(root)
def create(body: Client, db=Depends(connection), user=Depends(actor)):
    user.require("clerk")
    key = uid()
    with db:
        try:
            db.execute("INSERT INTO clients VALUES(?,?,?)", (key, user.name, body.name))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "客户重名")
        db.execute(
            "INSERT INTO client_info(client,creator) VALUES(?,?)", (key, user.name)
        )
        Store(db, key, user).log(key, "client.created")
    return {"id": key, "owner": user.name, "name": body.name}


@app.get(prefix + "/events")
def events(after: int = 0, s: Store = Depends(scoped)):
    return [
        dict(r)
        for r in s.db.execute(
            "SELECT * FROM events WHERE client=? AND seq>? ORDER BY seq LIMIT 200",
            (s.client, after),
        )
    ]


@app.post(prefix + "/agents")
def propose(body: Proposal, s: Store = Depends(scoped)):
    s.access()
    result = agents.suggest(body.task, body.redacted_text)
    with s.db:
        s.begin()
        s.log(s.client, "suggested." + body.task)
    return result


@app.post(prefix + "/document")
def extract(document: UploadFile, s: Store = Depends(scoped)):
    s.user.require("clerk")
    raw = upload(document)
    word = Document(sheets.checked(raw))
    with s.db:
        s.begin()
        key = s.add_file("document", raw)
        s.log(key, "wen.document")
    return {
        "id": key,
        "paragraphs": [p.text for p in word.paragraphs],
        "tables": [
            [[c.text for c in row.cells] for row in t.rows] for t in word.tables
        ],
    }


@app.get(prefix + "/rules")
def rule_versions(s: Store = Depends(scoped)):
    return s.all("rule")


@app.post(prefix + "/rules")
def submit(body: Submission, s: Store = Depends(scoped)):
    s.user.require("clerk")
    check(
        not body.questions and set(body.verified) == set(Rule.model_fields),
        "整版核对未完成",
    )
    with s.db:
        s.begin()
        check(
            not any(r["status"] == "pending" for r in s.all("rule")), "已有待审批版本"
        )
        prior = dialogue.previous(s, body.month)
        values = body.rule.model_dump(mode="json")
        if body.draft:
            d = s.fetch("draft", body.draft)
            check(
                d["revision"] == body.draft_revision
                and d["status"] == "draft"
                and not d["questions"]
                and d["month"] == body.month
                and d["source"] == body.source
                and Rule.model_validate(d["rule"]) == body.rule
                and d["base_version"] == prior.get("id"),
                "请重新确认最新草稿",
            )
            d["status"] = "submitted"
            s.save("draft", d, "gui.sent")
        return s.save(
            "rule",
            dict(
                body.model_dump(mode="json"),
                id=uid(),
                status="pending",
                base_version=prior.get("id"),
                provenance={
                    "extraction": d.get("extraction"),
                    "resolutions": d.get("resolutions", []),
                }
                if body.draft
                else {},
                changes=dialogue.diff(prior, values),
                author=s.user.name,
            ),
            "gui.submitted",
        )


@app.post(prefix + "/rules/{version}/decision")
def decide(version: str, body: Decision, s: Store = Depends(scoped)):
    s.user.require("manager")
    with s.db:
        s.begin()
        r = s.fetch("rule", version)
        check(
            r["status"] == "pending" and r["author"] != s.user.name,
            "版本已处理或提交人自审",
        )
        if body.approve:
            validate_release(Rule.model_validate(r["rule"]))
        state = "published" if body.approve else "returned"
        r.update(status=state, approver=s.user.name, comment=body.comment)
        return s.save("rule", r, "gui." + state)


@app.post(batches)
def start(body: Start, s: Store = Depends(scoped)):

    with s.db:
        s.begin()
        existing = s.current(body.month)
        if existing:
            check(existing["mode"] == body.mode, "同月已有其他模式的批次")
            return existing
        rule = s.effective(body.month)
        item = dict(
            id=uid(),
            month=body.month,
            mode=body.mode,
            rule=rule["rule"],
            version=rule["id"],
            status="images" if body.mode == "images" else "tables",
            images={},
            history=[],
        )
        return s.save("batch", item, "lan.started")


@app.get(batches)
def listing(s: Store = Depends(scoped)):
    return [
        {k: b[k] for k in ("id", "month", "status", "revision", "updated")}
        for b in s.all("batch")
    ]


@app.get(one)
def details(batch: str, s: Store = Depends(scoped)):
    return s.fetch("batch", batch)


def lock(s, batch, revision, *states):
    s.begin()
    b = s.fetch("batch", batch)
    check(b.get("handler", s.access()) == s.user.name, "请由办理人操作或先接管", 403)
    check(
        b["revision"] == revision and b["status"] in states,
        "批次已更新或当前步骤不允许此操作",
    )
    return b


@app.post(one + "/images")
def images(
    batch: str,
    revision: int = Form(...),
    photos: list[UploadFile] = File(...),
    s: Store = Depends(scoped),
):
    check(s.fetch("batch", batch)["status"] == "images", "当前不接收影像")
    check(1 <= len(photos) <= 16, "每批支持 1 至 16 张影像")
    content = [upload(p) for p in photos]
    check(len(set(content)) == len(content), "影像重复")
    recognized = [agents.recognize(raw) for raw in content]
    with s.db:
        b = lock(s, batch, revision, "images")
        b["images"] = {
            s.add_file("image", raw): lines for raw, lines in zip(content, recognized)
        }
        b["status"] = "tables"
        return s.save("batch", b, "wen.recognized")


@app.post(one + "/images/{ref}/grid")
def attendance_grid(batch: str, ref: str, body: grid.Grid, s: Store = Depends(scoped)):
    b = s.fetch("batch", batch)
    check(b.get("handler", s.access()) == s.user.name, "非当前办理人", 403)
    check(
        b["status"] == "tables"
        and b["revision"] == body.revision
        and ref in b["images"],
        "请在导入表格前选择原图",
    )
    days = monthrange(*map(int, b["month"].split("-")))[1]
    points = grid.read_grid(s.read_file(ref, "image"), body, days)
    with s.db:
        b = lock(s, batch, body.revision, "tables")
        image = b["images"][ref]
        check("attendance" not in image, "首次逐格识别结果已保存")
        image.update(attendance=points, grid=body.model_dump(mode="json"))
        return s.save("batch", b, "wen.attendance")


class Fact(Schema):
    field: Literal[
        "rooms",
        "night_count",
        "deduction",
        "breakfast",
        "lunch",
        "dinner",
        "personal_fee",
    ]
    value: Decimal = Field(ge=0, le=1000000, decimal_places=2)
    employee: str = ""
    cross_period: bool = False
    evidence: Label


@app.post(one + "/images/{ref}/extract")
def extract_image(
    batch: str,
    ref: str,
    redacted: UploadFile,
    instructions: str = Form("提取图片事实，返回 JSON", max_length=1200),
    aliases: str = Form("{}"),
    region: str = Form("null"),
    layout: Literal["facts", "meals"] = Form("facts"),
    cross_period: bool = Form(False),
    revision: int = Form(...),
    cleared: bool = Form(False),
    s: Store = Depends(scoped),
):
    check(cleared, "须提供已脱敏且获准发送的副本", 422)
    b = s.fetch("batch", batch)
    check(b.get("handler", s.access()) == s.user.name, "非当前办理人", 403)
    check(
        b["status"] == "tables" and b["revision"] == revision and ref in b["images"],
        "请在导入月度表前选择本批原图",
    )
    check("extracted" not in b["images"][ref], "首次提取结果已保存")
    identities = json.loads(aliases)
    check(
        isinstance(identities, dict)
        and all(
            isinstance(k, str) and isinstance(v, str) for k, v in identities.items()
        ),
        "请核实匿名编号对应关系",
        422,
    )
    if layout == "meals":
        check(
            not cross_period
            and 0 < len(identities) <= 100
            and set(identities) == {f"P{n + 1}" for n in range(len(identities))}
            and all(identities.values())
            and len(set(identities.values())) == len(identities),
            "当期用餐表请按行提供从 P1 开始的不重复人员对应关系",
            422,
        )
    location = json.loads(region)
    content = agents.prepare_copy(upload(redacted), s.read_file(ref, "image"), location)

    def validate_image(suggestion):
        if layout == "meals":
            agents.meal_facts(suggestion, identities)
        else:
            facts = suggestion.get("facts", [])
            check(
                isinstance(facts, list) and 0 < len(facts) <= 1000, "图片字段无效", 422
            )
            for item in facts:
                check(isinstance(item, dict), "图片字段需要核实", 422)
                Fact.model_validate(
                    dict(
                        item,
                        employee=str(item.get("employee") or ""),
                        cross_period=cross_period,
                    )
                )

    answer = agents.suggest(
        "meals" if layout == "meals" else "image",
        instructions,
        content,
        validate=validate_image,
    )
    suggestion = answer["suggestion"]
    facts = (
        agents.meal_facts(suggestion, identities)
        if layout == "meals"
        else suggestion.get("facts")
    )
    check(isinstance(facts, list) and len(facts) <= 1000, "模型未返回有效数据", 502)
    extracted = []
    unread = []
    for item in facts:
        if layout == "meals" and item["value"] is None:
            unread.append(dict(item, employee=identities[item["employee"]]))
            continue
        if not isinstance(item, dict) or item.get("value") is None:
            continue
        alias = str(item.get("employee") or "")
        employee = identities.get(alias, alias)
        if identities and alias not in identities and item.get("field") != "rooms":
            employee = ""
        fact = Fact.model_validate(
            dict(item, employee=employee, cross_period=cross_period)
        )
        if cross_period and fact.field in ("breakfast", "lunch", "dinner"):
            continue
        extracted.append(fact.model_dump(mode="json"))
    check(extracted, "图片未提取到可核对字段，请调整裁剪或说明", 422)
    with s.db:
        b = lock(s, batch, revision, "tables")
        image = b["images"][ref]
        check("extracted" not in image, "首次提取结果已保存")
        image.update(
            extracted=extracted,
            unread=unread,
            model=answer.get("model"),
            thinking=answer.get("thinking"),
            region=location,
            layout=layout,
            instructions=instructions,
            aliases=identities,
            questions=suggestion.get("questions", []),
            redacted_copy=s.add_file("image", content),
        )
        return s.save("batch", b, "wen.extracted")


@app.get(prefix + "/files/{kind}/{key}")
def original(
    kind: Literal["image", "sheet", "document", "template"],
    key: str,
    s: Store = Depends(scoped),
):
    return Response(
        s.read_file(key, kind),
        media_type="application/octet-stream",
        headers={"Content-Disposition": "attachment", "Cache-Control": "no-store"},
    )


@app.post(one + "/tables")
def tables(
    batch: str,
    roster: UploadFile,
    attendance: UploadFile,
    deductions: UploadFile,
    meals: UploadFile,
    metrics: UploadFile,
    revision: int = Form(...),
    s: Store = Depends(scoped),
):
    initial = s.fetch("batch", batch)
    check(initial["status"] in ("tables", "review"), "请先完成影像识别")
    files = [upload(x) for x in (roster, attendance, deductions, meals, metrics)]
    try:
        data, issues, fees = sheets.intake(initial["month"], files)
    except (IndexError, KeyError, TypeError, AttributeError) as exc:
        raise HTTPException(422, "工作表格式或内容错误") from exc
    checks = agents.compare(initial["images"], data, fees)
    with s.db:
        b = lock(s, batch, revision, "tables", "review")
        if "data" in b:
            b["history"].append(
                {
                    "files": b["files"],
                    "before": b["data"],
                    "by": s.user.name,
                    "at": now(),
                }
            )
        b.update(
            files=dict(
                zip(
                    ["roster", "attendance", "deductions", "meals", "metrics"],
                    [s.add_file("sheet", f) for f in files],
                )
            ),
            data=data.model_dump(mode="json"),
            fees=fees,
            checks=checks,
            status="review",
            issues=issues + agents.image_issues(checks),
        )
        return s.save("batch", b, "wen.reconciled")


@app.put(one + "/data")
def edit(batch: str, body: Update, s: Store = Depends(scoped)):
    with s.db:
        b = lock(s, batch, body.revision, "review", "confirmed", "audited")
        check(body.data.month == b["month"], "月份不一致")
        b["history"].append(
            dict(
                before=b["data"],
                note=body.note,
                by=s.user.name,
                at=now(),
                result=b.pop("result", None),
                review=b.pop("confirmation", None),
            )
        )
        b.pop("audit", None)
        checks = agents.compare(b["images"], body.data, b["fees"])
        issues = [x for x in b["issues"] if not x.startswith("核对影像 ")]
        issues.extend(agents.image_issues(checks))
        b.pop("delta", None)
        b.update(
            data=body.data.model_dump(mode="json"),
            status="review",
            issues=issues,
            checks=checks,
        )
        return s.save("batch", b, "wen.updated")


@app.post(one + "/confirm")
def confirm(batch: str, body: Review, s: Store = Depends(scoped)):
    with s.db:
        b = lock(s, batch, body.revision, "review")
        check(set(body.confirmed) == set(b["issues"]), "仍有未核实项目")
        version = s.effective(b["month"])
        b.update(
            confirmation={
                "by": s.user.name,
                "at": now(),
                "note": body.note,
                "items": body.confirmed,
            },
            rule=version["rule"],
            version=version["id"],
            status="confirmed",
        )
        return s.save("batch", b, "shen.confirmed")


@app.post(one + "/calculate")
def compute(batch: str, body: Action, s: Store = Depends(scoped)):
    with s.db:
        b = lock(s, batch, body.revision, "confirmed")
        check(
            s.effective(b["month"])["id"] == b["version"], "适用版本已变更，请重新核实"
        )
        return run_salary(s, b)


def run_salary(s, b):
    batch = b["id"]
    check(s.effective(b["month"])["id"] == b["version"], "规则版本有变更，需重新核实")
    result = calculate(Inputs.model_validate(b["data"]), Rule.model_validate(b["rule"]))
    s.log(batch, "cai.calculated")
    b.update(result=result, audit=audit(result), status="audited")
    if b.get("parent"):
        prior = s.fetch("batch", b["parent"])["result"]
        old = {r["code"]: Decimal(r["gross"]) for r in prior["rows"]}
        new = {r["code"]: r["gross"] for r in result["rows"]}
        b["delta"] = {
            key: new.get(key, 0) - old.get(key, 0)
            for key in sorted(old.keys() | new.keys())
        }
    return s.save("batch", b, "shen.audited")


@app.post(one + "/archive")
def archive(batch: str, body: Action, s: Store = Depends(scoped)):
    s.user.require("clerk")
    with s.db:
        b = lock(s, batch, body.revision, "audited")
        check(
            s.effective(b["month"])["id"] == b["version"], "适用版本已变更，请重新核实"
        )
        templates = {}
        for t in s.all("template"):
            templates.setdefault(t["kind"], t["file"])
        months = {}
        for prior in s.all("batch"):
            if prior["status"] == "archived" and prior["month"] != b["month"]:
                months.setdefault(prior["month"], prior["id"])
        b.update(
            status="archived",
            archived_by=s.user.name,
            archived_at=now(),
            template_files=templates,
            meal_sources=months,
        )
        return s.save("batch", b, "archived")


@app.post(one + "/correct")
def correct(batch: str, body: Edit, s: Store = Depends(scoped)):
    s.user.require("clerk")
    with s.db:
        b = lock(s, batch, body.revision, "archived")
        check(not any(x.get("parent") == batch for x in s.all("batch")), "已存在修订版")
        draft = {
            k: b[k]
            for k in (
                "month",
                "rule",
                "version",
                "images",
                "mode",
                "data",
                "files",
                "issues",
                "fees",
                "checks",
            )
        }
        draft.update(
            id=uid(),
            parent=batch,
            status="review",
            reason=body.note,
            by=s.user.name,
            created=now(),
            history=[],
        )
        return s.save("batch", draft, "correction.started")


@app.post(prefix + "/templates/{kind}/preview")
def preview(
    kind: Kind,
    document: UploadFile,
    model: bool = Form(False),
    cleared: bool = Form(False),
    s: Store = Depends(scoped),
):
    s.user.require("clerk")
    info = sheets.layout(upload(document), kind)
    if model:
        check(cleared, "请确认表头可外发", 422)
        # Omit title rows and data. Only header positions and expected field names leave the server.
        headers = {
            pos: label
            for pos, label in info["labels"].items()
            if int("".join(x for x in pos if x.isdigit())) >= info["header_row"]
        }

        def validate_mapping(suggestion):
            check(
                all(
                    k in info["fields"] and type(v) is int and 1 <= v <= info["width"]
                    for k, v in suggestion["columns"].items()
                ),
                "表头映射需要核实",
                422,
            )

        result = agents.suggest(
            "mapping",
            json.dumps(
                {"headers": headers, "fields": info["fields"]}, ensure_ascii=False
            ),
            validate=validate_mapping,
        )
        proposed = result["suggestion"].get("columns", {})
        check(isinstance(proposed, dict), "表头映射结果格式错误", 502)
        info["model"] = result["model"]
        info["thinking"] = result.get("thinking")
        info["questions"] = result["suggestion"].get("questions", [])
        info["suggested"] = {
            k: v
            for k, v in proposed.items()
            if k in info["fields"] and type(v) is int and 1 <= v <= info["width"]
        }
        info["differences"] = [
            k
            for k in info["fields"]
            if info["columns"].get(k) != info["suggested"].get(k)
        ]
    return info


@app.post(prefix + "/templates/{kind}")
def template(
    kind: Kind,
    document: UploadFile,
    confirmed: bool = Form(...),
    columns: str = Form(""),
    s: Store = Depends(scoped),
):
    s.user.require("clerk")
    check(confirmed, "须确认列映射")
    content = upload(document)
    info = sheets.layout(content, kind)
    mapping = sheets.validate_layout(
        info, json.loads(columns) if columns else info["columns"]
    )
    with s.db:
        s.begin()
        key = s.add_file("template", content)
        return s.save(
            "template",
            dict(id=uid(), file=key, kind=kind, by=s.user.name, mapping=mapping),
            "template.confirmed",
        )


@app.get(one + "/export/{kind}")
def export(batch: str, kind: Kind, standard: bool = False, s: Store = Depends(scoped)):
    b = s.fetch("batch", batch)
    check(b["status"] in ("audited", "archived"), "请先完成复核")
    reports = {b["month"]: b}
    if kind == "meals":
        if "meal_sources" in b:
            for month, key in b["meal_sources"].items():
                if (
                    month[:4] == b["month"][:4]
                    and (int(month[5:]) - 1) // 3 == (int(b["month"][5:]) - 1) // 3
                ):
                    reports[month] = s.fetch("batch", key)
        else:
            for other in s.all("batch"):
                if other["status"] == "archived":
                    reports.setdefault(other["month"], other)
    if "template_files" in b:
        key = b["template_files"].get(kind)
    else:
        key = next((t["file"] for t in s.all("template") if t["kind"] == kind), None)
    content = s.read_file(key, "template") if key and not standard else None
    mapping = (
        next((t.get("mapping") for t in s.all("template") if t["file"] == key), None)
        if content
        else None
    )
    try:
        data = sheets.workbook(list(reports.values())[1:] + [b], kind, content, mapping)
    except (IndexError, KeyError, TypeError, AttributeError) as exc:
        raise HTTPException(422, "客户模板格式不支持，请核对映射") from exc
    return Response(
        data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f"attachment; filename={kind}-{b['month']}.xlsx",
            "Cache-Control": "no-store",
        },
    )


app.include_router(workbench.router)
app.include_router(dialogue.router)
app.include_router(jobs.router)
