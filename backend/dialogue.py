"""A conversation records its original scope and references live payroll objects."""

import re
import json
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, ValidationError
from docx import Document
from .sheets import checked
from . import agents
from .engine import Schema, Rule, Month, Label, Inputs
from .store import Store, scoped, check, uid
from .workbench import brief, dispatch

router = APIRouter(prefix="/v1/clients/{client}")


def previous(s, month):
    return max(
        (
            r
            for r in s.all("rule")
            if r["status"] == "published" and r["month"] <= month
        ),
        key=lambda r: (r["month"], r["updated"]),
        default={},
    )


def diff(previous, rule):
    before = previous.get("rule", {})
    return {
        key: {"before": before.get(key), "after": value}
        for key, value in rule.items()
        if value != before.get(key)
    }


class Draft(Schema):
    month: Month
    source: str = Field(min_length=1, max_length=15000)
    rule: dict
    questions: list[str] = Field(default_factory=list)
    id: Optional[Label] = None
    revision: int = 0
    resolution: str = Field(default="", max_length=2000)


@router.get("/drafts")
def drafts(s: Store = Depends(scoped)):
    return s.all("draft")


@router.post("/drafts")
def draft(body: Draft, s: Store = Depends(scoped)):
    return save_draft(body, s)


def save_draft(body, s, extraction=None):
    s.user.require("clerk")
    with s.db:
        s.begin()
        base = previous(s, body.month)
        existing = s.fetch("draft", body.id) if body.id else {}
        check(
            not existing
            or (
                existing["revision"] == body.revision
                and existing["status"] == "draft"
                and existing["base_version"] == base.get("id")
                and existing["month"] == body.month
            ),
            "草稿已变更或原规则已更新",
        )
        if extraction:
            check(
                base.get("id") == extraction["previous"],
                "提取期间规则已变化，请重新核对",
            )
        if existing.get("extraction"):
            check(existing["source"] == body.source, "请保留规则提取来源")
            if set(existing["questions"]) - set(body.questions):
                check(body.resolution, "请记录待确认问题的处理依据")
        values = dict(existing.get("rule", base.get("rule", {})), **body.rule)
        if not body.questions:
            values = Rule.model_validate(values).model_dump(mode="json")
        item = dict(
            id=body.id or uid(),
            status="draft",
            revision=body.revision,
            month=body.month,
            source=body.source,
            questions=body.questions,
            author=s.user.name,
            base_version=base.get("id"),
            rule=values,
            changes=diff(base, values),
        )
        if extraction or existing.get("extraction"):
            item["extraction"] = extraction or existing["extraction"]
            item["resolutions"] = existing.get("resolutions", [])
            if body.resolution:
                item["resolutions"].append(dict(note=body.resolution, by=s.user.name))
        return s.save("draft", item, "gui.draft")


class DocumentRules(Schema):
    month: Month
    cleared: Literal[True]
    redacted_text: str = Field(min_length=1, max_length=15000)


class Sections(Schema):
    month: Month
    cleared: Literal[True]
    paragraphs: dict[int, str] = Field(min_length=1, max_length=150)


class Citation(Schema):
    refs: list[int] = Field(min_length=1, max_length=150)


class Step(Citation):
    item: Label
    method: str = Field(min_length=1, max_length=2000)
    inputs: list[Label]


class Question(Citation):
    question: str = Field(min_length=1, max_length=1000)


class Analysis(Schema):
    steps: list[Step] = Field(max_length=150)
    questions: list[Question] = Field(max_length=150)


