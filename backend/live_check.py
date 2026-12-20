"""Explicit, opt-in Mac integration run using verified, masked copies of A inputs."""

import hashlib
import json
import os
import re
import tempfile
from io import BytesIO
from pathlib import Path
from collections import Counter
from unittest import TestCase
from PIL import Image, ImageDraw
from openpyxl import load_workbook
from docx import Document
from . import test_api
from .local import load_model_settings

ROOT = test_api.ROOT
SOURCE = ROOT / "测试用薪酬数据" / "A单位"
# These coordinates and row identities were checked on exactly these source files.
# Fail closed if someone replaces a photo or a document with unreviewed materials.
APPROVED = [
    "45775e756841b8467f36816e",
    "c25f15ad0b8019a0822aa5c1",
    "f9767f5910db1ea6572aa8bb",
    "c0f9bc2ac9a212f37e1f1544",
    "e4241a1788e805e3bcbe0c2c",
    "d8df26e15c6f27019a4ad451",
    "041dcdc98cd2db2549373f32",
    "73081efb08f5cbe8d3a0fcff",
    "1852cc20388a29a7c8646cdd",
]


def code(i):
    return f"INTERNAL-4342B610-{i:03d}"


REGIONS = [
    (1175, 135, 5790, 846),
    (0, 0, 500, 160),
    (40, 1400, 1000, 1580),
    (390, 30, 1520, 697),
    (555, 105, 3400, 545),
]


def masked(index, path, dest):
    with Image.open(path) as source:
        photo = source.convert("RGB").crop(REGIONS[index])
    if index == 1:
        draw = ImageDraw.Draw(photo)
        for box, label in [
            ((149, 15, 199, 65), "P1"),
            ((226, 90, 303, 152), "P1"),
            ((362, 90, 435, 152), "P2"),
        ]:
            draw.rectangle(box, fill="white")
            draw.text((box[0] + 5, box[1] + 14), label, fill="black")
    photo.thumbnail((1750, 1200))
    output = dest / f"redacted{index}.png"
    # Create a fresh image to strip source metadata.
    Image.frombytes("RGB", photo.size, photo.tobytes()).save(output)
    return output


