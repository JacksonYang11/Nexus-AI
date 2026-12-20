"""Read the A workbook layout. Input files are never modified."""

from io import BytesIO
from zipfile import ZipFile, BadZipFile
from collections import Counter
from openpyxl import load_workbook, Workbook
from openpyxl.cell.cell import MergedCell

from .engine import Inputs, D, money


def checked(content):
    try:
        with ZipFile(BytesIO(content)) as z:
            if (
                len(z.infolist()) > 600
                or sum(i.file_size for i in z.infolist()) > 30000000
            ):
                raise ValueError("文档过大")
    except BadZipFile as exc:
        raise ValueError("无法读取 Office 文件") from exc
    return BytesIO(content)


def sheet(content):
    book = load_workbook(
        checked(content), data_only=True, read_only=True, keep_links=False
    )
    try:
        ws = book.active
        if not ws.max_row or not ws.max_column:
            ws.calculate_dimension(force=True)
        if ws.max_row > 8000 or ws.max_column > 120:
            raise ValueError("表格尺寸异常")
        return list(ws.values)
    finally:
        book.close()


def intake(month, files):
    staff, attendance, deductions, meal_rows, metrics = map(sheet, files)
    if [s[0][0] for s in (attendance, deductions, meal_rows, metrics)] != [
        "员工编号",
        "员工编号",
        "员工编号",
        "字段",
    ]:
        raise ValueError("月度文件与栏目不匹配")
    if (
        staff[3][:3] != ("员工编号", "姓名", "岗位")
        or attendance[0][4] != "法定节假日加班天数"
        or deductions[0][3] != "扣款金额"
        or meal_rows[0][3:6] != ("早餐次数", "中餐次数", "晚餐次数")
        or len(metrics) != 2
        or metrics[1][0] != "散客房间数"
        or metrics[1][3] != month
    ):
        raise ValueError("核对主数据、表头及指标月份")
    roster, issues, employees, fees = {}, [], {}, []
    for index, row in enumerate(staff[4:], 5):
        if row[1] in roster or not row[1]:
            raise ValueError("主数据姓名缺失或重名，请核实工号")
        roster[row[1]] = (index, row)
    for index, row in enumerate(attendance[1:], 2):
        code, name, period, _, holiday, *days = row
        if not code or code in employees or name not in roster or period != month:
            raise ValueError("考勤第%d行员工、月份或工号异常" % index)
        src, person = roster.pop(name)
        if person[0] and person[0] != code:
            raise ValueError("工号与姓名不匹配")
        if not person[0] or not person[5]:
            issues.append(f"主数据第{src}行须确认工号与任职状态")
        if person[5] not in (None, "正常", "试用期"):
            raise ValueError("任职状态须核实，暂不支持中途入离职")
        employees[code] = dict(
            code=code,
            name=name,
            job=person[2],
            days=days,
            holiday=holiday,
            deduction=D(0),
            probation=person[5] == "试用期",
            sources=[f"员工主数据!{src}", f"考勤!{index}", "月度指标!B2"],
        )
    if roster:
        raise ValueError("名册中有人缺少考勤")
    for source, table in [("扣款", deductions), ("用餐", meal_rows)]:
        seen = set()
        for n, row in enumerate(table[1:], 2):
            code, name, period = row[:3]
            p = employees.get(code)
            if not p or p["name"] != name or period != month:
                raise ValueError(f"{source}第{n}行人员或月份不匹配")
            ref = f"{source}!{n}"
            p["sources"].append(ref)
            if source == "扣款":
                if row[4] != "工作质量考核" or row[3] is None or row[3] < 0:
                    raise ValueError(ref + " 扣款项目或金额需核实")
                if row in seen:
                    issues.append(ref + " 存在相同扣款，须确认是独立发生")
                seen.add(row)
                p["deduction"] += D(str(row[3]))
            else:
                cross = "跨期" in str(row[9] if len(row) > 9 else "")
                fees.append(
                    dict(code=code, ref=ref, personal=row[6], cross_period=cross)
                )
                if cross:
                    issues.append(ref + " 跨期个人餐费单列，不并入本期餐次或工资")
                elif "meals" in p:
                    raise ValueError(ref + " 重复用餐记录")
                else:
                    p["meals"] = row[3:6]
    return (
        Inputs(month=month, rooms=metrics[1][1], employees=list(employees.values())),
        issues,
        fees,
    )


def clean(cell, value):
    cell.value = value
    if isinstance(value, str):
        cell.data_type = "s"


SALARY_FIELDS = (
    "sequence",
    "name",
    "job",
    "base",
    "performance",
    "quality",
    "safety",
    "night",
    "leave",
    "share",
    "holiday",
    "gross",
)
MEAL_FIELDS = (
    "sequence",
    "name",
    "job",
    "breakfast_rate",
    "breakfast_count",
    "lunch_rate",
    "lunch_count",
    "dinner_rate",
    "dinner_count",
    "meal_total",
)


