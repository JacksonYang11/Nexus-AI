"""Isolated loopback integration tests. No provider requests or permanent records."""

import json
import os
from pathlib import Path
import secrets
import socket
import threading
import tempfile
import time
from unittest import TestCase
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import quote
from io import BytesIO

from openpyxl import load_workbook
from PIL import Image, PngImagePlugin
import uvicorn
from .api import app

ROOT = Path(__file__).resolve().parents[1]
GROSS = [
    4418.58,
    3764.25,
    4538.58,
    4553.59,
    4250,
    5049.37,
    5049.37,
    5049.37,
    5064.36,
    4137.53,
    4230,
]


class Flow(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.accounts = {
            u: [r, secrets.token_urlsafe(30)]
            for u, r in [("one", "clerk"), ("other", "clerk"), ("boss", "manager")]
        }
        env = patch.dict(
            os.environ,
            NEXUS_DB=folder.name + "/test.db",
            NEXUS_ACCOUNTS=json.dumps(self.accounts),
            NEXUS_PROVIDER="disabled",
        )
        env.start()
        self.addCleanup(env.stop)
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        self.base = "http://127.0.0.1:%d" % sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
        worker = threading.Thread(
            target=server.run, kwargs={"sockets": [sock]}, daemon=True
        )
        worker.start()

        def finish():
            server.should_exit = True
            worker.join(5)
            sock.close()

        self.addCleanup(finish)
        for _ in range(200):
            if server.started:
                break
            time.sleep(0.01)
        self.assertTrue(server.started)

    def api(self, path, data=None, who="one", status=200, files=None, method=None):
        headers = {"Authorization": "Bearer " + self.accounts[who][1]}
        raw = None
        if files:
            token = secrets.token_hex()
            headers["Content-Type"] = "multipart/form-data; boundary=" + token
            body = []
            for key, value in data.items():
                body.append(
                    f'--{token}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
                )
            for key, file in files:
                body.extend(
                    [
                        f'--{token}\r\nContent-Disposition: form-data; name="{key}"; filename="upload{file.suffix}"\r\n\r\n'.encode(),
                        file.read_bytes(),
                        b"\r\n",
                    ]
                )
            raw = b"".join(body) + f"--{token}--\r\n".encode()
        elif data is not None:
            headers["Content-Type"] = "application/json"
            raw = json.dumps(data).encode()
        try:
            res = urlopen(
                Request(
                    self.base + quote(path, safe="/?=&"), raw, headers, method=method
                ),
                timeout=180,
            )
        except HTTPError as err:
            res = err
        with res:
            content = res.read()
            self.assertEqual(res.status, status, (path, content[:300]))
            if res.headers.get_content_type() == "application/json":
                return json.loads(content)
            return content

    def test_both(self):
        outputs = []
        for mode, folder in [("tables", "A单位优化数据"), ("images", "A单位")]:
            with self.subTest(mode=mode):
                outputs.append(self.run_company(mode, folder))
        if len(outputs) == 2:
            self.assertEqual(outputs[0], outputs[1])

    def run_company(self, mode, folder):
        source = ROOT / "测试用薪酬数据" / folder

        def file(word):
            return next(source.rglob("*" + word + "*.xlsx"))

        api = self.api
        client = "/v1/clients/" + api("/v1/clients", {"name": folder})["id"]
        api(client + "/events", who="other", status=403)
        api(
            client + "/agents",
            dict(task="rules", cleared=True, redacted_text="标准"),
            status=503,
        )
        doc = api(
            client + "/document", {}, files=[("document", next(source.rglob("*.docx")))]
        )
        self.assertIn("15*", "".join(doc["paragraphs"]))
        month = "2026-08"
        spec = json.loads((ROOT / "backend/a_rules.json").read_text())
        payload = dict(rule=spec, month=month, source=doc["id"], verified=list(spec))
        api(client + "/rules", dict(payload, questions=["待核实"]), status=409)

        def publish():
            v = api(client + "/rules", payload)
            decision = client + "/rules/" + v["id"] + "/decision"
            approval = dict(approve=True, comment="核对通过")
            api(decision, approval, status=403)
            api(decision, approval, "boss")
            api(decision, approval, "boss", 409)

        init = dict(mode=mode, month=month)
        api(client + "/batches", init, status=409)
        publish()
        b = api(client + "/batches", init)
        self.assertEqual(b["id"], api(client + "/batches", init)["id"])
        path = client + "/batches/" + b["id"]
        files = list(
            zip(
                ["roster", "attendance", "deductions", "meals", "metrics"],
                map(file, ["主数据", "考勤", "扣款", "用餐", "月度指标"]),
            )
        )
        if mode == "images":
            api(path + "/tables", dict(revision=1), files=files, status=409)
            images = [
                ("photos", p)
                for p in sorted(source.rglob("*"))
                if p.suffix in (".jpg", ".png")
            ]
            request = dict(revision=1, request_id="first-images", batch=b["id"])
            job = api(client + "/jobs/images", request, files=images, status=202)
            self.assertEqual(
                api(client + "/jobs/images", request, files=images, status=202)["id"],
                job["id"],
            )
            finished = self.wait_for_job(client, job)
            self.assertEqual(finished["processed"], 6)
            b = api(path)
            self.assertEqual(len(b["images"]), 6)
            ref = next(iter(b["images"]))
            url = path + "/images/" + ref + "/extract"
            note = {"cleared": "true", "revision": b["revision"]}
            copy = [("redacted", images[0][1])]
            api(url, dict(note, cleared="false"), files=copy, status=422)
            api(url, note, files=copy, status=422)
            redacted = Path(os.environ["NEXUS_DB"]).with_suffix(".png")
            Image.new("RGB", (32, 32), "white").save(redacted)
            copy = [("redacted", redacted)]
            api(url, note, files=copy, status=503)
            self.assertEqual(api(path)["images"], b["images"])
            with patch(
                "backend.agents.suggest",
                return_value={
                    "suggestion": {
                        "facts": [
                            {"field": "rooms", "value": 796, "evidence": "房间数"}
                        ]
                    }
                },
            ):
                b = api(url, note, files=copy)
            self.assertEqual(b["images"][ref]["extracted"][0]["value"], "796")
            self.assertTrue(all(v["lines"] for v in b["images"].values()))
        b = api(path + "/tables", dict(revision=b["revision"]), files=files)
        if mode == "images":
            self.assertTrue(
                any(
                    c.get("field") == "rooms" and c["status"] == "conflict"
                    for c in b["checks"]
                )
            )
            self.assertTrue(
                any(
                    c.get("image") == 797 and c["status"] == "match"
                    for c in b["checks"]
                )
            )
        api(path + "/calculate", {"revision": b["revision"]}, status=409)
        api(
            path + "/confirm",
            dict(revision=b["revision"], note="核实", confirmed=[]),
            status=409,
        )

        def finish(url, state):
            # Test fixture exercises the human gate, not evidence of a real sign-off.
            confirmed = api(
                url + "/confirm",
                dict(
                    revision=state["revision"],
                    note="按测试口径逐项确认",
                    confirmed=state["issues"],
                ),
            )
            rev = dict(revision=confirmed["revision"])
            run = api(url + "/calculate", rev)
            api(url + "/calculate", rev, status=409)
            api(
                url + "/archive", dict(revision=run["revision"]), who="boss", status=403
            )
            return api(url + "/archive", dict(revision=run["revision"]))

        for category, title in [("salary", "月度费用"), ("meals", "季度劳务")]:
            api(
                client + "/templates/" + category,
                {"confirmed": "true"},
                files=[("document", file(title))],
            )
        b = finish(path, b)
        self.assertEqual(b["result"]["total"], "50105.00")
        self.assertEqual([float(r["gross"]) for r in b["result"]["rows"]], GROSS)
        self.assertEqual(
            sum(len(r["evidence"]["nights"]) for r in b["result"]["rows"]), 61
        )
        for category in ("salary", "meals"):
            url = path + "/export/" + category
            standard = load_workbook(BytesIO(api(url + "?standard=true")))
            self.assertIn(month, standard.sheetnames)
            output = load_workbook(BytesIO(api(url)))
            ws = output[month]
            self.assertTrue(ws.merged_cells.ranges)
            start, end, width = (5, 16, 12) if category == "salary" else (4, 15, 10)
            for i in range(start, end + 1):
                for j in range(1, width + 1):
                    self.assertEqual(
                        ws.cell(i, j).value, standard[month].cell(i, j).value
                    )
            if category == "salary":
                self.assertEqual([ws.cell(i, 12).value for i in range(5, 16)], GROSS)
                self.assertEqual(ws["L16"].value, 50105)
                self.assertTrue(
                    all(
                        ws.cell(i, j).value is None
                        for i in range(5, 17)
                        for j in range(13, 33)
                    )
                )
            else:
                self.assertIn("缺少", output["2026-07"]["A1"].value)
                self.assertEqual(ws["J15"].value, 1453.9)
        spec["night_rate"] = 20
        publish()
        correction = dict(revision=b["revision"], note="夜餐标准调整")
        updated = api(path + "/correct", correction)
        api(path + "/correct", correction, status=409)
        revised = finish(client + "/batches/" + updated["id"], updated)
        self.assertEqual(revised["result"]["total"], "50410.00")
        self.assertEqual(
            float(revised["delta"][revised["data"]["employees"][1]["code"]]), 20
        )
        self.assertEqual(api(path)["result"], b["result"])
        self.assertEqual(api(client + "/events")[-1]["action"], "archived")
        print(folder, "11/11 matched, 50105.00 -> 50410.00, both xlsx verified")
        return [
            {k: row[k] for k in ("code", "parts", "gross", "meals", "meal_total")}
            for row in b["result"]["rows"]
        ]

    def test_image_copy_and_meals(self):
        from .agents import prepare_copy, meal_facts
        from fastapi import HTTPException

        raw, copy = BytesIO(), BytesIO()
        Image.new("RGB", (20, 20), "white").save(raw, "PNG")
        meta = PngImagePlugin.PngInfo()
        meta.add_text("Comment", "private")
        Image.new("RGB", (10, 10), "white").save(copy, "PNG", pnginfo=meta)
        clean = prepare_copy(copy.getvalue(), raw.getvalue(), [0, 0, 10, 10])
        self.assertFalse(Image.open(BytesIO(clean)).info)
        with self.assertRaises(ValueError):
            prepare_copy(copy.getvalue(), raw.getvalue(), [0, 0, 21, 10])
        with self.assertRaises(HTTPException):
            meal_facts({"rows": [[1, 2, 3, 4]]}, {"P1": "one", "P2": "two"})
        facts = meal_facts({"rows": [[1, None, 0, 3]]}, {"P1": "one"})
        self.assertEqual(
            [f["field"] for f in facts],
            ["breakfast", "lunch", "dinner", "personal_fee"],
        )
        self.assertIsNone(facts[1]["value"])
        self.assertEqual(facts[2]["value"], 0)

    def setup_client(self, name):
        api = self.api
        key = api("/v1/clients", {"name": name})["id"]
        url = "/v1/clients/" + key
        rule = json.loads((ROOT / "backend/a_rules.json").read_text())
        v = api(
            url + "/rules",
            dict(month="2026-08", rule=rule, source="制度", verified=list(rule)),
        )
        api(
            url + "/rules/" + v["id"] + "/decision",
            dict(approve=True, comment="已核对"),
            "boss",
        )
        return key, url

    def test_assignment(self):
        api = self.api
        key, c = self.setup_client("权限")
        api(c + "/assign", {"owner": "other"}, "boss")
        api(c + "/batches", status=403)
        api(c + "?confirm_name=权限", who="other", method="DELETE", status=403)
        b = api(c + "/batches", dict(month="2026-08", mode="tables"), who="boss")
        url = c + "/batches/" + b["id"] + "/transition"

        def change(action, version, user, status=200):
            return api(
                url,
                dict(action=action, revision=version, reason="接手办理"),
                user,
                status,
            )

        change("take", 1, "other", 403)
        change("take", 1, "boss")
        change("pause", 2, "other", 403)
        change("pause", 2, "boss")
        change("return", 3, "boss")
        change("resume", 3, "other", 409)
        self.assertEqual(change("resume", 4, "other")["status"], "tables")
        api(c + "/disable", {}, "other", 409)
        self.assertEqual(api("/v1/workbench?month=2026-08", who="other")["projects"], 1)
        self.assertEqual(api("/v1/workbench?month=2026-09", who="other")["projects"], 0)
        event = api("/v1/notifications", who="other")[-1]["seq"]
        api(f"/v1/notifications/{event}/read", {}, who="other")
        self.assertFalse(api("/v1/notifications", who="other")[-1]["unread"])
        self.assertTrue(api("/v1/notifications", who="boss")[-1]["unread"])

    def test_draft_and_message(self):
        api = self.api
        key, c = self.setup_client("规则")
        request = dict(month="2026-09", text="夜餐补助改成每班18元", execute=True)
        answer = api(c + "/messages", request)
        self.assertEqual(answer["agent"], "gui")
        d = api(c + "/drafts")[0]
        self.assertEqual(d["changes"]["night_rate"]["after"], "18")
        data = dict(
            month=d["month"],
            source=d["source"],
            draft=d["id"],
            draft_revision=d["revision"],
            rule=d["rule"],
            verified=list(d["rule"]),
        )
        api(c + "/rules", dict(data, draft_revision=0), status=409)
        pending = api(c + "/rules", data)
        self.assertEqual(
            api("/v1/workbench?month=2026-08", who="boss")["todos"][0]["target"],
            pending["id"],
        )
        api(
            c + "/rules/" + pending["id"] + "/decision",
            dict(approve=False, comment="生效期有误"),
            "boss",
        )
        self.assertEqual(
            api("/v1/workbench?month=2026-08")["todos"][0]["reason"], "生效期有误"
        )
        api(c + "/rules", data, status=409)
        self.assertEqual(
            api(c + "/messages?month=2026-09")["messages"][0]["id"], answer["id"]
        )
        api(c + "/messages", dict(request, model=True), status=422)

    def test_dispatch_and_attendance(self):
        api = self.api
        key, c = self.setup_client("批量办理")
        missing = api("/v1/clients", {"name": "缺规则"})["id"]
        items = [dict(client=x, mode="tables") for x in [key, missing, key]]
        params = dict(month="2026-08", items=items)
        result = api("/v1/dispatch", params)["results"]
        self.assertEqual(result[missing]["status"], "blocked")
        self.assertEqual(result[key]["status"], "ready")
        self.assertEqual(api(c + "/batches"), [])
        params["execute"] = True
        b = api("/v1/dispatch", params)["results"][key]
        path = c + "/batches/" + b["batch"]
        folder = ROOT / "测试用薪酬数据/A单位优化数据"
        files = [
            (k, next(folder.rglob("*" + v + "*.xlsx")))
            for k, v in zip(
                ["roster", "attendance", "deductions", "meals", "metrics"],
                ["主数据", "考勤", "扣款", "用餐", "月度指标"],
            )
        ]
        state = api(path + "/tables", dict(revision=1), files=files)

        def verify(state):
            return api(
                path + "/confirm",
                dict(
                    revision=state["revision"], note="核实", confirmed=state["issues"]
                ),
            )

        verify(state)
        results = api("/v1/dispatch", params)["results"]
        self.assertEqual(results[key]["total"], "50105.00")
        self.assertEqual(results[key], api("/v1/dispatch", params)["results"][key])
        self.assertEqual(len(api(c + "/batches")), 1)
        current = api(path)
        code = current["data"]["employees"][0]["code"]
        m = dict(month="2026-08", employee=code, agent="wen", text="查看夜餐明细")
        detail = api(c + "/messages", m)
        self.assertEqual(detail["detail"]["gross"], "4418.58")
        self.assertEqual(current["revision"], api(path)["revision"])
        api(
            c + "/messages",
            dict(
                m,
                execute=True,
                text="补录考勤",
                revision=current["revision"],
                day=1,
                mark="夜",
            ),
        )
        self.assertEqual(
            api(c + "/messages?month=2026-08")["current"]["status"], "review"
        )
        api(path + "/export/salary", status=409)
        state = verify(api(path))
        result = api("/v1/dispatch", params)["results"][key]
        self.assertEqual(result["total"], "50120.00")
        api(path + "/archive", dict(revision=result["revision"]))
        api(c + "?confirm_name=批量办理", method="DELETE", status=409)
        api(c + "/disable", {})
        self.assertEqual(api("/v1/clients?inactive=true")[0]["id"], key)
        self.assertNotIn(key, [row["id"] for row in api("/v1/clients")])
        self.assertEqual(api(path)["status"], "archived")
        api(c + "/batches", dict(month="2026-09", mode="tables"), status=409)

    def test_model_transport(self):
        from .agents import suggest

        with patch.dict(
            os.environ,
            NEXUS_PROVIDER="bailian",
            DASHSCOPE_API_KEY=secrets.token_hex(20),
        ):
            with patch("backend.agents.urlopen") as call:
                call.return_value.__enter__.return_value.read.return_value = json.dumps(
                    {
                        "choices": [
                            {"message": {"content": json.dumps({"action": "rules"})}}
                        ]
                    }
                ).encode()
                self.assertEqual(
                    suggest("route", "核对制度")["suggestion"]["action"], "rules"
                )
                self.assertEqual(
                    json.loads(call.call_args.args[0].data)["messages"][1]["content"],
                    "核对制度",
                )
                call.side_effect = TimeoutError()
                with self.assertRaises(Exception) as err:
                    suggest("audit", "分析异常")
                self.assertEqual(err.exception.status_code, 502)

    def test_thinking_policy_and_retry(self):
        from .agents import suggest

        requests = []
        with (
            patch.dict(
                os.environ,
                NEXUS_PROVIDER="bailian",
                NEXUS_REASONING_PROVIDER="deepseek",
                NEXUS_MODEL="qwen-plus",
                DASHSCOPE_API_KEY="test",
                DEEPSEEK_API_KEY="test",
            ),
            patch("backend.agents.urlopen") as call,
        ):

            def replies(values):
                def send(req, **kwargs):
                    requests.append(json.loads(req.data))
                    response = call.return_value.__enter__.return_value
                    response.read.return_value = json.dumps(
                        {
                            "choices": [
                                {
                                    "message": {
                                        "content": json.dumps(next(values)),
                                        "reasoning_content": "不得保存的内部推理",
                                    }
                                }
                            ]
                        }
                    ).encode()
                    return call.return_value

                call.side_effect = send

            replies(
                iter(
                    [{"action": "progress", "complexity": "simple", "uncertain": False}]
                )
            )
            result = suggest("route", "查进度")
            self.assertEqual(result["thinking"]["mode"], "off")
            self.assertFalse(requests[-1]["enable_thinking"])
            self.assertEqual(len(requests), 1)

            replies(iter([{"rule": {"night_rate": 18}, "questions": []}]))
            result = suggest("rules", "调整夜餐")
            self.assertEqual(requests[-1]["thinking"], {"type": "enabled"})
            self.assertEqual(result["thinking"]["policy"], "on")
            self.assertNotIn("不得保存", json.dumps(result, ensure_ascii=False))

            replies(
                iter(
                    [
                        {"complexity": "simple"},
                        {"columns": {"gross": 0}},
                        {"columns": {"gross": 12}, "questions": []},
                    ]
                )
            )
            result = suggest("mapping", "工资表")
            self.assertEqual(
                [r["enable_thinking"] for r in requests[-3:]], [False, False, True]
            )
            self.assertNotIn("response_format", requests[-1])
            self.assertEqual(result["suggestion"]["columns"], {"gross": 12})

            replies(
                iter(
                    [
                        {"complexity": "complex", "reason": "有冲突"},
                        {"answer": "需要核对", "questions": ["适用范围？"]},
                    ]
                )
            )
            result = suggest("consult", "复杂咨询")
            self.assertEqual(
                [r["enable_thinking"] for r in requests[-2:]], [False, True]
            )
            self.assertEqual(result["suggestion"]["questions"], ["适用范围？"])

    def test_conversations_and_stream(self):
        api = self.api
        _, c = self.setup_client("会话隔离")
        a = api(
            c + "/conversations", {"month": "2026-08", "title": "第一条"}, status=201
        )
        b = api(
            c + "/conversations", {"month": "2026-08", "title": "第二条"}, status=201
        )
        path = c + "/conversations/" + a["id"]
        payload = dict(
            month="2026-08",
            text="普通咨询",
            intent="consult",
            model=True,
            cleared=True,
            request_id="req-1",
        )
        entered = threading.Event()
        release = threading.Event()

        def consult(task, text):
            entered.set()
            self.assertTrue(release.wait(10))
            return dict(
                suggestion=dict(answer="请核对资料", questions=[]),
                thinking={"policy": "auto"},
            )

        with patch("backend.agents.suggest", side_effect=consult) as call:
            message = api(path + "/messages", payload, status=202)
            self.assertTrue(entered.wait(5))
            key = message["id"]
            msg = c + "/messages/" + key
            try:
                self.assertEqual(api(msg)["status"], "running")
                self.assertEqual(
                    api(path + "/messages", payload, status=202)["id"], key
                )
                api(
                    path + "/messages",
                    dict(payload, text="重复编号的不同消息"),
                    status=409,
                )
                api(
                    path + "/messages",
                    dict(payload, month="2026-09", request_id="req-2"),
                    status=422,
                )
                api(path, who="boss", status=404)
                api(msg + "/trace", who="boss", status=404)
                api(msg, who="other", status=403)
                with urlopen(
                    Request(
                        self.base + msg + "/stream",
                        headers={"Authorization": "Bearer " + self.accounts["one"][1]},
                    ),
                    timeout=10,
                ) as stream:
                    # Events are visible before the model completes.
                    self.assertIn(b"id:", stream.readline())
                    self.assertIn(b"message.accepted", stream.readline())
                    release.set()
                    self.assertIn("请核对资料", stream.read().decode())
                self.assertEqual(api(msg)["reply"]["text"], "请核对资料")
                trace = api(msg + "/trace")["events"]
                self.assertEqual(trace[-1]["stage"], "message.done")
                self.assertEqual(
                    api(msg + "/trace?after=" + str(trace[-1]["seq"]))["events"], []
                )
                self.assertEqual(call.call_count, 1)
            finally:
                release.set()
        self.assertEqual(len(api(path)["messages"]), 1)
        self.assertEqual(api(c + "/conversations/" + b["id"])["messages"], [])
        self.assertEqual(len(api(c + "/conversations?month=2026-08")), 2)
        self.assertEqual(api(c + "/conversations", who="boss"), [])
        with patch(
            "backend.agents.suggest",
            return_value=dict(
                suggestion=dict(answer="补充标准", questions=["适用范围？"])
            ),
        ) as follow:
            second = api(
                c + "/messages",
                dict(
                    payload,
                    text="还需要什么",
                    conversation_id=a["id"],
                    request_id="req-2",
                ),
            )
            self.assertEqual(second["status"], "needs_input")
            self.assertIn("请核对资料", follow.call_args.args[1])
        failed = api(
            path + "/messages",
            dict(payload, intent="explain", request_id="req-3", model=False),
            status=202,
        )
        for _ in range(50):
            item = api(c + "/messages/" + failed["id"])
            if item["status"] == "failed":
                break
            time.sleep(0.02)
        self.assertEqual(item["status"], "failed")
        self.assertIn("还没有核算结果", item["error"])

    def test_legacy_chat_and_recovery(self):
        from . import chat
        from .dialogue import Message
        from .store import Actor, Store, connection

        api = self.api
        client, c = self.setup_client("历史恢复")
        gen = connection()
        db = next(gen)
        try:
            s = Store(db, client, Actor("one", "clerk"))
            with db:
                s.begin()
                legacy = s.save(
                    "message",
                    dict(
                        id="old-message",
                        author="one",
                        month="2026-08",
                        text="旧对话",
                        action="progress",
                        agent="lan",
                    ),
                    "lan.reply",
                )
            history = api(c + "/conversations?month=2026-08")
            self.assertEqual(len(history), 1)
            path = c + "/conversations/" + history[0]["id"]
            self.assertEqual(api(path)["messages"][0]["id"], legacy["id"])
            self.assertEqual(api(path)["messages"][0]["status"], "done")
            self.assertEqual(api(c + "/messages/old-message/trace")["events"], [])

            payload = Message(
                month="2026-08", text="处理中", intent="progress", request_id="recovery"
            )
            pending, _ = chat.accept(s, payload, history[0]["id"])
            chat.start(s, pending["id"])
            chat.recover(db)
            item = api(c + "/messages/" + pending["id"])
            self.assertEqual(item["status"], "interrupted")
            self.assertEqual(
                api(c + "/messages/" + pending["id"] + "/trace")["events"][-1]["stage"],
                "message.interrupted",
            )
            self.assertEqual(
                api(path + "/messages", payload.model_dump(mode="json"), status=202)[
                    "status"
                ],
                "interrupted",
            )
            second = api(
                c + "/messages",
                dict(
                    month="2026-08",
                    text="查看进度",
                    intent="progress",
                    request_id="new",
                ),
            )
            self.assertEqual(second["conversation_id"], history[0]["id"])
            self.assertEqual(second["status"], "done")
            self.assertEqual(len(api(path)["messages"]), 3)
        finally:
            gen.close()

        api(c + "?confirm_name=历史恢复", method="DELETE")
        # Client deletion must remove chat traces as well as the previous records.
        gen = connection()
        try:
            self.assertEqual(
                next(gen)
                .execute("SELECT count(*) FROM chat_events WHERE client=?", (client,))
                .fetchone()[0],
                0,
            )
        finally:
            gen.close()

    def wait_for_job(self, c, job):
        for _ in range(700):
            status = self.api(c + "/jobs/" + job["id"])
            if status["status"] in ("done", "failed"):
                self.assertEqual(status["status"], "done", status.get("error"))
                return status
            time.sleep(0.1)
        self.fail("任务超时")

    def test_job_scope_and_template(self):
        key, c = self.setup_client("异步")
        api = self.api
        command = dict(
            action="route",
            request_id="message-1",
            redacted_text="本月有哪些缺件",
            cleared=True,
        )
        with patch(
            "backend.agents.suggest", return_value={"suggestion": {"action": "audit"}}
        ):
            j = api(c + "/jobs", command, status=202)
            self.assertEqual(
                self.wait_for_job(c, j)["result"]["suggestion"]["action"], "audit"
            )
        api(c + "/jobs/" + j["id"], who="other", status=403)
        api(c + "/jobs", dict(command, action="rules"), status=409)
        template = next((ROOT / "测试用薪酬数据/A单位").rglob("*月度费用*.xlsx"))
        files = [("document", template)]
        url = c + "/templates/salary"
        preview = api(url + "/preview", {}, files=files)
        mapping = preview["columns"]
        self.assertEqual(mapping["gross"], 12)
        api(
            url,
            dict(confirmed="true", columns=json.dumps(dict(mapping, gross=4))),
            files=files,
            status=422,
        )
        mapping["gross"], mapping["night"] = mapping["night"], mapping["gross"]
        saved = api(
            url, dict(confirmed="true", columns=json.dumps(mapping)), files=files
        )
        self.assertEqual(saved["mapping"]["columns"]["gross"], 8)
        api(c + "?confirm_name=异步", method="DELETE")
        api(c + "/jobs/" + j["id"], status=403)
        other = api("/v1/clients", {"name": "异步"})
        self.assertNotEqual(other["id"], key)
        self.assertEqual(api("/v1/clients/" + other["id"] + "/rules"), [])

    def test_document_analysis(self):
        api = self.api
        c = "/v1/clients/" + api("/v1/clients", {"name": "摘录"})["id"]
        source = next((ROOT / "测试用薪酬数据/C单位/算薪规则").glob("*.docx"))
        doc = api(c + "/document", {}, files=[("document", source)])
        path = c + "/documents/" + doc["id"] + "/analysis"
        text = "病假：基本工资/21.75*事假天数*20%"
        body = dict(month="2026-08", paragraphs={"3": text}, cleared=True)
        question = {"question": "病假天数口径？", "refs": [3]}
        response = dict(suggestion=dict(steps=[], questions=[question]), model="test")
        with patch("backend.agents.suggest", return_value=response) as call:
            api(path, dict(body, cleared=False), status=422)
            api(path, dict(body, paragraphs={"1": text}), status=422)
            api(path, body, who="other", status=403)
            call.assert_not_called()
            result = api(path, body)
            self.assertEqual(json.loads(call.call_args.args[1]), body["paragraphs"])
            call.return_value = dict(
                suggestion=dict(steps=[], questions=[dict(question, refs=[4])])
            )
            api(path, body, status=502)
        self.assertEqual(api(path), [result])
        self.assertEqual(api(c + "/drafts"), [])
        api(c + "/batches", dict(month=body["month"], mode="tables"), status=409)

    def test_review_references_and_privacy(self):
        from .agents import review_batch

        checks = [
            dict(
                employee="private-code",
                field="attendance",
                status="conflict",
                day=i,
                mark="夜",
                table="休",
                sources=["private-filename"],
            )
            for i in range(1, 32)
        ]
        checks.extend(
            dict(field="rooms", status="conflict", image=1, table=2) for _ in range(52)
        )
        batch = dict(revision=4, checks=checks)

        def review(task, payload):
            self.assertNotIn("private-", payload)
            rows = json.loads(payload)["records"]
            return {
                "model": "test",
                "suggestion": {
                    "issues": [{"ref": r["ref"]} for r in rows] + [{"ref": "missing"}]
                },
            }

        with patch("backend.agents.suggest", side_effect=review) as calls:
            response = review_batch(batch, "复核")
            self.assertEqual(calls.call_count, 2)
            self.assertEqual(response["attendance_cells"], 31)
            self.assertEqual(len(response["advice"]["issues"]), 53)
            self.assertEqual(len(response["advice"]["questions"]), 2)

    def test_providers_and_rule_evidence(self):
        from .agents import suggest

        with (
            patch.dict(
                os.environ,
                NEXUS_PROVIDER="bailian",
                NEXUS_REASONING_PROVIDER="deepseek",
                DEEPSEEK_API_KEY="test",
                DASHSCOPE_API_KEY="test",
            ),
            patch("backend.agents.urlopen") as send,
        ):
            body = send.return_value.__enter__.return_value
            values = iter(
                [
                    {},
                    {"action": "progress", "complexity": "simple"},
                    {"complexity": "simple"},
                    {"facts": [{"field": "rooms", "value": 5}]},
                ]
            )
            body.read.side_effect = lambda *args: json.dumps(
                {"choices": [{"message": {"content": json.dumps(next(values))}}]}
            ).encode()
            self.assertEqual(suggest("audit", "核对")["provider"], "deepseek")
            self.assertEqual(suggest("route", "办理")["provider"], "bailian")
            self.assertEqual(suggest("image", "核实", b"file")["provider"], "bailian")
        key, c = self.setup_client("规则证据")
        source = next((ROOT / "测试用薪酬数据/A单位").rglob("*.docx"))
        doc = self.api(c + "/document", {}, files=[("document", source)])
        path = c + "/documents/" + doc["id"] + "/rules"
        material = dict(month="2026-09", redacted_text="夜餐补助标准调整", cleared=True)
        result = {
            "suggestion": {"rule": {"night_rate": 18}, "questions": ["适用范围待核实"]},
            "model": "test",
        }
        with patch("backend.agents.suggest", return_value=result) as call:
            self.api(path, dict(material, cleared=False), status=422)
            call.assert_not_called()
            d = self.api(path, material)
            call.assert_called_once_with("rules", material["redacted_text"])
        payload = dict(
            month=material["month"],
            source=doc["id"],
            id=d["id"],
            revision=d["revision"],
            rule={},
        )
        self.api(c + "/drafts", payload, status=409)
        updated = self.api(c + "/drafts", dict(payload, resolution="适用原有人员"))
        self.assertEqual(updated["extraction"]["document"], doc["id"])
        self.assertEqual(list(updated["changes"]), ["night_rate"])
        self.assertEqual(updated["resolutions"][0]["by"], "one")