class Connected(TestCase):
    def setUp(self):
        load_model_settings()
        primary = os.getenv("NEXUS_PROVIDER", "bailian")
        self.fixture = test_api.Flow()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()
        os.environ["NEXUS_PROVIDER"] = primary

    def test_other_policies(self):
        api = self.fixture.api
        for name, digest, indices in [
            ("B", "bb0f457c0446df02acec414d", range(5, 12)),
            ("C", "be9ecf210da44e6783e2933d", [1, 2, 3, 5]),
        ]:
            with self.subTest(name=name):
                file = next(
                    (SOURCE.parent / (name + "单位") / "算薪规则").glob("*.docx")
                )
                self.assertEqual(
                    hashlib.sha256(file.read_bytes()).hexdigest()[:24], digest
                )
                c = "/v1/clients/" + api("/v1/clients", {"name": name})["id"]
                doc = api(c + "/document", {}, files=[("document", file)])
                url = c + "/documents/" + doc["id"] + "/analysis"
                payload = {n: doc["paragraphs"][n - 1] for n in indices}
                result = api(
                    url, dict(month="2026-08", cleared=True, paragraphs=payload)
                )
                items = result["suggestion"]
                print(
                    name,
                    result["model"],
                    len(items["steps"]),
                    "steps",
                    len(items["questions"]),
                    "questions",
                    flush=True,
                )
                self.assertEqual(api(url), [result])
                self.assertEqual(api(c + "/rules"), [])
                if name == "B":
                    self.assertTrue(
                        any(
                            5 in x["refs"] and "5000" in x["method"].replace(",", "")
                            for x in items["steps"]
                        )
                    )
                    self.assertTrue(
                        any(7 in x["refs"] and "延期" in str(x) for x in items["steps"])
                    )
                else:
                    self.assertTrue(
                        any(
                            3 in x["refs"]
                            and "病假" in x["question"]
                            and "事假" in x["question"]
                            for x in items["questions"]
                        )
                    )

    def test_payroll(self):
        photos = sorted(
            p
            for p in (SOURCE / "当期业务数据").rglob("*")
            if p.suffix in (".png", ".jpg")
        )
        document = next(SOURCE.rglob("*.docx"))
        templates = sorted((SOURCE / "公司基础资料").glob("*模板.xlsx"))
        self.assertEqual(
            [
                hashlib.sha256(p.read_bytes()).hexdigest()[:24]
                for p in [*photos, document, *templates]
            ],
            APPROVED,
        )
        fixture = self.fixture
        api = fixture.api
        month = "2026-08"
        c = "/v1/clients/" + api("/v1/clients", {"name": "A"})["id"]
        doc = api(c + "/document", {}, files=[("document", document)])
        redacted = "\n".join(
            re.sub(r"（如.*?\)", "", p).replace("领航", "公司")
            for p in doc["paragraphs"]
        )
        d = api(
            c + "/documents/" + doc["id"] + "/rules",
            dict(month=month, cleared=True, redacted_text=redacted),
        )
        spec = json.loads((ROOT / "backend/a_rules.json").read_text())
        self.assertEqual(float(d["rule"]["night_rate"]), 15)
        self.assertEqual(float(d["rule"]["performance"]), 650)
        self.assertEqual(float(d["rule"]["safety"]), 500)
        print(
            "rules",
            d["extraction"]["model"],
            "fields",
            len(d["rule"]),
            "questions",
            len(d["questions"]),
            flush=True,
        )
        # Record the explicit test-only reconciliation, including any missing values.
        changed = [k for k, v in spec.items() if d["rule"].get(k) != v]
        resolution = (
            "按已核对的当月制度范围，确认最低工资2660、零间绩效为零、周一至周五折算。病事假等本月无发生。核实参数 "
            + ",".join(changed)
        )
        d = api(
            c + "/drafts",
            dict(
                month=month,
                source=doc["id"],
                rule={key: spec[key] for key in changed},
                id=d["id"],
                revision=d["revision"],
                resolution=resolution,
            ),
        )
        v = api(
            c + "/rules",
            dict(
                month=month,
                source=doc["id"],
                rule=d["rule"],
                verified=list(spec),
                draft=d["id"],
                draft_revision=d["revision"],
            ),
        )
        api(
            c + "/rules/" + v["id"] + "/decision",
            dict(approve=True, comment="已核对本月口径"),
            "boss",
        )
        initial = api(
            c + "/messages",
            dict(
                month=month,
                text="请发起本月工资核算",
                mode="images",
                model=True,
                cleared=True,
                execute=True,
            ),
        )
        self.assertEqual(initial["action"], "calculate")
        path = c + "/batches/" + initial["batch"]
        b = api(
            path + "/images",
            dict(revision=initial["state"]["revision"]),
            files=[("photos", p) for p in photos],
        )
        ids = list(b["images"])
        grid = dict(
            employees=[code(x) for x in (7, 8, 10, 9, 6, 4, 1, 2, 3, 5, 11)],
            corners=[[165, 124], [1783, 113], [165, 359], [1788, 355]],
            middle_offset=-8,
            samples={
                "休": [1, 1],
                "白": [3, 1],
                "夜": [1, 3],
                "年": [3, 13],
                "日": [11, 7],
            },
            radius=10,
            revision=b["revision"],
        )
        b = api(path + "/images/" + ids[5] + "/grid", grid)
        attendance = b["images"][ids[5]]["attendance"]
        self.assertEqual(len(attendance), 341)
        self.assertEqual(sum(x["mark"] == "夜" for x in attendance), 61)
        print("local grid", Counter(x["mark"] for x in attendance), flush=True)
        instructions = [
            "仅提取跨期个人餐费缴纳合计 personal_fee 一条，employee=P1。",
            "提取每名员工工作质量扣款合计 deduction。第一行P1，第二行依次P1和P2。同一员工分别发生的金额合并。共两人。",
            "提取当期房间总数 rooms 一条，employee为空字符串。",
            "十行，每行提取早中晚三餐次数和灰色列个人餐费缴纳合计。",
            "一行，提取早中晚三餐次数和个人餐费缴纳合计。",
        ]
        for i, people in enumerate(
            [[11], [2, 11], [], [5, 1, 2, 8, 7, 10, 6, 3, 9, 4], [11]]
        ):
            aliases = {f"P{n + 1}": code(person) for n, person in enumerate(people)}
            with tempfile.TemporaryDirectory() as folder:
                pic = masked(i, photos[i], Path(folder))
                b = api(
                    path + "/images/" + ids[i] + "/extract",
                    dict(
                        revision=b["revision"],
                        instructions=instructions[i],
                        layout="meals" if i >= 3 else "facts",
                        region=json.dumps(REGIONS[i]),
                        aliases=json.dumps(aliases),
                        cleared="true",
                        cross_period=str(i == 0).lower(),
                    ),
                    files=[("redacted", pic)],
                )
            facts = b["images"][ids[i]]["extracted"]
            print(
                "image",
                i,
                b["images"][ids[i]]["model"],
                len(facts),
                "facts",
                flush=True,
            )
        files = [
            (key, next(SOURCE.rglob("*" + part + "*.xlsx")))
            for key, part in zip(
                ["roster", "attendance", "deductions", "meals", "metrics"],
                ["主数据", "考勤", "扣款", "用餐", "月度指标"],
            )
        ]
        b = api(path + "/tables", dict(revision=b["revision"]), files=files)
        comparison = Counter(
            (x.get("field", "local"), x["status"]) for x in b["checks"]
        )
        print("comparison", comparison, flush=True)
        self.assertEqual(comparison["attendance", "conflict"], 126)
        self.assertTrue(any(c.get("mixed_shift") for c in b["checks"]))
        self.assertEqual(comparison["personal_fee", "match"], 12)
        for meal in ("breakfast", "lunch", "dinner"):
            items = [x for x in b["checks"] if x.get("field") == meal]
            self.assertEqual(len(items), 11)
            for item in items:
                self.assertTrue(item["sources"] and item["region"])
                if item["status"] == "review":
                    self.assertIsNone(item["value"])
                    self.assertEqual(item["table"], 0)
                else:
                    self.assertEqual(item["status"], "match")
        self.assertEqual(comparison["deduction", "match"], 2)
        self.assertGreaterEqual(comparison["rooms", "match"], 1)
        result = api(
            c + "/messages",
            dict(
                month=month,
                text="复核跨期餐费、重复扣款和考勤差异",
                model=True,
                cleared=True,
            ),
        )
        self.assertEqual(result["action"], "audit")
        print(
            "audit",
            result["model"],
            result["sent_count"],
            len(result["advice"].get("issues", [])),
            flush=True,
        )
        self.assertTrue(result["advice"].get("issues"))
        self.assertGreaterEqual(result["attendance_cells"], 126)
        self.assertEqual(result["context_count"], result["sent_count"])
        for t in templates:
            kind = "salary" if "月度" in t.name else "meals"
            url = c + "/templates/" + kind
            columns = api(
                url + "/preview",
                dict(model="true", cleared="true"),
                files=[("document", t)],
            )
            print(
                "mapping",
                kind,
                columns["model"],
                len(columns["suggested"]),
                columns["differences"],
                flush=True,
            )
            self.assertTrue(columns["suggested"])
            api(
                url,
                dict(confirmed="true", columns=json.dumps(columns["columns"])),
                files=[("document", t)],
            )
        b = api(
            path + "/confirm",
            dict(
                revision=b["revision"],
                confirmed=b["issues"],
                note="按当月已核对表格计薪，跨期餐费单列，同额扣款分别发生。",
            ),
        )
        j = api(
            c + "/jobs",
            dict(
                request_id="calc",
                action="calculate",
                batch=b["id"],
                revision=b["revision"],
            ),
            status=202,
        )
        fixture.wait_for_job(c, j)
        result = api(path)
        self.assertEqual(
            [float(x["gross"]) for x in result["result"]["rows"]], test_api.GROSS
        )
        self.assertEqual(result["result"]["total"], "50105.00")
        for kind, cell, expect in [("salary", "L16", 50105), ("meals", "J15", 1453.9)]:
            book = load_workbook(BytesIO(api(path + "/export/" + kind)))
            self.assertEqual(book[month][cell].value, expect)
        archived = api(path + "/archive", dict(revision=result["revision"]))
        self.assertEqual(archived["status"], "archived")
        adjustment = "将夜餐补助改为每个夜班18元，其余标准不变。"
        answer = api(
            c + "/messages",
            dict(month=month, text=adjustment, model=True, cleared=True, execute=True),
        )
        self.assertEqual(answer["action"], "rules")
        self.assertEqual(float(answer["proposal"]["night_rate"]), 18)
        self.assertEqual(set(api(c + "/drafts")[0]["changes"]), {"night_rate"})
        chat = api(c + "/drafts")[0]
        change = Document()
        change.add_paragraph(adjustment)
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "notice.docx"
            change.save(source)
            receipt = api(c + "/document", {}, files=[("document", source)])
        notice = api(
            c + "/documents/" + receipt["id"] + "/rules",
            dict(month=month, cleared=True, redacted_text=receipt["paragraphs"][0]),
        )
        self.assertEqual(set(notice["changes"]), {"night_rate"})
        self.assertEqual(
            float(notice["rule"]["night_rate"]), float(chat["rule"]["night_rate"])
        )
        self.assertEqual(notice["base_version"], chat["base_version"])
        self.assertNotEqual(notice["source"], chat["source"])
        if chat["questions"]:
            chat = api(
                c + "/drafts",
                dict(
                    id=chat["id"],
                    month=month,
                    source=chat["source"],
                    revision=chat["revision"],
                    rule={"night_rate": 18},
                    resolution="本次测试仅调整本月原有人员的夜餐单价",
                ),
            )
        amendment = api(
            c + "/rules",
            dict(
                month=month,
                rule=chat["rule"],
                source=chat["source"],
                draft=chat["id"],
                draft_revision=chat["revision"],
                verified=list(spec),
            ),
        )
        api(
            c + "/rules/" + amendment["id"] + "/decision",
            dict(approve=True, comment="核实只改夜餐单价"),
            "boss",
        )
        revision = api(
            path + "/correct", dict(revision=archived["revision"], note="核实单价变更")
        )
        revised = c + "/batches/" + revision["id"]
        api(
            revised + "/confirm",
            dict(
                confirmed=revision["issues"],
                revision=revision["revision"],
                note="原表已确认",
            ),
        )
        res = api(
            c + "/messages",
            dict(
                month=month,
                agent="wen",
                text="请重新核算本月工资",
                execute=True,
                model=True,
                cleared=True,
            ),
        )
        self.assertEqual(res["task"]["total"], "50288.00")
        after = api(revised)
        self.assertEqual(sum(float(v) for v in after["delta"].values()), 183)
        api(revised + "/archive", dict(revision=after["revision"]))
        self.assertEqual(api(path)["result"], archived["result"])
        print(
            "11 rows, 50105.00, 1453.90, archived, night amendment 18, delta 183, corrected 50288.00",
            flush=True,
        )