def layout(content, kind):
    book = load_workbook(checked(content), keep_links=False)
    salary = kind == "salary"
    if len(book.worksheets) < (1 if salary else 3):
        raise ValueError("模板缺少工作表")
    ws = book.worksheets[0]
    if any(x.max_row > 10000 or x.max_column > 150 for x in book.worksheets):
        raise ValueError("模板过大")
    candidates = {
        "序号": "sequence",
        "职名": "job",
        "岗位": "job",
        "姓名": "name",
        "基本工资": "base",
        "绩效考核工资": "performance",
        "工作质量考核": "quality",
        "安全考核": "safety",
        "夜餐补助": "night",
        "休假考核": "leave",
        "年休核增": "share",
        "合计1": "gross",
        "应发合计": "gross",
        "加班费": "holiday",
        "合计": "meal_total",
    }
    header = next(
        (r for r in ws.iter_rows(max_row=10) if any(c.value == "姓名" for c in r)), None
    )
    if not header:
        raise ValueError("缺少姓名表头")
    start = header[0].row + 1
    if any(
        m.min_row == header[0].row and m.max_row > m.min_row
        for m in ws.merged_cells.ranges
    ):
        start += 1
    fields = SALARY_FIELDS if salary else MEAL_FIELDS
    labels = {}
    mapping = {}
    for row in ws.iter_rows(max_row=start - 1):
        for c in row:
            if not isinstance(c.value, str):
                continue
            title = c.value.strip()
            labels[c.coordinate] = title
            key = candidates.get(title)
            if title.endswith("法定加班费"):
                key = "holiday"
            if key in fields:
                mapping.setdefault(key, c.column)
            if not salary and title in ("早餐", "午餐", "晚餐"):
                meal = {"早餐": "breakfast", "午餐": "lunch", "晚餐": "dinner"}[title]
                mapping[meal + "_rate"] = c.column
                mapping[meal + "_count"] = c.column + 1
    return dict(
        columns=mapping,
        labels=labels,
        start=start,
        fields=fields,
        header_row=header[0].row,
        width=ws.max_column,
    )


def validate_layout(info, mapping):
    required = set(info["fields"])
    if (
        not isinstance(mapping, dict)
        or set(mapping) != required
        or any(
            type(v) is not int or not 1 <= v <= info["width"] for v in mapping.values()
        )
        or len(set(mapping.values())) != len(required)
    ):
        raise ValueError("请逐列指定不重复的有效列号")
    return {"start": info["start"], "columns": mapping}


def workbook(reports, kind, template=None, mapping=None):
    """reports contains one reviewed version per month, sorted by month."""
    book = (
        load_workbook(checked(template), keep_links=False) if template else Workbook()
    )
    seed = reports[-1]
    year, month = map(int, seed["month"].split("-"))
    quarter = (month - 1) // 3 * 3 + 1
    months = (
        [seed["month"]]
        if kind == "salary"
        else [f"{year}-{m:02d}" for m in range(quarter, quarter + 3)]
    )
    if template:
        if len(book.worksheets) < len(months):
            raise ValueError("模板缺少工作表")
        for ws in book.worksheets[len(months) :]:
            book.remove(ws)
    else:
        book.remove(book.active)
    for i, period in enumerate(months):
        record = next((x for x in reports if x["month"] == period), None)
        ws = book.worksheets[i] if template else book.create_sheet()
        ws.title = period
        salary = kind == "salary"
        start = 5 if salary else 4
        if template:
            if not mapping:
                info = layout(template, kind)
                mapping = validate_layout(info, info["columns"])
            start = mapping["start"]
            for merged in list(ws.merged_cells.ranges):
                if merged.min_row >= start:
                    ws.unmerge_cells(str(merged))
            for row in ws.iter_rows(min_row=start):
                for cell in row:
                    if not isinstance(cell, MergedCell):
                        cell.value = None
                        cell.comment = None
                        cell.hyperlink = None
        else:
            labels = ["序号", "姓名", "职名"] + (
                [
                    "基本工资",
                    "绩效",
                    "工作质量",
                    "安全",
                    "夜餐",
                    "休假考核",
                    "年休核增",
                    "法定加班",
                    "应发合计",
                ]
                if salary
                else [
                    "早餐标准",
                    "次数",
                    "中餐标准",
                    "次数",
                    "晚餐标准",
                    "次数",
                    "合计",
                ]
            )
            for col, value in enumerate(labels, 1):
                ws.cell(start - 1, col, value)
                ws.column_dimensions[ws.cell(start - 1, col).column_letter].width = 17
        if not template or start >= (5 if salary else 4):
            ws["A2" if salary else "A1"] = (
                period
                + (" 应发工资" if salary else " 劳务餐补")
                + ("" if record else "（缺少当月资料）")
            )
        if not record:
            continue
        totals = Counter()
        for seq, r in enumerate(record["result"]["rows"], 1):
            values = [seq, r["name"], r["job"]]
            if salary:
                values += [
                    D(r["parts"][key])
                    for key in (
                        "base",
                        "performance",
                        "quality",
                        "safety",
                        "night",
                        "leave",
                        "share",
                        "holiday",
                    )
                ]
                values.append(D(r["gross"]))
            else:
                for rate, n in zip(record["rule"]["meal_rates"], r["meals"]):
                    values.extend([D(rate), n])
                values.append(D(r["meal_total"]))
            for col, value in enumerate(values, 1):
                field = (SALARY_FIELDS if salary else MEAL_FIELDS)[col - 1]
                target = mapping["columns"][field] if mapping else col
                clean(ws.cell(start + seq - 1, target), value)
                if col > 3 and (salary or col in (5, 7, 9, 10)):
                    totals[target] += value
        end = start + record["result"]["count"]
        ws.cell(end, mapping["columns"]["sequence"] if mapping else 1, "合计")
        for col, value in totals.items():
            ws.cell(end, col, money(value))
    out = BytesIO()
    book.save(out)
    return out.getvalue()
