"""A conversation records its original scope and references live payroll objects."""

import re
import json
from time import monotonic
from typing import Literal, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import Field, ValidationError
from docx import Document
from .sheets import checked
from . import agents, chat
from .engine import Schema, Rule, Month, Label, Inputs
from .store import Store, scoped, check, connection, dump, now, uid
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
        "auto",
        "progress",
        "consult",
        "intake",
        "rules",
        "calculate",
        "audit",
        "explain",
        "attendance",
    ] = "auto"
    mode: Literal["images", "tables"] = "tables"
    employee: Optional[Label] = None
    day: Optional[int] = Field(default=None, ge=1, le=31)
    mark: Optional[Literal["日", "白", "休", "夜", "年"]] = None
    revision: Optional[int] = None
    execute: bool = False
    model: bool = False
    cleared: bool = False
    conversation_id: Optional[Label] = None
    request_id: Optional[Label] = None
    attachments: list[Label] = Field(default_factory=list, max_length=30)


class Conversation(Schema):
    month: Month
    title: Label = "新会话"


class ConversationMessage(Message):
    request_id: Label


@router.get("/conversations")
def list_conversations(month: Optional[Month] = None, s: Store = Depends(scoped)):
    return chat.conversations(s, month)


@router.post("/conversations", status_code=201)
def new_conversation(body: Conversation, s: Store = Depends(scoped)):
    return chat.create(s, body.month, body.title)


@router.get("/conversations/{conversation}")
def get_conversation(conversation: str, s: Store = Depends(scoped)):
    return dict(
        conversation=chat.conversation(s, conversation),
        messages=chat.turns(s, conversation),
    )


@router.get("/messages/{message_id}")
def get_message(message_id: str, s: Store = Depends(scoped)):
    return chat.get_message(s, message_id)


@router.get("/messages/{message_id}/trace")
def get_trace(message_id: str, after: int = Query(0, ge=0), s: Store = Depends(scoped)):
    items, message = chat.events(s, message_id, after)
    return dict(events=items, status=message["status"])


