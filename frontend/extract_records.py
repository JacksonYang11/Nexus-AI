"""Read local test workbooks and render only the masked columns used by Docs."""
import csv
import hashlib
import json
import re
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent / "测试用薪酬数据"
A, B, C = (ROOT / name for name in ["A单位优化数据", "B单位", "C单位"])
masked = set()


def read(folder, name):
    path, = folder.rglob(name)
    return load_workbook(path, data_only=True)


def money(value):
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def numbers(sheet, row, fields):
    cells = [sheet[f"{col}{row}"].value for col in fields.split()]
    assert all(v is None or type(v) in (int, float) for v in cells)
    return cells


def a_records():
    # Source rows remain addressable, but staff keys are ordinal aliases only.
    time = read(A, "*08_考勤.xlsx").active
    staff = read(A, "*主数据*.xlsx").active
    ids = {r[0]: f"A-{n:03d}" for n, r in enumerate(list(time.values)[1:], 1)}
    masked.update([r[1] for r in list(time.values)[1:]])
    jobs = {r[0]: (r[2], n) for n, r in enumerate(list(staff.values)[4:], 5)}
    assert set(jobs) == set(ids) and len(ids) == 11
    assert set(job for job, _ in jobs.values()) <= {"门卫巡守员", "宾馆服务员", "宾馆服务员（综合）", "综合维修工"}
    meals, deductions, attendance, salary = [], [], [], []
    for n, r in enumerate(list(read(A, "*08_用餐.xlsx").active.values)[1:], 2):
        assert all(type(v) in (int, float) for v in r[3:9])
        meals.append([n, ids[r[0]], "跨期待核" if r[9] else "当期", *r[3:9]])
    for n, r in enumerate(list(read(A, "*08_扣款.xlsx").active.values)[1:], 2):
        assert r[4] == "工作质量考核"
        deductions.append([n, ids[r[0]], r[3], r[4]])
    rooms = read(A, "*08_月度指标.xlsx").active["B2"].value
    assert rooms == 797
    for n, r in enumerate(list(time.values)[1:], 2):
        alias = ids[r[0]]
        job, master = jobs[r[0]]
        days = r[5:]
        assert len(days) == 31 and set(days) <= {"日", "夜", "休", "白", "年"}
        assert r[3] in ("轮班", "日班") and r[4] == 0
        night = days.count("夜")
        annual = sum(mark == "年" and date(2026, 8, d).weekday() < 5 for d, mark in enumerate(days, 1))
        attendance.append([n, alias, r[3], night, annual, r[4], *days])
        quality = sum(x[2] for x in deductions if x[1] == alias)
        vacation = money(money(600 * annual / 21.75) + money(500 * annual / 21.75))
        base = 3000 if job == "门卫巡守员" else 2500
        salary.append([n, alias, job, 0, base, 650, 600, 500, night * 15, quality, vacation, 0, master])
    for row in salary:
        if row[10]:
            recipients = [r for r in salary if r[2] == row[2] and r != row]
            amount = round(money(row[10] / len(recipients)) * 100)
            remainder = round(row[10] * 100) - amount * len(recipients)
            for i, other in enumerate(recipients):
                other[11] += (amount + (remainder if i == len(recipients) - 1 else 0)) / 100
    for row in salary:
        row[3] = money(sum(row[4:9]) - row[9] - row[10] + row[11])
    check = read(ROOT / "A单位", "*阻断问题答案表.xlsx")["逐人对账"]
    expected = {r[0]: (n,r[6],r[7]) for n,r in enumerate(list(check.values)[5:16],6)}
    assert len(expected) == len(salary) == 11
    for row in salary:
        n, original, simulated = expected[time.cell(row[0],2).value]
        assert row[3] == original == simulated
        row.extend([n, original])
    assert sum(x[3] for x in attendance) == 61
    assert money(sum(r[3] for r in salary)) == 50105
    assert sum(r[6] for r in meals if r[2] == "跨期待核") == 104
    return dict(time=attendance, meals=meals, deductions=deductions, rooms=rooms, salary=salary)


