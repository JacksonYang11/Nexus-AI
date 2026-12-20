"""Persistent job handles for the single-process Mac deployment."""

from typing import Literal, Optional
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    UploadFile,
    HTTPException,
)
from pydantic import Field
from .store import Store, scoped, check, connection, uid
from .engine import Schema, Label
from . import agents

router = APIRouter(prefix="/v1/clients/{client}/jobs")


class Command(Schema):
    request_id: Label
    action: Literal["calculate", "route", "rules", "mapping", "audit", "consult"]
    batch: Optional[Label] = None
    revision: Optional[int] = None
    redacted_text: str = Field(default="", max_length=30000)
    cleared: bool = False


def enqueue(s, task, background, raw=None):
    with s.db:
        s.begin()
        for j in s.all("job"):
            if j["actor"] == s.user.name and j["request_id"] == task["request_id"]:
                check(
                    all(j.get(k) == v for k, v in task.items()),
                    "请求编号已被其他任务使用",
                )
                return j
        if task["action"] in ("images", "calculate"):
            b = s.fetch("batch", task["batch"])
            check(b.get("handler", s.access()) == s.user.name, "请先接管批次", 403)
            expected = "images" if raw else "confirmed"
            check(
                b["status"] == expected and b["revision"] == task["revision_input"],
                "请刷新批次",
            )
        if raw:
            task["files"] = [s.add_file("image", v) for v in raw]
        job = s.save(
            "job",
            dict(**task, id=uid(), actor=s.user.name, status="queued"),
            "job.queued",
        )
    background.add_task(worker, s.client, s.user, job["id"])
    return job


@router.post("", status_code=202)
def submit_job(body: Command, background: BackgroundTasks, s: Store = Depends(scoped)):
    if body.action == "calculate":
        check(body.batch and body.revision, "请指定批次及版本", 422)
    else:
        check(body.cleared and body.redacted_text, "请核实文本脱敏", 422)
    task = body.model_dump()
    task["revision_input"] = task.pop("revision")
    return enqueue(s, task, background)


@router.post("/images", status_code=202)
def upload_job(
    background: BackgroundTasks,
    batch: Label = Form(...),
    revision: int = Form(...),
    request_id: Label = Form(...),
    photos: list[UploadFile] = File(...),
    s: Store = Depends(scoped),
):
    from .api import upload

    check(1 <= len(photos) <= 16, "请上传 1 至 16 张影像", 422)
    raw = [upload(photo) for photo in photos]
    check(len(set(raw)) == len(raw), "影像重复")
    return enqueue(
        s,
        dict(
            request_id=request_id,
            action="images",
            batch=batch,
            revision_input=revision,
            count=len(raw),
        ),
        background,
        raw,
    )


@router.get("/{job}")
def get_job(job: str, s: Store = Depends(scoped)):
    return s.fetch("job", job)


def worker(client, user, key):
    from .api import compute, Action, lock

    gen = connection()
    db = next(gen)
    s = Store(db, client, user)
    try:
        with db:
            s.begin()
            j = s.fetch("job", key)
            if j["status"] != "queued":
                return
            j["status"] = "running"
            j = s.save("job", j, "job.running")
        if j["action"] == "images":
            recognized = {}
            for ref in j["files"]:
                recognized[ref] = agents.recognize(s.read_file(ref, "image"))
                with db:
                    s.begin()
                    j["processed"] = len(recognized)
                    j = s.save("job", j, "job.progress")
            with db:
                b = lock(s, j["batch"], j["revision_input"], "images")
                b.update(images=recognized, status="tables")
                b = s.save("batch", b, "wen.recognized")
                j["result"] = {"batch": b["id"], "revision": b["revision"]}
                j["status"] = "done"
                s.save("job", j, "job.done")
            return
        if j["action"] == "calculate":
            b = compute(j["batch"], Action(revision=j["revision_input"]), s)
            result = dict(
                batch=b["id"], revision=b["revision"], total=b["result"]["total"]
            )
        else:
            result = agents.suggest(j["action"], j["redacted_text"])
        with db:
            s.begin()
            j.update(status="done", result=result)
            s.save("job", j, "job.done")
    except Exception as exc:
        with db:
            db.execute("BEGIN IMMEDIATE")
            j = s.fetch("job", key)
            j.update(
                status="failed",
                error=exc.detail
                if isinstance(exc, HTTPException)
                else "任务未完成，请检查输入及服务",
            )
            # When the actor was reassigned, reject access rather than publish a stale result.
            db.execute(
                "UPDATE records SET body=json_set(body,'$.status','failed','$.error',?) WHERE client=? AND id=? AND type='job'",
                (j["error"], client, key),
            )
            s.log(key, "job.failed")
    finally:
        gen.close()
