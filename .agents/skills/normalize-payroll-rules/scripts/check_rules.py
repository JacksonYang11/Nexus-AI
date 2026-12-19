"""Check a Nexus payroll draft and optionally render the same records as Markdown."""
import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

FIELDS = {
    "依据": "类型 文件 位置",
    "人员": "标识 状态",
    "标准": "名称 范围 值 单位",
    "项目": "名称 处理 归属",
    "输入": "名称 粒度 单位 来源字段 缺失处理",
    "规则": "名称 项目 条件 算法 引用",
    "输出": "名称 用途",
    "问题": "类别 涉及 影响 提问 状态",
    "变更": "日期 涉及 内容",
}
CHOICES = {
    ("依据", "类型"): "原始 确认 模板 当期 转录 模拟 历史",
    ("项目", "处理"): "参与计算 仅展示 不适用 待确认",
    ("人员", "状态"): "已匹配 待匹配 排除",
    ("问题", "状态"): "待确认 已解决",
}
DATES = ("起日", "止日", "生效日", "失效日", "入职日", "转正日", "离职日", "日期", "确认日")
REF_PREFIX = {"输入": "D", "标准": "V", "规则": "R"}
FORMULA_ID = re.compile(r"(?<![A-Za-z0-9_])[DVR][0-9]+(?![A-Za-z0-9_])")


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"重复字段 {key}")
        result[key] = value
    return result


def require(condition, message):
    if not condition:
        raise ValueError(message)


def text(value):
    return isinstance(value, str) and bool(value.strip())


def strings(value, label, empty=False):
    require(isinstance(value, list) and (empty or value) and all(map(text, value)),
            f"{label} 应为{'可空' if empty else '非空'}文字数组")
    require(len(value) == len(set(value)), f"{label} 出现重复值")
    return value


def dates(row, label):
    for key in DATES:
        value = row.get(key)
        if value is not None:
            require(text(value) and len(value) == 10 and date.fromisoformat(value).isoformat() == value,
                    f"{label} {key} 应为 YYYY-MM-DD")
    for start, end in (("起日", "止日"), ("生效日", "失效日"), ("入职日", "离职日")):
        if row.get(start) and row.get(end):
            require(row[start] <= row[end], f"{label} {start} 晚于 {end}")


