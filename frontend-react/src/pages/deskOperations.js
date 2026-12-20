import { byId, safe, money, icon, Docs, ProjectFlow } from "../runtime.js";
import { deskCache } from "./evidence.js";

// These selectors point to the loaded, de-identified records. No decisions
// or payroll fields are changed by a source lookup, filter or comparison.
export function deskOperations(code, role, evidence) {
  const { signal } = evidence;
  const bar = byId("roleActions"),
    drawer = byId("evidenceDetail"),
    area = byId("sourceTable");
  const data = (key) => Docs.data(code, key);
  const read = () => data(evidence.current());
  const display = (value) => (value == null ? "未填写" : money(value));
  const keyOf = (record) => record?.[1];
  const pane = byId("evidence");
  const names = ["资料核对", "计薪规则", "工资明细", "差异复核"];
  byId("workHeading").textContent = names[role];
  bar.hidden = false;
  const mem = deskCache(code, role);
  function button(parent, label, action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = action;
    parent.append(b);
    return b;
  }
  const tool = (label, action) => button(bar, label, action);
  // Keep the active shortcut in sync with the table's own filter, including
  // when the same document is opened from a handoff or a saved session.
  function filterTools(groups) {
    const controls = groups.map(([label, key, filter]) =>
      tool(label, () => view(key ?? evidence.current(), filter)),
    );
    const sync = () => {
      const chosen = area.querySelector(".pd-filter")?.value || "";
      const current = area.querySelector(".pd-file")?.value ?? evidence.current();
      controls.forEach((btn, i) => {
        const [, key, filter] = groups[i];
        btn.setAttribute("aria-pressed", (key == null || key === current) && filter === chosen);
      });
    };
    area.addEventListener("change", sync, {capture:true, signal});
    area.addEventListener("work:sheet", sync, {signal});
    sync();
  }
  function close() {
    drawer.hidden = true;
    drawer.replaceChildren();
  }
  function show(title, copy, links = []) {
    drawer.innerHTML = `<div class="trace-title"><b>${safe(title)}</b><button aria-label="关闭详情">${icon("close")}</button></div>
      <div class="trace-text">${safe(copy)}</div><div class="trace-links"></div>`;
    drawer.querySelector("button").onclick = close;
    const linksEl = drawer.querySelector(".trace-links");
    for (const [label, action] of links) button(linksEl, label, action);
    drawer.hidden = false;
    drawer.scrollTop = 0;
  }
  function view(key, filter, focus) {
    close();
    // A deliberate lookup before the secretary reports a finding selects
    // the source cell without marking it as a pending decision.
    if (
      typeof focus === "string" &&
      !ProjectFlow.project(code).decisions[focus] &&
      ProjectFlow.evidence(code)?.focus !== focus
    ) {
      const rows = data(key).rows;
      const [rowIndex, column] = {
        meals: () => [rows.findIndex((row) => row[0] === 13), 6],
        onsite: () => [0, 3],
        deferred: () => [
          rows.findIndex((row) => row[2] > 0 && row[3] == null),
          3,
        ],
        unassigned: () => [
          rows.findIndex((row) => row[0] === 6 && row[2] === 6),
          1,
        ],
        missing: () => [0, 2],
      }[focus]();
      focus = { key, rowIndex, column };
    }
    evidence.open(key, focus, true);
    const select = area.querySelector(".pd-filter");
    if (
      select &&
      filter !== undefined &&
      Array.from(select.options).some((o) => o.value === filter)
    ) {
      select.value = filter;
      select.dispatchEvent(new Event("change"));
    }
  }
  function source() {
    const d = read();
    show(d.title + " · " + d.rows.length + " 行", d.source + "\n" + d.note);
  }
  function inspect() {
    const d = read();
    const count = d.rows.filter((row) => row.some((v) => v == null)).length;
    const fields = d.columns.filter((_, i) =>
      d.rows.some((row) => row[i] != null && row[i] !== ""),
    );
    show(
      "识别字段 · " + fields.length + " / " + d.columns.length + " 列",
      fields.slice(0, 13).join(" · ") +
        (fields.length > 13 ? " 等" : "") +
        "\n" +
        count +
        " 行含未转录或未提供的字段。空白与零值分别保留。",
    );
  }
  function audit() {
    if (code === "A") {
      const meals = data("meals").rows,
        additional = meals.find((row) => String(row[2]).includes("跨期"));
      if (!additional) return source();
      const normal = meals.find(
        (row) => row[1] === additional[1] && row[2] === "当期",
      );
      if (!normal) return source();
      const affected = normal[1];
      show(
        affected + " · 两笔个人餐费",
        `当期 G${normal[0]}　${display(normal[6])}　＋　跨期 G${additional[0]}　${display(additional[6])}　＝　${display(normal[6] + additional[6])}\n个人缴纳与 H 列餐补分开，不影响预计应发。`,
        [
          ["用餐表 G" + additional[0], () => view("meals", undefined, "meals")],
          [
            "核对应发",
            () =>
              view("salary", undefined, {
                key: "salary",
                id: affected,
                column: 3,
              }),
          ],
        ],
      );
    } else if (code === "B") {
      const rows = data("review").rows;
      const changed = rows.filter((r) => r[2] !== (r[3] || 0));
      const sum = (i) => rows.reduce((s, r) => s + (r[i] || 0), 0);
      show(
        "原表与参考表 · " + changed.length + " 笔差异",
        "CG 延付 " +
          display(sum(2)) +
          "　/　Y 参考延付 " +
          display(sum(3)) +
          "　/　相差 " +
          display(sum(2) - sum(3)) +
          "\n参考列空白不能证明已取消延付。点击编号核对两张表。",
        changed.map((r) => [
          r[1],
          () =>
            view("salary", undefined, { key: "salary", id: r[1], column: 4 }),
        ]),
      );
    } else {
      const [summary, logistics, outsourced] = data("review").rows;
      show(
        "9 月费用表 · 8 月工资所属期",
        [summary, logistics, outsourced]
          .map((r) => r[0] + "　" + r[2])
          .join("\n"),
        [
          [
            "查看汇总",
            () =>
              view("review", undefined, {
                key: "review",
                rowIndex: 0,
                column: 2,
              }),
          ],
          ["核实补漏", () => view("missing", undefined, "missing")],
          ["核查基础标准", () => view("salary", "无基础表")],
        ],
      );
    }
  }
  function amount({ key, row, column, source: origin, coordinate }) {
    const d = data(key);
    if (!row || !d.amount?.includes(column)) return;
    const id = keyOf(row),
      value = row[column];
    const title = id + "　" + d.columns[column] + "　" + display(value);
    const links = [];
    let note = d.note;
    if (key === "salary" && code === "A") {
      const [
        ,
        ,
        ,
        gross,
        basic,
        perf,
        quality,
        safety,
        night,
        deduction,
        absence,
        added,
      ] = row;
      const terms = [
        basic,
        perf,
        quality,
        safety,
        night,
        deduction,
        absence,
        added,
      ];
      const shown =
        terms.every((v) => typeof v === "number") &&
        Math.round(
          (basic +
            perf +
            quality +
            safety +
            night -
            deduction -
            absence +
            added) *
            100,
        ) === Math.round(gross * 100);
      note = `考勤第 ${row[0]} 行 · 主数据第 ${row[12]} 行 · 原表对账 G${row[13]}　${display(row[14])}`;
      if (shown)
        note +=
          "\n" +
          terms
            .map(
              (n, i) =>
                (i === 0 ? "" : i === 5 || i === 6 ? " − " : " + ") +
                d.columns[i + 4] +
                " " +
                n,
            )
            .join("") +
          " = " +
          display(gross);
      else note += "\n分项与应发尚未核平。";
      links.push([
        "考勤原行",
        () =>
          view("attendance", undefined, { key: "attendance", id, column: 3 }),
      ]);
      if (deduction)
        links.push([
          "质量扣款",
          () =>
            view("deductions", undefined, { key: "deductions", id, column: 2 }),
        ]);
    } else if (key === "salary" && code === "B") {
      const onsite = row[2] === "驻场";
      const input = onsite ? "onsite" : "attendance";
      note = `费用表 X${row[6]}　${display(row[3])} 为参考应发。\n${onsite ? "驻场月工资基础" : "单位薪资原表"}第 ${row[0]} 行　${onsite ? "固定月薪" : "BH 底薪"} ${display(row[13])}　${onsite ? "G 暂计延付" : "CG 延付"} ${display(row[4])}　参考 Y ${display(row[5])}`;
      if (!onsite)
        note += `　当月绩效 ${display(row[16])}　缺勤应扣 O ${display(row[11])}。半年绩效仅供查看。`;
      links.push(
        [
          "查看基础行",
          () =>
            view(input, undefined, {
              key: input,
              id,
              column:
                column === 4 ? (onsite ? 4 : 16) : Math.max(3, column - 10),
            }),
        ],
        [
          "延付对照",
          () => view("review", undefined, { key: "review", id, column: 2 }),
        ],
      );
    } else if (key === "salary" && code === "C") {
      note = `基础工资 C${row[0]}　${display(row[2])}　原始标准 ${row[4] ? "B" + row[4] + " " + display(row[5]) : "未提供"}　费用参考 ${row[6]}\n${row[3]}。此处仅核对基础标准，应发金额待确认。`;
      if (row[3] === "缺原图")
        links.push(["独立补漏", () => view("missing", undefined, "missing")]);
      else
        links.push([
          "考勤转录",
          () =>
            view("attendance", undefined, { key: "attendance", id, column: 1 }),
        ]);
    } else if (key === "onsite") {
      note = `基础表 F${row[0]}　${display(row[3])}　G${row[0]} 延付 ${display(row[4])}　费用表 X${row[6]}　${display(row[7])}\n暂按满月、延付 0 元试算，实际出勤和延付仍待核实。`;
      links.push([
        "全员薪资对照",
        () => view("salary", undefined, { key: "salary", id, column: 3 }),
      ]);
    } else if (code === "B" && key === "review") {
      note = `${["驻场试算","驻场模拟"].includes(row[4]) ? "驻场试算 G" : "原表 CG"}${row[0]}　${display(row[2])}　参考 Y${row[5]}　${display(row[3])}\n${row[4] === "驻场模拟" ? "驻场试算" : row[4]}。参考延付无值时保留空白。`;
      links.push([
        "全员薪资对照",
        () => view("salary", undefined, { key: "salary", id, column: 4 }),
      ]);
    }
    links.push(["查看来源", source]);
    if (coordinate && origin) note = origin + " · " + coordinate + "\n" + note;
    show(title, note, links);
  }
  if (role === 0) {
    tool("查看来源", source);
    tool("识别字段", inspect);
    const shortcut = {
      A: ["筛跨期餐费", "meals", "跨期人员"],
      B: ["筛缺勤记录", "attendance", "有缺勤"],
      C: ["筛待归属", "attendance", "待归属"],
    }[code];
    filterTools([shortcut, ["全部记录", null, ""]]);
  }
  if (role === 1) {
    const d = data("rules");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "选择计薪条款");
    d.rows.forEach((row) => select.add(new Option(row[1], row[1])));
    if (mem.clause && d.rows.some((row) => row[1] === mem.clause))
      select.value = mem.clause;
    bar.append(select);
    const mapping = {
      A: [
        ["岗位人员", "salary", ""],
        ["考核工资适用人员", "rooms", ""],
        ["有夜班人员", "attendance", "有夜班"],
        ["有年休人员", "attendance", "有年休"],
        ["有休假扣减人员", "salary", "有休假扣减"],
        ["用餐人员", "meals", ""],
      ],
      B: [
        ["单位原表人员", "attendance", ""],
        ["有缺勤人员", "attendance", "有缺勤"],
        ["涉及补差人员", "salary", "补差"],
        ["驻场人员", "onsite", ""],
        ["费用表个人扣款", "salary", ""],
      ],
      C: [
        ["已转录人员与待归属行", "attendance", ""],
        ["法定加班、事假记录", "attendance", ""],
        ["有病假记录的人员", "attendance", ""],
        ["原图转录范围", "attendance", ""],
        ["后勤与形式外包", "review", ""],
      ],
    }[code];
    const rule = () => {
      const i = select.selectedIndex;
      const [scope, target, filter] = mapping[i];
      const [basis, title, text] = d.rows[i];
      deskCache(code, role, { clause: title });
      view("rules", undefined, { key: "rules", rowIndex: i, column: 2 });
      show(basis + " · " + title, text + "\n适用范围　" + scope, [
        [data(target).title, () => view(target, filter)],
      ]);
    };
    select.onchange = rule;
    tool("适用范围", rule);
    tool("关联标准", () => {
      const [, target, filter] = mapping[select.selectedIndex];
      view(target, filter);
    });
    tool("规则来源", () => {
      view("rules");
      source();
    });
  }
  if (role === 2) {
    const groups = {
      A: [
        ["预计应发", "salary", ""],
        ["质量扣款", "salary", "有扣款"],
        ["休假扣减", "salary", "有休假扣减"],
      ],
      B: [
        ["参考应发", "salary", ""],
        ["驻场月薪", "onsite", ""],
        ["补差", "salary", "补差"],
        ["延付差异", "salary", "延付差异"],
      ],
      C: [
        ["基础工资", "salary", ""],
        ["无基础表", "salary", "无基础表"],
        ["零标准", "salary", "零标准"],
      ],
    }[code];
    filterTools(groups);
    const hint = document.createElement("span");
    hint.textContent = "点金额看来源";
    bar.append(hint);
  }
  if (role === 3) {
    tool("对比差异", audit);
    const targets = {
      A: [["餐费原行", "meals"]],
      B: [
        ["延付差异", "deferred"],
        ["驻场标准", "onsite"],
      ],
      C: [
        ["疑行转录", "unassigned"],
        ["独立补漏", "missing"],
      ],
    }[code];
    targets.forEach(([label, issue]) =>
      tool(label, () => view(Docs.evidence(issue).key, undefined, issue)),
    );
    tool("复核表", () => view("review", ""));
  }
  area.addEventListener("docs:cell", (e) => amount(e.detail), {signal});
  area.addEventListener("docs:change", close, {signal});
  pane.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden && !byId("sourceModal").open) {
      e.preventDefault();
      close();
    }
  }, {signal});
  signal.addEventListener("abort", () => { bar.replaceChildren(); close(); }, {once:true});
}