@router.post("/documents/{document}/analysis")
def analyze(document: str, body: Sections, s: Store = Depends(scoped)):
    """梳理不同客户的制度。只发送选定的原文片段，不自动生成生效规则。"""
    s.user.require("clerk")
    s.access()
    original = Document(checked(s.read_file(document, "document")))
    paragraphs = [p.text for p in original.paragraphs]
    for n, text in body.paragraphs.items():
        check(
            1 <= n <= len(paragraphs) and text and text in paragraphs[n - 1],
            "请按原件段落编号提供可外发的连续摘录",
            422,
        )
    payload = json.dumps(body.paragraphs, ensure_ascii=False, sort_keys=True)
    check(len(payload) <= 15000, "请分段核实制度", 422)
    answer = agents.suggest("analysis", payload)
    try:
        result = Analysis.model_validate(answer["suggestion"])
    except ValidationError as exc:
        raise HTTPException(502, "制度分析缺少项目、问题或条款依据") from exc
    items = result.steps + result.questions
    refs = {n for item in items for n in item.refs}
    check(refs and refs <= body.paragraphs.keys(), "制度分析引用了未提供的段落", 502)
    answer["suggestion"] = result.model_dump(mode="json")
    record = dict(
        id=uid(),
        document=document,
        month=body.month,
        author=s.user.name,
        paragraphs=body.paragraphs,
        unreferenced=sorted(body.paragraphs.keys() - refs),
        **answer,
    )
    with s.db:
        s.begin()
        return s.save("analysis", record, "gui.analyzed")


@router.get("/documents/{document}/analysis")
def analyses(document: str, s: Store = Depends(scoped)):
    s.read_file(document, "document")
    return [item for item in s.all("analysis") if item["document"] == document]


def rule_proposal(answer, base):
    payload = answer["suggestion"]
    values = payload.get("rule", {})
    questions = payload.get("questions", [])
    check(
        isinstance(values, dict)
        and isinstance(questions, list)
        and all(isinstance(q, str) for q in questions),
        "模型未返回规则对象及问题列表",
        502,
    )
    changes = {}
    questions = list(questions)
    for k, v in values.items():
        if k not in Rule.model_fields:
            questions.append(f"需人工核实的规则项 {k}")
        elif v is not None:
            changes[k] = v
    if base and isinstance(changes.get("base"), dict):
        changes["base"] = {**base["rule"]["base"], **changes["base"]}
    if base:
        for field in ("excluded", "holiday_by_base", "tiers", "meal_rates"):
            if changes.get(field) == []:
                changes.pop(field)
                questions.append(f"请明确是否清空 {field} 规则")
    if not changes:
        questions.append("请确认变更内容和适用范围")
    try:
        Rule.model_validate({**base.get("rule", {}), **changes})
    except ValidationError as exc:
        for err in exc.errors():
            questions.append(
                "请核实字段 " + ".".join(map(str, err["loc"]))
                if err["loc"]
                else str(err["msg"])
            )
    return changes, list(dict.fromkeys(questions))


@router.post("/documents/{document}/rules")
def propose_document(document: str, body: DocumentRules, s: Store = Depends(scoped)):
    s.user.require("clerk")
    s.access()
    original = Document(checked(s.read_file(document, "document")))
    base = previous(s, body.month)
    answer = agents.suggest("rules", body.redacted_text)
    changes, questions = rule_proposal(answer, base)
    extraction = dict(
        previous=base.get("id"),
        document=document,
        paragraph_count=len(original.paragraphs),
        input=body.redacted_text,
        **answer,
    )
    return save_draft(
        Draft(source=document, month=body.month, rule=changes, questions=questions),
        s,
        extraction,
    )


class Message(Schema):
    month: Month
    text: str = Field(min_length=1, max_length=3000)
    agent: Literal["lan", "wen", "gui", "cai", "shen"] = "lan"
    intent: Literal[
        "auto", "progress", "rules", "calculate", "audit", "explain", "attendance"
    ] = "auto"
    mode: Literal["images", "tables"] = "tables"
    employee: Optional[Label] = None
    day: Optional[int] = Field(default=None, ge=1, le=31)
    mark: Optional[Literal["日", "白", "休", "夜", "年"]] = None
    revision: Optional[int] = None
    execute: bool = False
    model: bool = False
    cleared: bool = False


