"""Generate raw-a-data.js from the non-optimized A test directory.

Run with python3 extract_raw_a.py [--check] (openpyxl and python-docx).
Photo values below were read manually; the UI replays their extraction, not OCR.
Only reviewed inputs may be published. A changed input needs a fresh review.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path

from docx import Document
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter as letter
from openpyxl.utils.cell import coordinate_to_tuple

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent / "测试用薪酬数据" / "A单位"
PERIOD = "2026-08"

# Do not embed filenames from the images. Two of them contain a person's name.
HASHES = {
    "proof1": "d8df26e15c6f27019a4ad4511e0736d053ff70544cb2a8e3c359d027b8102eff",
    "proof2": "c25f15ad0b8019a0822aa5c1eccefd316a374047c49c3bb20c8be775bb5bacc5",
    "proof3": "f9767f5910db1ea6572aa8bb577e299430fb8136ede4983cb3441b32d6b5de2a",
    "proof4": "c0f9bc2ac9a212f37e1f1544322b0cd97e72a8ffa478651f78f72e9c7ff56bdc",
    "proof5": "e4241a1788e805e3bcbe0c2c4ab66426736a3174d9a0a6a735a2d7718f4ed5b9",
    "proof6": "45775e756841b8467f36816e52390f52b46aabf492a7142e81ed935eae02d444",
    "attendance": "e8d3c8c825e69c80f5f4d5e13070a308b3b73b5b28eb5d373dee9c467aa6d4e7",
    "meals": "0d557340b6362f7ae96cceb2306b6f1c9f6c49ac9dc14bf879bc8076f1ae9f0e",
    "rooms": "810b37e25e0f95f4abb839f49e831f2fa27109217a1ff594f1e7933de9c222a6",
    "deductions": "fcbbed53f102943073619857e20c5de65b4d62c8c49d04f53487a6fd6261b942",
    "staff": "cff07fa4563bf0589ae369c784cce92afcdde91e6fab59951e8a58818c1cd181",
    "month": "1852cc20388a29a7c8646cddeb8168674dc37956b31e77f6a06a7e4eaf50a1ba",
    "quarter": "73081efb08f5cbe8d3a0fcff8c67b5f407934077d2c1c0ab60b0e5b0e420f57e",
    "rules": "041dcdc98cd2db2549373f32f698652f28d3f907dec584d205edba98733f08a1",
    "reference": "f3773a122164ec40bf567dd33e5462f9041e6f728e2aee48fdc39bd040256d17",
}


def inputs():
    paths = [p for p in ROOT.rglob("*") if p.suffix.lower() in {".jpg", ".png", ".xlsx", ".docx"}]
    hashed = {hashlib.sha256(path.read_bytes()).hexdigest(): path for path in paths}
    if len(paths) != len(HASHES) or set(hashed) != set(HASHES.values()):
        raise ValueError("A 公司原件已变动，请重新逐项核对转录和脱敏范围。")
    return {key: hashed[h] for key, h in HASHES.items()}


def alias(index):
    return f"A-{index:03d}"


# Photo area A:B and J:AN, manual anonymous transcription grouped at days 16/17.
DAYS = [
    (5, 7, "休白夜休休白夜休休白夜休白夜休白" "夜休白夜休白夜休白夜休白夜休白"),
    (6, 8, "白夜休休白夜休休白夜休休白夜休白" "夜休白夜休白夜休休白夜休休白夜"),
    (7, 10, "白夜休休白夜休休白夜休休年年年年" + "年" * 15),
    (8, 9, "夜休休白夜休休白夜休休白夜休白夜" "休白夜休白夜休白夜休白夜休白夜"),
    (9, 6, "休休白夜休休白夜休休白夜休白夜休" "白夜休白夜休白夜休白夜休白夜休"),
    (13, 4, "夜休休白夜休休白夜休休白夜休白夜" "休白夜休白夜休休白夜休休白夜休"),
    (14, 1, "休休日日日日日休休日日日日日休休" "日日日日日休休日日日日日休休日"),
    (15, 2, "休白夜休休白夜休休白夜休休年年年" + "年" * 11 + "白夜休休"),
    (16, 3, "休休白夜休休白夜休休白夜休白夜休" "白夜休白夜休白夜休休白夜休休白"),
    (23, 5, "休休日日日日日休休日日日日日休休" "日日日日日休休日日日日日休休日"),
    (37, 11, "休休日日日日日休休日日日日日休休" "日日日日日休休日日日日日休休日"),
]

# Receipt order is independent of spreadsheet order. None = the box was blank.
MEAL_HEADERS = ["人员", "早餐次数", "中餐次数", "晚餐次数", "个人缴纳", "餐费补贴", "餐费合计"]
GROUP = [
    [alias(5), None, 21, None, 63, 258.30, 321.30],
    [alias(1), 21, 7, None, 42, 178.50, 220.50],
    [alias(2), None, 4, None, 12, 49.20, 61.20],
    [alias(8), None, 2, 1, 7, 31.90, 38.90],
    [alias(7), 2, 7, None, 23, 94.90, 117.90],
    [alias(10), None, 1, None, 3, 12.30, 15.30],
    [alias(6), 6, 6, None, 24, 100.20, 124.20],
    [alias(3), 7, 7, 2, 30, 131.50, 161.50],
    [alias(9), 7, 7, 7, 35, 168, 203],
    [alias(4), None, 4, 4, 16, 78.40, 94.40],
]
TOTAL = ["合计", 43, 66, 14, 255, 1103.20, 1358.20]
CURRENT = [alias(11), 21, 21, None, 84, 350.70, 434.70]
PRIOR = [alias(11), 26, 26, None, 104, 434.20, 538.20]


def table(key, name, source, summary, headers, rows, start=2, lines=None, kind="sheet"):
    assert rows and all(len(r) == len(headers) for r in rows)
    numbers = lines if lines is not None else list(range(start, start + len(rows)))
    assert len(numbers) == len(rows)
    return dict(key=key, name=name, source=source, summary=summary, headers=headers,
                rows=rows, headerRow=start - 1, lineNumbers=numbers, kind=kind)


def read_sheets(books):
    sources = {
        "attendance": ("考勤", "11 人，31 天。日、白、夜、休、年按原表保留。"),
        "deductions": ("扣款", "3 笔质量扣款，共 60 元。重复出现的人员按笔保留。"),
        "rooms": ("月度指标", "公司级散客房间数，单位为间。"),
        "meals": ("用餐", "11 人、12 笔。第 13 行为模拟跨期补扣，实际归属待核。"),
    }
    rows = list(books["attendance"].active.values)[1:]
    names = {r[1]: alias(i) for i, r in enumerate(rows, 1)}
    ids = {r[0]: names[r[1]] for r in rows}
    assert len(names) == len(ids) == 11
    sheets = {}
    for key, (name, note) in sources.items():
        sheet = books[key].active
        assert sheet.title == name
        headers, *body = map(list, sheet.values)
        if key != "rooms":
            headers[:2] = ["关联标识", "姓名"]
            for r in body:
                assert ids[r[0]] == names[r[1]] and r[2] == PERIOD
                r[:2] = [ids[r[0]], "已隐藏"]
        sheets[key] = table(key, name, f"A 公司 · 2026-08 · {name}.xlsx", note, headers, body)
    assert [len(s["rows"]) for s in sheets.values()] == [11, 3, 1, 12]
    return sheets, names, ids


def read_base(books, rules, names):
    headers, *staff = list(books["staff"].active.values)[3:]
    assert len(staff) == 11 and all(not any(r[i] for i in [0, 3, 4, 5, 6]) for r in staff)
    people = table("staff", "员工主数据候选", "员工主数据 · 待确认.xlsx",
                   "编号、任职状态和生效月为空。仅按姓名关联，A-001 等为脱敏标识。",
                   [headers[0], "关联标识", *headers[2:]],
                   [[r[0], names[r[1]], *r[2:]] for r in staff], 5)
    assert {r[1] for r in people["rows"]} == set(names.values())
    # Whitelist complete clauses without the personal examples and company names.
    text = [p.text.strip() for p in Document(rules).paragraphs]
    sections = [7, 8, 9, 10, 11, 12, 13, 14, 16]
    selected = [[n, next(t for t in text if t.startswith(f"{n}.")).split(".", 1)[1]] for n in sections]
    rule = table("rules", "薪资规则摘录", "算薪规则及薪资标准.docx",
                 "仅列与本批资料相关的条款。个人餐费与季度餐补分别处理。",
                 ["条款", "原文"], selected, lines=sections, kind="text")
    monthly = books["month"].worksheets[0]
    payroll = [[r[0], names[r[1]], *r[2:13]] for r in list(monthly.values)[4:25:2]]
    assert len(payroll) == 11 and all(not any(r[3:]) for r in payroll)
    month = table("month", "月度费用模板", "月度费用输出模板.xlsx · 2026.10",
                  "首张工作表摘录。表头写 10 月，非 8 月结算结果。",
                  ["序号", "关联标识", "职名", *[c.value for c in monthly[4][3:12]], monthly["M3"].value],
                  payroll, 5, list(range(5, 26, 2)))
    quarterly = books["quarter"].worksheets
    meals = [[r[0], names[r[1]], *r[2:10]] for r in list(quarterly[2].values)[3:14]]
    assert all(r[3:9:2] == [4.4, 12.3, 7.3] for r in meals)
    quarter = table("quarter", "季度餐补模板", "季度劳务餐补输出模板.xlsx · 26.6",
                    "含 4、5、6 月三个页签。摘录 6 月标准，不作为当期餐次数。",
                    ["序号", "关联标识", "职名", "早餐标准", "早餐次数", "午餐标准", "午餐次数",
                     "晚餐标准", "晚餐次数", "合计"], meals, 4)
    return [people, rule, month, quarter]


def image(number, title, type_name, target, summary, headers, rows, lines=None, period=PERIOD):
    extension = "png" if number == 2 else "jpg"
    doc = table(f"proof{number}", title, f"影像 {number:02d} · {title}.{extension}",
                summary, headers, rows, 1, lines, kind="image")
    doc.update(type=type_name, target=target, period=period, fields=[])
    return doc


def field(doc, sheets, row, col, cell, label, position, note, status=None, *, amount=False):
    ref = sheets[doc["target"]]
    line, column = coordinate_to_tuple(cell)
    expected = ref["rows"][ref["lineNumbers"].index(line)][column - 1]
    value = doc["rows"][row][col]
    if amount:
        value = int(re.search(r"(\d+) 元", value).group(1))
    if not status:
        status = "match" if value == expected else "diff"
    doc["fields"].append(dict(label=label, value=value, cell=cell, position=position,
                              rowIndex=row, columnIndex=col, expected=expected, status=status, note=note))


def attendance_proof(sheets):
    shifts = sheets["attendance"]
    entries = shifts["rows"]
    rows = [[202608, alias(person), *["年休" if v == "年" else v for v in days]]
            for _, person, days in DAYS]
    doc = image(1, "8 月考勤表", "考勤截图", "attendance", "原图仅显示 A、B 和 J 至 AN 列。",
                ["月份", "人员", *[f"{d}日" for d in range(1, 32)]], rows, [r[0] for r in DAYS])
    doc["columns"] = ["A", "B", *[letter(n) for n in range(10, 41)]]
    comparisons = []
    for i, (line, person, days) in enumerate(DAYS):
        assert entries[person - 1][0] == alias(person) and len(days) == 31
        assert days.count("夜") == entries[person - 1][5:].count("夜")
        for day, mark in enumerate(days, 1):
            original = rows[i][day + 1]
            expected = entries[person - 1][day + 4]
            comparisons.append(dict(rowIndex=i, columnIndex=day + 1, value=original,
                                    position=f"{letter(day + 9)}{line}", cell=f"{letter(day + 5)}{person + 1}",
                                    expected=expected, status="match" if mark == expected else "diff"))
    diff = [c for c in comparisons if c["status"] == "diff"]
    assert len(diff) == 126 and sum(c["value"] == "夜" for c in comparisons) == 61
    assert sum({c["value"], c["expected"]} == {"白", "日"} for c in diff) == 6
    doc["comparisons"] = comparisons
    for i, day, note in [
        (0, 3, "逐人夜班次数相符，共 61 夜。"),
        (1, 4, "当日班次有出入。先保留两边的记录。"),
        (7, 14, "影像年休为 14–27 日，考勤表为 17–28 日。"),
        (7, 29, "统一“年休”和“年”后，341 格中有 126 格标记不同。"),
    ]:
        item = comparisons[i * 31 + day - 1]
        field(doc, sheets, i, day + 1, item["cell"], f"{rows[i][1]} · {day} 日",
              "考勤截图 " + item["position"], note, item["status"])
    return doc


def proofs(sheets):
    attendance = attendance_proof(sheets)
    chat = image(2, "质量考核与餐费说明", "聊天消息", "deductions",
                 "按三条消息脱敏整理。第三条要求两张餐费单合计，未明确结算月。",
                 ["消息", "人员", "内容"], [
                     [1, alias(2), "质量考核 20 元"],
                     [2, alias(2), "现场检查 20 元"],
                     [2, alias(11), "现场检查 20 元"],
                     [3, None, "两张餐费单合计计数"],
                 ])
    notes = ["同人同额，按消息和原表顺序对应。", "同额记录按两笔保留，合计 40 元。", "3 笔质量扣款合计 60 元。"]
    for i, line in enumerate([2, 4, 3]):
        person = chat["rows"][i][1]
        assert sheets["deductions"]["rows"][line - 2][0] == person
        field(chat, sheets, i, 2, f"D{line}", person + " · 扣款", f"第 {chat['rows'][i][0]} 条消息",
              notes[i], amount=True)
        assert chat["fields"][-1]["status"] == "match"
    rooms = image(3, "总台散客用房说明", "用房说明", "rooms", "8 月散客用房合计 797 间。",
                  ["月份", "客源", "用房间数"], [[PERIOD, "散客", 797]])
    field(rooms, sheets, 0, 0, "D2", "指标月份", "正文 · 年月", "用房说明与指标表均为 8 月。")
    field(rooms, sheets, 0, 2, "B2", "散客用房 · 间", "正文 · 合计", "按公司汇总。绩效适用范围另按规则确认。")
    period = "2026-08-03 至 08-31"
    group = image(4, "8 月员工用餐汇总", "用餐汇总", "meals", "10 人用餐，个人缴纳共 255 元。",
                  MEAL_HEADERS, GROUP + [TOTAL], [*range(1, 11), "计"], period)
    assert [round(sum(r[i] or 0 for r in GROUP), 2) for i in range(1, 7)] == TOTAL[1:]
    for row in [*GROUP, CURRENT]:
        matched, = [r for r in sheets["meals"]["rows"] if r[0] == row[0] and not r[-1]]
        assert matched[3:9] == [v or 0 for v in row[1:]]
    for i, line, note in [
        (0, 6, "按人员关联，不依赖表格行序。"),
        (1, 2, "早餐 21 元，中餐 21 元，个人缴纳 42 元。"),
        (9, 5, "10 人个人餐费合计 255 元。"),
    ]:
        assert sheets["meals"]["rows"][line - 2][0] == GROUP[i][0]
        field(group, sheets, i, 4, f"G{line}", GROUP[i][0] + " · 自付", f"序号 {i + 1} · 个人餐费缴纳合计", note)
    current = image(5, "A-011 当期用餐", "当期餐单", "meals", "8 月 3 日至 31 日，个人缴纳 84 元。",
                    MEAL_HEADERS, [CURRENT], period=period)
    for col, target, note in [
        (4, "G12", "当期 11 人个人餐费为 255 + 84 = 339 元。"),
        (5, "H12", "餐费补贴与个人缴纳分列。"),
        (6, "I12", "个人缴纳和补贴合计 434.70 元。"),
    ]:
        field(current, sheets, 0, col, target, MEAL_HEADERS[col], "8 月 3–31 日 · A-011", note)
    prior = image(6, "A-011 跨期用餐", "跨期餐单", "meals", "6 月 26 日至 7 月 31 日，实际结算月待确认。",
                  ["用餐日期", *MEAL_HEADERS], [["6/26–7/31", *PRIOR]], period="2026-06-26 至 07-31")
    for col, cell, status, note in [
        (0, "C13", "review", "用餐日期早于 8 月。说明只要求两张单据合计。"),
        (5, "G13", "review", "金额相符。104 元为模拟补扣，实际归属仍待确认。"),
        (6, "H13", "diff", "原表该行只列个人补扣，未带入旧期补贴。"),
        (7, "I13", "diff", "原件含补贴，两者统计范围不同，差额不能视作欠付。"),
    ]:
        field(prior, sheets, 0, col, cell, prior["headers"][col], "6 月 26 日至 7 月 31 日 · A-011", note, status)
    assert all(f['status'] == 'match' for p in [chat, rooms, group, current] for f in p['fields'])
    assert sheets["meals"]["rows"][-1][3:9] == [0, 0, 0, 104, 0, 104]
    assert sum(r[6] for r in sheets["meals"]["rows"]) == 443
    return [attendance, chat, rooms, group, current, prior]


def generate():
    paths = inputs()
    books = {k: load_workbook(p, data_only=True) for k, p in paths.items() if p.suffix == ".xlsx"}
    sheets, names, ids = read_sheets(books)
    base = read_base(books, paths["rules"], names)
    images = proofs(sheets)
    reference = list(books["reference"]["逐人对账"].values)[5:16]
    for r in reference:
        person = names[r[0]]
        assert r[2] == sheets["attendance"]["rows"][int(person[-3:]) - 1][5:].count("夜")
        assert r[4] == sum(row[3] for row in sheets["deductions"]["rows"] if row[0] == person)
        assert r[5] == sum(row[6] for row in sheets["meals"]["rows"] if row[0] == person)
    issues = [
        dict(key="shifts", title="考勤标记有 126 格不同", target="attendance", cell="S3", proof="proof1",
             detail="逐人夜班数相符。按“年休”与“年”同义比对，126 格差异中有 6 格是白与日的区别。A-002 的年休起止日需核实。"),
        dict(key="prior", title="104 元应在哪个月扣？", target="meals", cell="G13", proof="proof6",
             detail="A-011 当期 84 元，另有 6–7 月餐单 104 元。第 13 行仅为模拟补扣，两单合计的说明未明确归属月。"),
        dict(key="staff", title="11 人的主数据待确认", target="staff", cell="A5", proof="",
             detail="A5:A15 编号为空，任职状态、生效月份也为空。按姓名关联的 A-001 等仅用于脱敏展示。"),
    ]
    result = dict(code="A", period=PERIOD, version="30a57aa", proofs=images, sheets=list(sheets.values()),
                  base=base, issues=issues, summary="6 张影像经人工核对转录，对照 4 张当期表。未改写原表或试算。")
    body = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    if any(item in body for item in [*names, *ids]) or re.search(r"INTERNAL-|\d{11,}|data:image|/Users/", body):
        raise ValueError("脱敏检查未通过。")
    return "// Generated by extract_raw_a.py. Masked source excerpts and manual transcriptions.\nwindow.RawAData=" + body + ";\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    output = HERE / "raw-a-data.js"
    content = generate()
    if args.check:
        if output.read_text(encoding="utf-8") != content:
            raise SystemExit("转录数据与当前文件不一致。")
    else:
        output.write_text(content, encoding="utf-8")
    print("A 公司：6 张影像，4 张当期表，4 份基础资料，1 份模拟答案对照。")