@router.get(
    "/messages/{message_id}/stream",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
def stream(
    message_id: str,
    after: int = Query(0, ge=0),
    last_event_id: Optional[int] = Header(None),
    s: Store = Depends(scoped),
):
    chat.get_message(s, message_id)
    return StreamingResponse(
        chat.stream(s.client, s.user, message_id, max(after, last_event_id or 0)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/conversations/{conversation}/messages", status_code=202)
def send_message(
    conversation: str,
    body: ConversationMessage,
    background: BackgroundTasks,
    s: Store = Depends(scoped),
):
    check(
        not body.conversation_id or body.conversation_id == conversation,
        "请核对会话编号",
        422,
    )
    record, accepted = chat.accept(s, body, conversation)
    if accepted:
        background.add_task(process_message, s.client, s.user, record)
    return record


def model_context(body, s, record):
    recent = chat.context(s, record)
    if not recent:
        return body.text
    return dump(
        {
            "history": recent,
            "current_user_message": body.text,
            "instruction": "只处理本轮用户请求，历史内容仅用于理解引用和上下文",
        }
    )


def route(body, text=None):
    if body.model:
        check(body.cleared, "请确认消息已经脱敏", 422)
    if body.intent != "auto":
        return body.intent
    if body.model:
        proposed = agents.suggest("route", text or body.text)["suggestion"].get(
            "action"
        )
        check(
            isinstance(proposed, str) and proposed in agents.ROUTES,
            "模型未能判断任务，请选择具体操作",
            422,
        )
        return proposed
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
    if re.search("流程|需要.*资料|如何操作|使用方法|怎么操作", body.text):
        return "consult"
    return "progress"


@router.get("/messages")
def history(month: Month, s: Store = Depends(scoped)):
    b = s.current(month)
    return dict(
        messages=[chat.message_view(s, m) for m in chat.own_messages(s, month)],
        current=brief(b) if b else None,
    )


@router.post("/messages")
def message(body: Message, s: Store = Depends(scoped)):
    # Keep the original synchronous endpoint and its result shape for existing callers.
    record, accepted = chat.accept(s, body, body.conversation_id)
    result = run_message(s, record) if accepted else record
    if result["status"] == "failed":
        raise HTTPException(result.get("error_status", 502), result["error"])
    return result


def process_message(client, user, record):
    gen = connection()
    try:
        run_message(Store(next(gen), client, user), record)
    except HTTPException as exc:
        if exc.status_code != 404:
            raise
    finally:
        gen.close()


def run_message(s, record):
    key = record["id"]
    started_at = monotonic()
    try:
        started = chat.start(s, key)
        if started is None:
            return record
        record = started
        body = Message.model_validate(record["request"])
        token = agents.trace_sink.set(
            lambda stage, summary, details: chat.event(s, key, stage, summary, details)
        )
        try:
            result = handle_message(body, s, record)
        finally:
            agents.trace_sink.reset(token)
        pending = bool(
            result.get("questions")
            or result.get("advice", {}).get("questions")
            or result.get("advice", {}).get("issues")
            or result.get("review_error")
            or (result.get("action") == "audit" and result.get("issues"))
        )
        status = "needs_input" if pending else "done"
        result["reply"] = dict(
            sender=result["agent"], text=reply_text(result), at=now()
        )
        result["elapsed_ms"] = round((monotonic() - started_at) * 1000)
        return chat.finish(
            s, record, result, status, "需要业务员确认" if pending else "处理完成"
        )
    except (HTTPException, ValueError) as exc:
        status = exc.status_code if isinstance(exc, HTTPException) else 422
        error = (
            str(exc.detail)
            if isinstance(exc, HTTPException)
            else "请核对业务输入及当前状态"
        )
        if error == "任务意图仍不明确，请补充说明或选择具体操作":
            return chat.finish(
                s,
                record,
                dict(questions=[error], reply=dict(sender="lan", text=error, at=now())),
                "needs_input",
                error,
            )
        return chat.finish(
            s, record, dict(error=error, error_status=status), "failed", error
        )
    except Exception:
        # Never disclose provider payloads or internal exception details in conversation history.
        return chat.finish(
            s,
            record,
            dict(error="消息处理未完成，请检查业务状态后重试", error_status=500),
            "failed",
            "消息处理未完成",
        )


def reply_text(result):
    if result.get("answer"):
        return result["answer"]
    if result.get("questions"):
        return "\n".join(result["questions"])
    action = result["action"]
    if action == "rules":
        return (
            "已整理规则变更草稿，请核对变更项。"
            if result.get("draft")
            else "已整理规则变更建议，请核对。"
        )
    if action == "explain":
        if result.get("detail"):
            return (
                "该员工应发工资为 "
                + str(result["detail"]["gross"])
                + " 元，详见分项及依据。"
            )
        return f"该批次 {result['result']['count']} 人，应发合计 {result['result']['total']} 元。"
    if action == "audit":
        return "已读取核对结果，请查看复核清单及相关依据。"
    state = result.get("task") or result.get("state")
    if state:
        labels = {
            "ready": "可以发起算薪",
            "images": "待识别影像",
            "tables": "待导入表格",
            "review": "待核实资料",
            "confirmed": "已确认资料",
            "audited": "已核算，待确认归档",
            "archived": "已归档",
            "paused": "已暂停",
        }
        text = "当前进度：" + labels.get(state["status"], state["status"]) + "。"
        if state.get("total") is not None:
            text += f"应发合计 {state['total']} 元。"
        if result.get("review_error"):
            text += result["review_error"]
        return text
    return "当前月份还没有核算批次。"


def handle_message(body, s, record):
    from .api import edit, Update

    s.access()
    text = model_context(body, s, record) if body.model else body.text
    action = route(body, text)
    if not body.model or body.intent != "auto":
        agents.trace(
            "thinking.policy",
            "使用直接指令或本地分派",
            task="route",
            policy="off",
            mode="off",
        )
    agent = {
        "progress": "lan",
        "consult": "lan",
        "rules": "gui",
        "calculate": "cai",
        "audit": "shen",
        "attendance": "wen",
        "intake": "wen",
        "explain": "cai",
    }[action]
    agents.trace(
        "agent.assigned",
        "已分派到对应岗位",
        agent=agent,
        action=action,
        from_agent=body.agent,
    )
    action_started = monotonic()
    b = s.current(body.month)
    response = {
        "id": record["id"],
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
            answer = agents.suggest("rules", text)
            changes, questions = rule_proposal(answer, base)
            extraction = dict(previous=base.get("id"), input=body.text, **answer)
            response["thinking"] = answer.get("thinking")
            response["sources"] = answer["suggestion"].get("sources", {})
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
        agents.trace(
            "tool.completed",
            "已整理规则变更及待核问题",
            agent=agent,
            tool="save_draft" if body.execute else "rule_proposal",
            draft=response.get("draft"),
            fields=list(changes),
            sources=response.get("sources", {}),
            questions=len(questions),
            elapsed_ms=round((monotonic() - action_started) * 1000),
        )
    elif action == "calculate":
        agents.trace(
            "tool.started",
            "核对当前批次、规则及办理权限",
            agent="cai",
            tool="dispatch",
            execute=body.execute,
        )
        response["task"] = dispatch(
            s, body.month, b["mode"] if b else body.mode, body.execute
        )
        current = s.current(body.month)
        computed = (
            body.execute
            and b
            and b["status"] == "confirmed"
            and current
            and current["status"] == "audited"
        )
        agents.trace(
            "tool.completed",
            "已完成确定性批次处理",
            agent="cai",
            tool="dispatch",
            result=response["task"],
            thinking="off",
            elapsed_ms=round((monotonic() - action_started) * 1000),
        )
        if computed:
            agents.trace(
                "agent.assigned",
                "小审核对算后结果",
                agent="shen",
                from_agent="cai",
                action="audit",
            )
            if body.model:
                try:
                    response.update(agents.review_batch(current, body.text))
                except HTTPException as exc:
                    response["review_error"] = str(exc.detail)
                    agents.trace(
                        "human.required", "模型复核未完成，请业务员核实", agent="shen"
                    )
            else:
                agents.trace(
                    "tool.completed",
                    "已执行引擎的金额与分摊核对",
                    agent="shen",
                    tool="audit",
                    balanced=current["audit"]["balanced"],
                    thinking="off",
                )
    elif action == "consult":
        if body.model:
            answer = agents.suggest("consult", text)
            response.update(
                answer=answer["suggestion"].get("answer", ""),
                questions=answer["suggestion"].get("questions", []),
                thinking=answer.get("thinking"),
            )
        else:
            response["answer"] = (
                "先核实客户已发布规则，整理当期名册、考勤、扣款、用餐及指标资料，再核对、算薪、复核并归档。"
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
        agents.trace(
            "tool.completed",
            "已修订考勤，需重新核实",
            agent="wen",
            tool="edit",
            result=response["task"],
            elapsed_ms=round((monotonic() - action_started) * 1000),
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
        agents.trace(
            "tool.completed",
            "已读取已核算结果和规则依据",
            agent="cai",
            tool="batch_result",
            batch=b["id"],
            version=b["version"],
            elapsed_ms=round((monotonic() - action_started) * 1000),
        )
        if body.model:
            # Explicitly select anonymous fields rather than sending the whole employee row.
            material = response.get("result")
            if body.employee:
                material = dict(
                    parts=row["parts"],
                    gross=row["gross"],
                    nights=row["evidence"]["nights"],
                    leave=row["evidence"]["leave"],
                    night_rate=b["rule"]["night_rate"],
                )
            answer = agents.suggest(
                "explain", dump(dict(question=text, result=material))
            )
            response.update(
                answer=answer["suggestion"].get("answer", ""),
                questions=answer["suggestion"].get("questions", []),
                thinking=answer.get("thinking"),
            )
    elif action == "audit":
        response.update(
            audit=b.get("audit") if b else None, issues=b.get("issues", []) if b else []
        )
        if body.model:
            response.update(agents.review_batch(b, body.text))
    elif action in ("attendance", "intake"):
        response["questions"] = [
            "请提供需要处理的资料，核对员工、日期和业务范围后再执行。"
        ]
    current = s.current(body.month)
    if current:
        response["batch"] = current["id"]
        response["state"] = brief(current)
    if body.model and action in ("audit", "explain") and b:
        check(
            current
            and current["id"] == b["id"]
            and current["revision"] == b["revision"],
            "资料已变更，请重新核实",
        )
        response["_review_scope"] = [b["id"], b["revision"]]
    if (
        body.model
        and action == "calculate"
        and response.get("reviewed_revision") is not None
    ):
        if (
            not current
            or current["id"] != b["id"]
            or current["revision"] != response["reviewed_revision"]
        ):
            response.pop("advice", None)
            response["review_error"] = "资料已变更，请重新复核"
        else:
            response["_review_scope"] = [current["id"], current["revision"]]
    if action == "progress":
        agents.trace(
            "tool.completed",
            "已读取当前进度",
            agent=agent,
            tool="current",
            state=response.get("state"),
            elapsed_ms=round((monotonic() - action_started) * 1000),
        )
    return response