def route(body):
    if body.model:
        check(body.cleared, "请确认消息已经脱敏", 422)
    if body.intent != "auto":
        return body.intent
    if body.model:
        proposed = agents.suggest("route", body.text)["suggestion"].get("action")
        check(isinstance(proposed, str), "模型未能判断任务，请选择具体操作", 502)
        return {
            "intake": "intake",
            "attendance": "attendance",
            "explain": "explain",
            "rules": "rules",
            "calculate": "calculate",
            "audit": "audit",
        }.get(proposed, "progress")
    if re.search("怎么[算来]|依据|明细|解释|哪几天", body.text):
        return "explain"
    if re.search("调整|改发|规则|改成|改为", body.text):
        return "rules"
    if re.search("考勤|补录", body.text):
        return "attendance"
    if re.search("算薪|核算|算一下|算一遍", body.text):
        return "calculate"
    if re.search("异常|复核", body.text):
        return "audit"
    return "progress"


@router.get("/messages")
def history(month: Month, s: Store = Depends(scoped)):
    b = s.current(month)
    return dict(
        messages=[m for m in reversed(s.all("message")) if m["month"] == month],
        current=brief(b) if b else None,
    )


@router.post("/messages")
def message(body: Message, s: Store = Depends(scoped)):
    from .api import edit, Update

    s.access()
    action = route(body)
    agent = {
        "progress": "lan",
        "rules": "gui",
        "calculate": "cai",
        "audit": "shen",
        "attendance": "wen",
        "intake": "wen",
        "explain": "cai",
    }[action]
    b = s.current(body.month)
    response = {
        "id": uid(),
        "from_agent": body.agent,
        "agent": agent,
        "author": s.user.name,
        "month": body.month,
        "text": body.text,
        "action": action,
    }
    if action == "rules":
        s.user.require("clerk")
        extraction = None
        base = previous(s, body.month)
        if body.model:
            answer = agents.suggest("rules", body.text)
            changes, questions = rule_proposal(answer, base)
            extraction = dict(previous=base.get("id"), input=body.text, **answer)
        else:
            rate = re.search(r"夜(?:班|餐).*?(\d+(?:\.\d{1,2})?)\s*元", body.text)
            changes = {"night_rate": rate.group(1)} if rate else {}
            questions = [] if rate else ["请补充调整的字段和取值"]
        if not previous(s, body.month) and set(changes) != set(Rule.model_fields):
            questions.append("请补充完整的首版制度")
        if body.execute:
            response["draft"] = save_draft(
                Draft(
                    month=body.month,
                    source=body.text,
                    rule=changes,
                    questions=questions,
                ),
                s,
                extraction,
            )["id"]
        response.update(proposal=changes, questions=questions)
    elif action == "calculate":
        response["task"] = dispatch(
            s, body.month, b["mode"] if b else body.mode, body.execute
        )
    elif action == "attendance" and body.execute:
        check(
            b and b.get("data") and body.employee and body.day and body.mark,
            "请先导入名册和月度表，再选择员工、日期和班次",
        )
        check(b["revision"] == body.revision, "请核对最新批次")
        data = Inputs.model_validate(b["data"])
        p = next((p for p in data.employees if p.code == body.employee), None)
        check(p and body.day <= len(p.days), "请核对工号与日期", 422)
        p.days[body.day - 1] = body.mark
        p.sources.append("message:" + response["id"])
        response["task"] = brief(
            edit(b["id"], Update(revision=body.revision, data=data, note=body.text), s)
        )
    elif action == "explain":
        check(b and "result" in b, "还没有核算结果")
        if body.employee:
            row = next(
                (x for x in b["result"]["rows"] if x["code"] == body.employee), None
            )
            check(row, "该批次查不到此工号", 404)
            response.update(
                detail=row, version=b["version"], night_rate=b["rule"]["night_rate"]
            )
        else:
            response["result"] = dict(
                total=b["result"]["total"], count=b["result"]["count"]
            )
    elif action == "audit":
        response.update(
            audit=b.get("audit") if b else None, issues=b.get("issues", []) if b else []
        )
        if body.model:
            response.update(agents.review_batch(b, body.text))
    current = s.current(body.month)
    if current:
        response["batch"] = current["id"]
        response["state"] = brief(current)
    with s.db:
        s.begin()
        if action == "audit" and body.model and b:
            latest = s.current(body.month)
            check(
                latest
                and latest["id"] == b["id"]
                and latest["revision"] == b["revision"],
                "资料已变更，请重新复核",
            )
        return s.save("message", response, agent + ".reply")