def b_records():
    source = read(B, "B单位发来薪资表.xlsx").active
    template = read(B, "B单位费用表*.xlsx")["202608费用表"]
    fixture = read(B, "*模拟基础输入.xlsx")
    # Some template IDs are numbers, others strings. Join in memory, then discard.
    refs = {str(c.value): c.row for c in template["E"][4:263]}
    payments = {str(r[0]): (i, r[3]) for i, r in enumerate(list(fixture.worksheets[0].values)[1:], 2)}
    assert refs.keys() == payments.keys() and len(refs) == 259
    entries = []
    positions = {"初级业务代表", "中级业务代表", "高级业务代表", "见习业务代表", "普惠专营",
                 "业务主任", "业务辅助", "业务主任助理", "其他辅助", "运营支持", "催收辅助"}
    for i in range(18, 270):
        key = str(source[f"D{i}"].value)
        masked.add(source[f"C{i}"].value)
        pos = source[f"I{i}"].value
        assert pos in positions
        values = numbers(source, i, "BH BP BQ BT BU BV BW BX BY BD BE BF BG CG")
        entries.append((key, i, pos, values))
    for n, r in enumerate(list(fixture.worksheets[1].values)[1:], 2):
        assert r[4] == "驻场" and type(r[5]) in (int, float) and r[6] == 0
        entries.append((str(r[0]), n, "驻场", [r[5], *([None] * 12), r[6]]))
    assert set(k for k, *_ in entries) == set(refs)
    output = []
    for n, (key, source_row, pos, values) in enumerate(entries, 1):
        ref = refs[key]
        pay_row, payment = payments[key]
        cells = numbers(template, ref, "X Y AQ AV AW AX O")
        assert (cells[2] or 0) == (payment or 0)
        output.append([source_row, f"B-{n:03d}", pos, *values, ref, *cells, pay_row])
    assert sum(r[16] for r in output) == 45500
    assert sum(r[19] or 0 for r in output) == 42500
    assert money(sum(r[18] for r in output)) == 2785709.77
    return output


def c_records():
    base = read(C, "*工资基础数据.xlsx").active
    std = {v[0]: (n, v[1]) for n, v in enumerate(list(base.values)[1:], 2)}
    inputs = list(read(C, "*模拟基础输入.xlsx").active.values)[1:]
    ids = {r[0]: f"C-{i:03d}" for i, r in enumerate(inputs, 1)}
    masked.update(ids)
    mapping, time = {}, []
    keys = ["法定节假日加班天数", "病假天数", "事假天数", "出勤天数", "年假天数", "年假时长",
            "日常加班天数", "补假天数", "调休天数", "大夜天数"] + [f"{d}日" for d in range(1, 32)]
    for i, path in enumerate(sorted(C.rglob("*考勤原图核对.json")), 1):
        data = json.loads(path.read_text())
        photo = path.parents[1] / f"{i}.jpg"
        assert data["source_file"] == photo.name
        assert hashlib.sha256(photo.read_bytes()).hexdigest() == data["source_sha256"]
        for item in data["records"]:
            seq = int(item["source_row"].removeprefix("原图序号"))
            alias = ids.get(item["name"], "待归属")
            if alias == "待归属":
                assert (i, seq) == (6, 6)
            else:
                assert alias not in mapping
                mapping[alias] = f"图 {i} · 序 {seq}"
            f = item["fields"]
            blanks = json.loads(f["空白汇总字段"])
            vals = ["空白" if k in blanks and f.get(k) is None else f.get(k) for k in keys]
            assert all(type(v) in (int, float) or v in (None, "空白", "√", "AL", "7H") for v in vals)
            time.append([i, alias, seq, *vals])
    with next(C.rglob("*缺漏考勤.csv")).open(encoding="utf-8-sig") as f:
        _, missing = csv.reader(f)
    alias = ids[missing[0]]
    assert alias not in mapping and len(mapping) == 21 and len(time) == 22
    assert missing[2:5] == ["0", "0", "0"]
    salary = []
    for i, r in enumerate(inputs, 2):
        code = ids[r[0]]
        row, basis = std.get(r[0], (None, None))
        assert basis is None or basis == r[2]
        coords = " / ".join(re.findall(r"H\d+", r[4]))
        salary.append([i, code, r[2], mapping.get(code, "缺原图"), row, basis, coords])
    assert len(salary) == 22 and sum(x[2] for x in salary) == 91320
    return dict(time=time, salary=salary, missing=[2, alias, *map(int, missing[2:5])])


if __name__ == "__main__":
    records = dict(A=a_records(), B=b_records(), C=c_records())
    raw = json.dumps(records, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    assert not any(name in raw for name in masked if isinstance(name, str) and len(name) >= 2)
    assert not re.search(r"\d{10,}|INTERNAL-|@", raw)
    (HERE / "records.js").write_text("// Generated by extract_records.py · masked local fixtures\nwindow.PayrollRecords=" + raw + ";\n")