def check(data):
    require(isinstance(data, dict) and data.get("模板版本") == "1.0", "需要模板版本 1.0")
    extra = data.keys() - set(FIELDS) - {"模板版本", "档案"}
    require(not extra, f"未知顶层字段 {sorted(extra)}")
    info = data.get("档案")
    require(isinstance(info, dict), "缺少档案")
    for key in ("单位", "范围", "版本"):
        require(text(info.get(key)), f"档案缺少{key}")
    require(info.get("用途") in ("业务草稿", "模拟"), "档案用途应为业务草稿或模拟")
    strings(info.get("目标"), "档案目标")
    dates(info, "档案")
    require(data.get("依据"), "请登记来源文件和位置")
    records, groups = {}, {}
    for group, required in FIELDS.items():
        rows = data.get(group, [])
        require(isinstance(rows, list), f"{group} 应为数组")
        for n, row in enumerate(rows, 1):
            label = f"{group}第{n}条"
            require(isinstance(row, dict), f"{label} 应为对象")
            code = row.get("编号")
            require(text(code) and code == code.strip() and code not in records,
                    f"{label} 编号缺失、含首尾空格或重复 {code}")
            if group in REF_PREFIX:
                prefix = REF_PREFIX[group]
                require(re.fullmatch(prefix + "[0-9]+", code), f"{label} 编号请用 {prefix} 加数字")
            records[code], groups[code] = row, group
            for key in required.split():
                require(key in row, f"{code} 缺少{key}")
                if key not in ("归属", "涉及", "引用") and not (key == "值" and row[key] is None):
                    require(text(row[key]), f"{code} {key} 应为非空文字")
                choices = CHOICES.get((group, key))
                if choices:
                    require(row[key] in choices.split(), f"{code} {key} 可选 {choices}")
            dates(row, code)

    def refs(ids, allowed, label, *, empty=False):
        for ref in strings(ids, label, empty):
            require(groups.get(ref) in allowed, f"{label} 引用不存在或类型错误 {ref}")

    if info["用途"] == "业务草稿":
        require(any(s["类型"] != "模拟" for s in data["依据"]), "只有模拟资料，请单独使用模拟档案")
    if "依据" in info:
        refs(info["依据"], {"依据"}, "档案依据")
        if info["用途"] == "业务草稿":
            require(all(records[s]["类型"] != "模拟" for s in info["依据"]), "业务档案不能使用模拟配置作依据")
    entries = info.get("业务条目", [])
    require(isinstance(entries, list), "业务条目应为数组")
    covered = set()
    for index, entry in enumerate(entries, 1):
        label = f"业务条目第{index}行"
        require(isinstance(entry, dict) and all(text(entry.get(k)) for k in ("分类", "事项", "内容")),
                f"{label} 需要分类、事项和内容")
        refs(entry.get("关联"), set(FIELDS), label)
        if text(entry.get("待确认")):
            covered.update(entry["关联"])
    if entries:
        missing = [q["编号"] for q in data.get("问题", [])
                   if q["状态"] == "待确认" and q["编号"] not in covered]
        require(not missing, f"业务条目缺少待确认问题 {missing}")
    blocked, pending, targets, graph = set(), set(), set(), {}
    for code, row in records.items():
        group = groups[code]
        if group != "依据":
            refs(row.get("依据"), {"依据"}, f"{code} 依据")
            if info["用途"] == "业务草稿" and group != "问题":
                require(all(records[s]["类型"] != "模拟" for s in row["依据"]),
                        f"{code} 业务资料混入模拟依据，请拆档")
        if group == "项目":
            dest = row["归属"]
            require(isinstance(dest, dict) and all(text(k) and v in ("加", "减") for k, v in dest.items()),
                    f"{code} 归属应为结果名到加或减的对象")
            if row["处理"] in ("不适用", "仅展示"):
                require(not dest, f"{code} 非计算项目不可计入结果")
            if row["处理"] == "待确认":
                pending.add(code)
        if group in ("规则", "标准") and "项目" in row:
            refs([row["项目"]], {"项目"}, f"{code} 项目")
            require(records[row["项目"]]["处理"] in ("参与计算", "待确认"),
                    f"{code} 不能给仅展示或不适用项目绑定计算")
        if (group == "标准" and row["值"] is None) or (
                group != "问题" and row.get("状态") in ("待匹配", "待确认")):
            pending.add(code)
        if group == "规则":
            targets.add(row["项目"])
            refs(row["引用"], {"标准", "输入", "规则"}, f"{code} 引用", empty=True)
            graph[code] = [r for r in row["引用"] if groups[r] == "规则"]
            branches = row.get("分支", [])
            require(isinstance(branches, list) and all(
                isinstance(b, dict) and text(b.get("条件")) and text(b.get("结果")) for b in branches),
                f"{code} 分支应为含条件和结果的对象数组")
            # Only scan normalized expressions. Source quotations may contain Excel addresses.
            expressions = [row["条件"], row["算法"], str(row.get("否则", ""))]
            expressions.extend(b[k] for b in branches for k in ("条件", "结果"))
            missing = set(FORMULA_ID.findall(" ".join(expressions))) - set(row["引用"])
            require(not missing, f"{code} 条件或公式缺少引用 {sorted(missing)}")
        if group in ("规则", "标准") and "覆盖" in row:
            refs([row["覆盖"]], {group}, f"{code} 覆盖")
            graph.setdefault(code, []).append(row["覆盖"])
        if group == "输出" and "映射" in row:
            require(isinstance(row["映射"], dict), f"{code} 映射应为对象")
            for key, ids in row["映射"].items():
                refs(ids, {"项目"}, f"{code} 映射 {key}")
                require(all(records[r]["处理"] != "不适用" for r in ids), f"{code} 输出包含不适用项目")
        if group in ("问题", "变更"):
            refs(row["涉及"], set(FIELDS), f"{code} 涉及")
            if group == "问题":
                if row["状态"] == "待确认":
                    blocked.update(row["涉及"])
                else:
                    require(text(row.get("答复")) and any(records[s]["类型"] == "确认" for s in row["依据"])
                            and (info["用途"] == "模拟" or all(records[s]["类型"] != "模拟" for s in row["依据"])),
                            f"{code} 关闭问题需要答复及确认依据")

    for row in data.get("项目", []):
        if row["处理"] == "参与计算":
            require(row["编号"] in targets, f'{row["编号"]} 缺少规则，请补充或转待确认')
    require(not pending - blocked, f"请补充待确认问题涉及的编号 {sorted(pending - blocked)}")
    visiting, done = set(), set()

    def visit(code):
        require(code not in visiting, f"循环依赖或覆盖 {code}")
        if code not in done:
            visiting.add(code)
            for child in graph.get(code, []):
                visit(child)
            visiting.remove(code)
            done.add(code)

    for code in graph:
        visit(code)
    return sum(q["状态"] == "待确认" for q in data.get("问题", []))


def cell(value):
    if value is None:
        return "未提供"
    if isinstance(value, list):
        return "、".join(map(cell, value)) or "—"
    if isinstance(value, dict):
        return "，".join(f"{cell(k)}＝{cell(v)}" for k, v in value.items()) or "—"
    return (str(value).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace("|", "&#124;").replace("\n", " ").replace("\r", " "))


def business_markdown(info):
    sections = {}
    for entry in info["业务条目"]:
        sections.setdefault(entry["分类"], []).append(entry)
    lines = [f'# {cell(info["单位"])}薪酬规则与工资标准', "",
             f'{cell(info["用途"])} · {cell(info["版本"])} · {cell(info["范围"])}']
    for heading, entries in sections.items():
        fields = ["事项", "内容"]
        if any(row.get("待确认") for row in entries):
            fields.append("待确认")
        lines.extend(["", f"## {cell(heading)}", "", "| " + " | ".join(fields) + " |",
                      "| " + " | ".join(["---"] * len(fields)) + " |"])
        for row in entries:
            lines.append("| " + " | ".join(cell(row.get(k, "—")) for k in fields) + " |")
    return "\n".join(lines) + "\n"


def markdown(data):
    info = data["档案"]
    if info.get("业务条目"):
        return business_markdown(info)
    names = {r["编号"]: r["名称"] for g in ("标准", "输入", "规则", "项目")
             for r in data.get(g, [])}
    lines = [f'# {cell(info["单位"])}薪酬规则档案', ""]
    for key, value in info.items():
        if key not in ("单位", "业务条目"):
            lines.append(f"- **{cell(key)}**　{cell(value)}")
    for group in ("问题", "项目", "标准", "规则", "输入", "人员", "输出", "变更", "依据"):
        rows = data.get(group)
        if not rows:
            continue
        lines.extend(["", f"## {group}", ""])
        keys = list(dict.fromkeys(["编号", *FIELDS[group].split(), *(k for row in rows for k in row)]))
        if group == "规则" or (group in ("问题", "输入", "输出") and len(keys) > 8):
            for row in rows:
                title = "提问" if group == "问题" else "名称"
                lines.extend([f'### {cell(row["编号"])}　{cell(row[title])}', ""])
                for key, value in row.items():
                    if group == "规则" and key == "分支":
                        for branch in value:
                            lines.append(f'- {cell(branch["条件"])} → {cell(branch["结果"])}')
                    elif group == "规则" and key in ("项目", "引用"):
                        ids = [value] if key == "项目" else value
                        if ids:
                            lines.append(f"- **{key}**　" + "、".join(f"{cell(i)}（{cell(names[i])}）" for i in ids))
                    elif key not in (title, "编号"):
                        lines.append(f"- **{cell(key)}**　{cell(value)}")
                lines.append("")
            continue

        def line(values):
            return "| " + " | ".join(map(cell, values)) + " |"

        lines.extend([line(keys), line(["---"] * len(keys))])
        lines.extend(line(row.get(k, "") for k in keys) for row in rows)
    return "\n".join(lines).rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--markdown", type=Path)
    args = parser.parse_args()
    data = json.loads(args.archive.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_keys)
    count = check(data)
    if args.markdown:
        report = markdown(data)
        with args.markdown.open("x", encoding="utf-8") as output:
            output.write(report)
    print(f"结构检查通过，待确认 {count} 项。未执行算薪或业务审批。")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        sys.exit(f"检查失败：{error}")
