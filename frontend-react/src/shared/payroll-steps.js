import { openContract } from "../open-contract.js";
import { activeA } from "../aPayroll.js";
import { readerZoom } from "./form-zoom.js";
import { icon, safe } from "./ui.js";
import { Office } from "./office.js";
import { PayrollRecords } from "./records.js";
import { ProjectFlow } from "./flow.js";

// A uses the monthly view, with only confirmed corrections projected over the original.
// Amounts are converted to integer cents before addition or apportionment.
export const PayrollSteps =  (() => {
  const cents = (n) => Math.round(n * 100);
  const total = (rows, field) =>
    rows.reduce((sum, r) => sum + cents(r[field] ?? 0), 0) / 100;
  const num = (n) =>
    n == null
      ? "未填"
      : n.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  const yuan = (n) => (n == null ? "暂缺" : "¥" + num(n));
  const choice = (code) => Office?.projects?.[code]?.decisions || {};
  const chapters = {
    A: [1, 2, 3, 1, 4, 4, 7],
    B: [1, 4, 2, 3, 5],
    C: [1, 2, 3, 4],
  };
  const baseByRole = {
    门卫巡守员: 3000,
    宾馆服务员: 2500,
    "宾馆服务员（综合）": 2500,
    综合维修工: 2500,
  };
  const nightDates = (days) =>
    days.flatMap((mark, i) => (mark === "夜" ? [i + 1] : []));
  const leaveDates = (days) =>
    days.flatMap((mark, i) => {
      const dow = new Date(Date.UTC(2026, 7, i + 1)).getUTCDay();
      return mark === "年" && dow > 0 && dow < 6 ? [i + 1] : [];
    });
  function companyA() {
    const projection=activeA(), a=projection.data;
    // Position and source coordinates come from the masked staff mapping.
    // The original G-column reference is carried solely for independent review.
    const roster = new Map(
      a.salary.map((row) => [
        row[1],
        {
          role: row[2],
          masterRow: row[12],
          referenceRow: row[13],
          reference: row[14],
        },
      ]),
    );
    const roomRate =
      a.rooms >= 21
        ? 100
        : a.rooms >= 11
          ? 66
          : a.rooms >= 6
            ? 33
            : a.rooms >= 1
              ? 10
              : 0;
    const rows = a.time.map((t) => {
      const [attendanceRow, id, shift] = t;
      const mapped = roster.get(id);
      const item=projection.employees.find(person=>person.id===id);
      const dates = nightDates(t.slice(6)),
        leave = leaveDates(t.slice(6));
      const charges = a.deductions.filter((row) => row[1] === id);
      const food = a.meals.filter((row) => row[1] === id);
      const qualityLeave = Math.round((60000 * leave.length) / 21.75);
      const safetyLeave = Math.round((50000 * leave.length) / 21.75);
      return {
        ...mapped,
        id,
        shift,
        attendanceRow,
        dates,
        leave,
        charges,
        food,
        base: baseByRole[mapped.role],
        performance: (650 * roomRate) / 100,
        quality: 600,
        safety: 500,
        nights:item.nights, rate:item.rate, corrected:item.updated,
        night: item.amount,
        qualityDeduction: total(charges, 2),
        qualityLeave: qualityLeave / 100,
        safetyLeave: safetyLeave / 100,
        absence: (qualityLeave + safetyLeave) / 100,
        shared: 0,
        received: [],
        allocated: [],
        meal: total(
          food.filter((r) => r[2] === "当期"),
          6,
        ),
        mealPrior: total(
          food.filter((r) => r[2] !== "当期"),
          6,
        ),
      };
    });
    for (const giver of rows) {
      if (!giver.absence || giver.role.includes("综合）")) continue;
      const peers = rows
        .filter((row) => row !== giver && row.role === giver.role)
        .sort((a, b) => a.id.localeCompare(b.id));
      if (!peers.length) continue;
      const pool = cents(giver.absence),
        regular = Math.round(pool / peers.length);
      peers.forEach((peer, i) => {
        const part = i === peers.length - 1 ? pool - regular * i : regular;
        peer.shared = (cents(peer.shared) + part) / 100;
        peer.received.push({ id: giver.id, amount: part / 100 });
        giver.allocated.push({ id: peer.id, amount: part / 100 });
      });
    }
    for (const r of rows) {
      r.assessment =
        (cents(r.performance) + cents(r.quality) + cents(r.safety)) / 100;
      const fields = [
        r.base,
        r.assessment,
        r.night,
        -r.qualityDeduction,
        -r.absence,
        r.shared,
      ];
      r.gross = fields.reduce((sum, v) => sum + cents(v), 0) / 100;
    }
    const totals = Object.fromEntries(
      [
        "base",
        "performance",
        "quality",
        "safety",
        "assessment",
        "night",
        "qualityDeduction",
        "absence",
        "shared",
        "gross",
        "meal",
        "mealPrior",
      ].map((field) => [field, total(rows, field)]),
    );
    return { code: "A", rows, projection, roomRate, rooms: a.rooms, ...totals };
  }
  function companyB(data) {
    const rows = data.map((r) => {
      const onsite = r[2] === "驻场";
      const parts = onsite ? [r[3]] : [...r.slice(3, 7), ...r.slice(8, 12)];
      const components = parts.reduce((sum, v) => sum + cents(v), 0) / 100;
      const absence = onsite
        ? null
        : Math.round((cents(r[3]) * (r[13] * 0.2 + r[14] + r[15])) / 21.75) /
          100;
      return {
        id: r[1],
        role: r[2],
        base: r[3],
        onsite,
        parts,
        components,
        absence,
        off: r[12],
        sick: r[13],
        personal: r[14],
        absent: r[15],
        attendanceRow: r[0],
        referenceRow: r[17],
        deferred: r[16],
        reference: r[18],
        referenceDeferred: r[19],
        referenceDeduction: r[20],
        guarantee: r[21],
        referenceTopup: r[22],
        referenceRecovery: r[23],
        referenceAbsence: r[24],
      };
    });
    return {
      code: "B",
      rows,
      reference: total(rows, "reference"),
      deferred: total(rows, "deferred"),
      referenceDeferred: total(rows, "referenceDeferred"),
      onsite: total(
        rows.filter((row) => row.onsite),
        "base",
      ),
    };
  }
  function companyC(data) {
    const asDays = (v) => (v === "空白" ? 0 : typeof v === "number" ? v : null);
    const rows = data.salary.map((r) => {
      const [sourceRow, id, base, photo, baseRow, sourceBase] = r;
      const t = data.time.find((line) => line[1] === id);
      const missing = !t;
      const [holiday, sick, personal] = (
        t
          ? t.slice(3, 6)
          : data.missing[1] === id
            ? data.missing.slice(2, 5)
            : [null, null, null]
      ).map(asDays);
      const available =
        !missing &&
        base > 0 &&
        [holiday, sick, personal].every((v) => v != null);
      const holidayPay = available
        ? Math.round((cents(base) * holiday * 3) / 21.75) / 100
        : null;
      const sickCost = available
        ? Math.round((cents(base) * sick * 0.2) / 21.75) / 100
        : null;
      const leaveCost = available
        ? Math.round((cents(base) * personal) / 21.75) / 100
        : null;
      return {
        id,
        base,
        photo,
        missing,
        holiday,
        sick,
        personal,
        sourceBase,
        baseRow,
        sourceRow,
        holidayPay,
        sickCost,
        leaveCost,
        adjusted: available
          ? (cents(base) +
              cents(holidayPay) -
              cents(sickCost) -
              cents(leaveCost)) /
            100
          : null,
      };
    });
    return { code: "C", rows, base: total(rows, "base") };
  }
  const calculate = (code) =>
    ({ A: companyA, B: companyB, C: companyC })[code](
      PayrollRecords[code],
    );
  function steps(code) {
    const p = calculate(code),
      rows = p.rows,
      choices = choice(code);
    const make = (title, summary, detail, key) => ({
      title,
      summary,
      detail,
      key,
    });
    if (code === "A")
      return [
        make(
          "岗位底薪",
          "按岗位匹配 " + rows.length + " 人的基本工资。",
          "基本工资合计 " + yuan(p.base) + "，本期暂按正常在职试算。",
          "salary",
        ),
        make(
          "三项考核",
          "按 " + p.rooms + " 间客房核定绩效档位。",
          "绩效按 " +
            p.roomRate +
            "% 计发，三项考核共 " +
            yuan(p.assessment) +
            "。",
          "rooms",
        ),
        make(
          "夜餐补助",
          "V" + p.projection.version + " · 逐人核对考勤和已登记的夜班更正。",
          p.projection.nights +
            " 个夜班，补助合计 " +
            yuan(p.night) +
            "。",
          "attendance",
        ),
        make(
          "质量扣款",
          "按编号汇总扣款，每笔保留来源行。",
          "共 " +
            rows.reduce((n, r) => n + r.charges.length, 0) +
            " 笔，合计 " +
            yuan(p.qualityDeduction) +
            "。",
          "deductions",
        ),
        make(
          "年休考核",
          "折算年休工作日，分别计算质量和安全扣减。",
          rows.filter((r) => r.absence).length +
            " 人扣减 " +
            yuan(p.absence) +
            "。",
          "attendance",
        ),
        make(
          "同岗分摊",
          "按编号平分扣减额，尾差归同岗最后一人。",
          "同岗核增合计 " + yuan(p.shared) + "。",
          "salary",
        ),
        make(
          "应发工资",
          "合并工资分项，个人餐费单列。",
          rows.length +
            " 人预计应发 " +
            yuan(p.gross) +
            "，跨期餐费 " +
            yuan(p.mealPrior) +
            (choices.meals ? " 已单列。" : " 请小审复核。"),
          "salary",
        ),
      ];
    if (code === "B") {
      const staff = rows.filter((r) => !r.onsite),
        stationed = rows.length - staff.length;
      const result = [
        make(
          "工资组成",
          "汇总 " + staff.length + " 人的底薪、津贴和当月绩效等。",
          "半年绩效另列，原表组成合计 " +
            yuan(total(staff, "components")) +
            "。",
          "attendance",
        ),
        make(
          "驻场标准",
          "匹配 " + stationed + " 名驻场人员的固定月薪。",
          "月薪标准共 " +
            yuan(p.onsite) +
            (choices.onsite
              ? "，按满月出勤、延付 0 元试算。"
              : "，请确认出勤天数和延付金额。"),
          "onsite",
        ),
      ];
      if (choices.onsite)
        result.push(
          make(
            "缺勤应扣",
            "区分病假、事假与旷工，按天试算。",
            "缺勤试扣 " +
              yuan(total(staff, "absence")) +
              "，不重复扣不在岗天数。",
            "attendance",
          ),
          make(
            "保障与补差",
            "比对最低保障与两类补差。",
            "对照 AW 补差 " +
              yuan(total(rows, "referenceTopup")) +
              "、AX 待补扣 " +
              yuan(total(rows, "referenceRecovery")) +
              "。",
            "salary",
          ),
          make(
            "延付对照",
            "对照 CG 原延付和 Y 参考延付。",
            "X 参考应发共 " +
              yuan(p.reference) +
              "，延付两列相差 " +
              yuan(p.deferred - p.referenceDeferred) +
              "。",
            "review",
          ),
        );
      return result;
    }
    return [
      make(
        "基础标准",
        "按员工编号核对基本工资标准。",
        rows.length + " 行基础合计 " + yuan(p.base) + "，不作为应发。",
        "salary",
      ),
      make(
        "加班与事假",
        "按 21.75 天折算日工资。",
        "法定加班按 3 倍试算，事假按日工资试扣。",
        "attendance",
      ),
      make(
        "病假扣款",
        Office.projects.C?.batchRuleVersion ? "按已发布规则核算病假扣款。" : "病假暂按病假天数与 20% 比例试算。",
        Office.projects.C?.batchRuleVersion ? "已核对客户回函，按病假天数 × 日工资 × 20% 核算。" : "原条款引用事假天数，请确认病假扣款应按哪一项天数计算。",
        "rules",
      ),
      make(
        "缺漏与汇总",
        "区分缺失考勤、补漏输入和基础标准。",
        rows.filter((r) => r.adjusted == null).length +
          " 人暂无法核算，请小审核查原因。",
        "missing",
      ),
    ];
  }
  const resumeAt = (code) => ({ A: 6, B: 2, C: 0 })[code];

  const plus = (list) => list.map(num).join(" ＋ ");
  const ref = (label, key, id, column, sourceRow) => ({
    label,
    key,
    focus: { key, id, column, sourceRow },
  });
  const table = (headers, rows) =>
    `<div class="pay-schedule" tabindex="0"><table><thead><tr>${headers.map((h) => `<th>${safe(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${safe(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  function aDetail(p, r, index) {
    const wage = (label, column) => ref(label, "salary", r.id, column);
    const time = (label, column) => ref(label, "attendance", r.id, column);
    const data = {};
    if (index === 0) {
      data.law = "第 11、15 条 · 本期暂按正常在职试算";
      data.formula = "岗位月工资 × 在职比例";
      data.expression = num(r.base) + " × 100%";
      data.amount = r.base;
      data.note =
        "主数据第 " + r.masterRow + " 行 · " + r.role + "，按整月标准计薪。";
      data.refs = [wage("岗位映射", 2), wage("基本工资", 4)];
      data.table = table(
        ["岗位", "人数", "月标准", "小计"],
        Object.keys(baseByRole).map((role) => {
          const people = p.rows.filter((row) => row.role === role);
          return [
            role,
            people.length,
            num(baseByRole[role]),
            num(total(people, "base")),
          ];
        }),
      );
    } else if (index === 1) {
      data.law = "第 8、10、13 条 · 客房指标适用于全员";
      data.formula = "绩效 × 档位比例 ＋ 工作质量 ＋ 安全考核";
      data.expression = "650 × " + p.roomRate + "% ＋ 600 ＋ 500";
      data.amount = r.assessment;
      data.note =
        "散客用房 " +
        p.rooms +
        " 间，" +
        (p.rooms >= 21 ? "达到 21 间全额档。" : "按对应档位发放。");
      data.refs = [
        {
          label: "月度指标 B2",
          key: "rooms",
          focus: { key: "rooms", rowIndex: 0, column: 1 },
        },
        wage("绩效明细", 5),
      ];
      data.table = table(
        ["项目", "本人数额", "全员合计"],
        [
          ["绩效工资", num(r.performance), num(p.performance)],
          ["工作质量", num(r.quality), num(p.quality)],
          ["安全考核", num(r.safety), num(p.safety)],
        ],
      );
    } else if (index === 2) {
      data.law = "第 1、2、7 条 · 逐日班次来自参考结果推算";
      data.formula = "夜班次数 × 每班 "+num(r.rate)+" 元";
      data.expression = r.nights + " × " + num(r.rate);
      data.amount = r.night;
      data.note = r.corrected ? "8 月原表标记 " + r.dates.length + " 班，本期按更正后 " + r.nights + " 班试算。原表逐日标记保留。" : r.dates.length
        ? "8 月夜班日期　" + r.dates.map((n) => n + " 日").join("、")
        : "本月考勤无夜班标记。";
      data.refs = [
        time(
          "考勤第 " + r.attendanceRow + " 行",
          r.dates.length && !r.corrected ? r.dates[0] + 5 : 3,
        ),
      ];
      const days = PayrollRecords.A.time
        .find((t) => t[1] === r.id)
        .slice(6);
      data.table =
        '<div class="pay-days">' +
        days
          .map(
            (day, i) =>
              `<span class="${day === "夜" ? "night" : ""}"><small>${i + 1}</small>${safe(day)}</span>`,
          )
          .join("") +
        "</div>";
    } else if (index === 3) {
      data.law = "工作质量考核 · 按编号逐笔归集";
      data.formula = "同一编号的质量扣款逐笔相加";
      data.expression = r.charges.length
        ? plus(r.charges.map((c) => c[2]))
        : "无扣款记录";
      data.amount = r.qualityDeduction;
      data.note = r.charges.length
        ? "共 " + r.charges.length + " 笔。原表同号的不同扣款逐笔保留。"
        : "本次暂按未扣款试算。";
      data.refs = r.charges.map((c) =>
        ref("扣款 D" + c[0], "deductions", r.id, 2, c[0]),
      );
      if (!data.refs.length) data.refs.push(wage("扣款汇总", 9));
      data.table = table(
        ["原行", "编号", "事由", "扣款额"],
        PayrollRecords.A.deductions.map((c) => [
          "D" + c[0],
          c[1],
          c[3],
          num(c[2]),
        ]),
      );
    } else if (index === 4) {
      data.law = "第 3 条 · 两项分别保留到分";
      data.formula = "质量和安全分别 ÷ 21.75 × 年休工作日";
      data.expression = num(r.qualityLeave) + " ＋ " + num(r.safetyLeave);
      data.amount = r.absence;
      data.note =
        "8 月年休按周一至周五折为 " +
        r.leave.length +
        " 天。" +
        (r.leave.length ? "计入日期 " + r.leave.join("、") + " 日。" : "");
      data.refs = [time("年休折算", 4), wage("休假扣减", 10)];
      data.table = table(
        ["项目", "代入", "扣减额"],
        [
          ["工作质量", "600 ÷ 21.75 × " + r.leave.length, num(r.qualityLeave)],
          ["安全考核", "500 ÷ 21.75 × " + r.leave.length, num(r.safetyLeave)],
        ],
      );
    } else if (index === 5) {
      const source = r.allocated.length
        ? r
        : p.rows.find((item) => item.id === r.received[0]?.id);
      data.law = "第 3 条 · 同岗按编号顺序分摊";
      data.formula = source
        ? "扣减额 ÷ 同岗其他人数，尾差归最后一人"
        : "本岗不参与分摊";
      data.amount = r.shared;
      data.expression = r.received.length
        ? "本人分得 " + plus(r.received.map((x) => x.amount))
        : "本人核增";
      if (r.allocated.length) {
        data.expression =
          num(r.absence) +
          " ÷ " +
          r.allocated.length +
          " ≈ " +
          num(r.allocated[0].amount) +
          " 元／人";
        data.amount = r.allocated.at(-1).amount;
        data.expression += "，末人核增";
      }
      data.note = source
        ? source.id +
          " 扣减 " +
          num(source.absence) +
          " 元，分给 " +
          source.allocated.length +
          " 人。" +
          (source === r ? "本人不参与本笔分配。" : "")
        : r.role.includes("综合）")
          ? "综合服务岗不参与分摊。"
          : "同岗位无人产生可分摊的扣减额。";
      data.refs = [wage("年休核增", 11)];
      if (source) {
        const regular = source.allocated[0].amount;
        data.table = table(
          ["分配对象", "计算", "核增额"],
          source.allocated.map(({ id, amount }, i) => [
            id,
            i === source.allocated.length - 1
              ? num(source.absence) + " − " + num(regular) + " × " + i
              : num(source.absence) + " ÷ " + source.allocated.length,
            num(amount),
          ]),
        );
      }
    } else {
      data.law = "第 9、14、16 条 · 个人餐费另列";
      data.formula = "底薪 ＋ 考核 ＋ 夜餐 − 质量扣款 − 年休扣减 ＋ 同岗核增";
      data.expression =
        plus([r.base, r.assessment, r.night]) +
        " − " +
        num(r.qualityDeduction) +
        " − " +
        num(r.absence) +
        " ＋ " +
        num(r.shared);
      data.amount = r.gross;
      data.note =
        "当期个人餐费 " +
        yuan(r.meal) +
        (r.mealPrior
          ? "，跨期 " +
            yuan(r.mealPrior) +
            (choice("A").meals ? " 已单列" : " 待核实")
          : "") +
        "，均不改变应发。";
      data.refs = [
        wage("应发明细", 3),
        ...r.food.map((c) => ref("餐费 G" + c[0], "meals", r.id, 6, c[0])),
      ];
      data.table = table(
        [
          "编号",
          "底薪",
          "考核",
          "夜餐",
          "质量扣款",
          "年休扣减",
          "核增",
          "应发",
        ],
        p.rows.map((w) => [
          w.id,
          ...[
            w.base,
            w.assessment,
            w.night,
            w.qualityDeduction,
            w.absence,
            w.shared,
            w.gross,
          ].map(num),
        ]),
      );
    }
    return data;
  }

  function bDetail(p, r, index) {
    const original = ref("工资组成", "attendance", r.id, 3);
    const amounts = r.parts.map(num);
    if (index === 0)
      return {
        law: "第 1、2 条 · 仅当月项目",
        formula: "底薪、津贴、年资、当月绩效与福利等八项合计",
        expression: plus(r.parts),
        amount: r.components,
        note: "BU 半年绩效仅供查阅，未加进本月工资组成。",
        refs: [original],
        table: table(
          ["来源", "工资项", "计入金额"],
          [
            "BH 底薪",
            "BP 岗位津贴",
            "BQ 年资",
            "BT 当月绩效",
            "BV 福利",
            "BW 调整",
            "BX 素质",
            "BY 体检",
          ].map((label, i) => [
            label.split(" ")[0] + r.attendanceRow,
            label.split(" ")[1],
            amounts[i],
          ]),
        ),
      };
    if (index === 1)
      return {
        law: "规则末段 · 驻场固定月薪",
        formula: "固定工资标准 × 满月比例",
        expression: num(r.base) + " × 100%",
        amount: r.base,
        note: Office.projects.B?.onsiteSupplied ? "7 人已补齐考勤，均满月出勤，本月延付 0 元。" : choice("B").onsite
          ? "已按满月出勤、延付 0 元试算，请补充实际考勤和延付记录。"
          : "目前只有月薪标准。请确认是否按满月出勤、延付 0 元试算。",
        refs: [ref("驻场 F" + r.attendanceRow, "onsite", r.id, 3)],
        table: table(
          ["编号", "月薪标准", "本月延付"],
          p.rows
            .filter((x) => x.onsite)
            .map((x) => [x.id, num(x.base), Office.projects.B?.onsiteSupplied ? "0 元" : "暂按 0 元"]),
        ),
      };
    if (index === 2)
      return {
        law: "第 2 条 · 不在岗天数不重复扣减",
        formula: "底薪 ÷ 21.75 ×（病假 × 20% ＋ 事假 ＋ 旷工）",
        expression:
          num(r.base) +
          " ÷ 21.75 × (" +
          r.sick +
          " × 20% ＋ " +
          r.personal +
          " ＋ " +
          r.absent +
          ")",
        amount: r.absence,
        note:
          "本步骤展示试扣正值。费用表 O" +
          r.referenceRow +
          " 记为 " +
          num(r.referenceAbsence) +
          " 元。",
        refs: [
          ref("假别天数", "attendance", r.id, 13),
          ref("参考费用表 O", "salary", r.id, 11),
        ],
      };
    if (index === 3)
      return {
        law: "第 3 至 6 条 · 参考费用表",
        formula: "AW 保障补差与 AX 待补扣分开核对",
        expression: "参考保障 AV" + r.referenceRow,
        amount: r.guarantee,
        note: "低于保障额时先核对是否取消延付，再处理补差。当月入离职依据待核，本页未改写参考值。",
        refs: [ref("参考保障", "salary", r.id, 8)],
        table: table(
          ["AW 补差", "AX 待补扣", "AQ 既定扣款"],
          [
            [
              num(r.referenceTopup),
              num(r.referenceRecovery),
              num(r.referenceDeduction),
            ],
          ],
        ),
      };
    return {
      law: "第 7 条 · 延付按原表保留",
      formula: "CG 原延付对照 Y 参考延付",
      expression: "费用表 X" + r.referenceRow + " 参考应发",
      amount: r.reference,
      note:
        "CG " +
        num(r.deferred) +
        " 元，Y " +
        (r.referenceDeferred == null
          ? "空白，不能直接认定取消延付。"
          : num(r.referenceDeferred) + " 元。"),
      refs: [ref("延付差异", "review", r.id, 3)],
      table: table(
        ["编号", "CG 原延付", "Y 参考延付"],
        p.rows
          .filter((x) => x.deferred && x.referenceDeferred == null)
          .map((x) => [x.id, num(x.deferred), "空白"]),
      ),
    };
  }

  function cDetail(p, r, index) {
    const base = ref("试算表 C" + r.sourceRow, "salary", r.id, 2);
    const source = r.missing
      ? ref("独立补漏表", "missing", r.id, 2)
      : ref("考勤转录", "attendance", r.id, 3);
    if (!index)
      return {
        law: "工资基础表 · 仅供试算",
        formula: "按编号核对基础标准",
        expression: "试算表 C" + r.sourceRow,
        amount: r.base,
        note:
          r.sourceBase == null
            ? "缺少原始工资标准，请向单位核实。"
            : "原始标准 B" + r.baseRow + " 为 " + yuan(r.sourceBase) + "。",
        refs: [base],
      };
    if (r.adjusted == null)
      return {
        law: "独立补漏 · 暂缺依据",
        formula: "考勤与基础标准仍需补齐",
        expression: "暂缓核算",
        amount: null,
        note: "该员工缺少考勤原图。补录表三项暂按 0 天试算，图 6 的待认领记录另行保留。",
        refs: [source, base],
      };
    if (index === 1)
      return {
        law: "第 2 条 · 仅明确标为空白时按 0 天试算",
        formula: "基础 ÷ 21.75 ×（法定加班 × 3 − 事假）",
        expression:
          num(r.base) +
          " ÷ 21.75 × (" +
          r.holiday +
          " × 3 − " +
          r.personal +
          ")",
        amount: (cents(r.holidayPay) - cents(r.leaveCost)) / 100,
        note: r.photo + "，日常加班未套用法定加班倍率。",
        refs: [source, base],
      };
    if (index === 2)
      return {
        law: Office.projects.C?.batchRuleVersion ? "第 2 条 · 按病假天数核算" : "第 2 条 · 暂按病假天数试算",
        formula: "日工资 × 病假天数 × 20%",
        expression: num(r.base) + " ÷ 21.75 × " + r.sick + " × 20%",
        amount: r.sickCost,
        note: Office.projects.C?.batchRuleVersion ? "V"+Office.projects.C.batchRuleVersion+" 已按客户回函修订。" : "原文引用事假天数，此处采用病假天数，仍待业务确认。",
        refs: [ref("病假天数", "attendance", r.id, 4), base],
      };
    return {
      law: "第 3 条 · 费用分表仍须确认",
      formula: "基础 ＋ 法定加班 − 事假 − 病假",
      expression:
        num(r.base) +
        " ＋ " +
        num(r.holidayPay) +
        " − " +
        num(r.leaveCost) +
        " − " +
        num(r.sickCost),
      amount: r.adjusted,
      note: "仅供核对考勤调整，不形成实发金额。",
      refs: [base, source],
    };
  }

  const saved = new Map();
  function mount(
    el,
    code,
    { flow, showSource, showRules, showAudit, showDecision } = {},
  ) {
    const shell = document.createElement("section");
    shell.className = "salary-step";
    shell.setAttribute("aria-label", "小财工资试算");
    const dialog = document.createElement("dialog");
    dialog.className = "salary-check";
    dialog.setAttribute("aria-label", "逐步核算工资");
    el.replaceChildren(shell, dialog);
    const work = () => ProjectFlow.work(code, 2);
    const key = code + (flow ? "/flow" : "/desk");
    const info = saved.get(key) || { id: null, step: null };
    saved.set(key, info);
    let disposed = false,
      follow = true,
      localPlay = false,
      clock,
      lastLive = -1;
    // Reading an earlier step must not log a manager pause or alter a decision.
    let reviewing = false;
    function review(open) {
      if (reviewing === open) return;
      reviewing = open;
      ProjectFlow.readWork(code, 2, open, "payroll-review");
    }
    let selectedEmployee;
    let refs = [],
      index = 0;
    const expanded = () => dialog.open;
    function render() {
      clearTimeout(clock);
      if (disposed) return;
      const state = work(),
        project = calculate(code),
        list = steps(code);
      const linked = state.active || state.waiting,
        limited = linked && !state.ready;
      if (state.dispatched && !linked && !state.ready) {
        localPlay = false;
        shell.innerHTML =
          '<div class="pay-wait"><span>小财 · 工资试算</span><h2>'+(code==="A"?"待小审核实":"待小规交接")+'</h2><p>收到已核实的资料和本月计薪规则后开始核算。</p></div>';
        return;
      }
      if (linked && state.step !== lastLive) {
        follow = true;
        lastLive = state.step;
        localPlay = false;
      }
      const max = limited
        ? Math.min(state.step, list.length - 1)
        : list.length - 1;
      index = Math.max(
        0,
        Math.min(
          max,
          linked && follow
            ? state.step
            : (info.step ?? (state.ready ? max : 0)),
        ),
      );
      const stage = list[index];
      const candidates =
        code === "B"
          ? project.rows.filter((r) =>
              index === 1 ? r.onsite : index < 4 ? !r.onsite : true,
            )
          : project.rows;
      const preferred =
        code === "A"
          ? index === 6 && choice("A").meals
            ? "A-011"
            : "A-002"
          : code === "B"
            ? "B-011"
            : index === 3
              ? "C-012"
              : "C-001";
      const selected =
        candidates.find((row) => row.id === info.id) ||
        candidates.find((row) => row.id === preferred) ||
        candidates[0];
      selectedEmployee = selected;
      const detail = { A: aDetail, B: bDetail, C: cDetail }[code](
        project,
        selected,
        index,
      );
      if (project.projection) {
        const {period,version,batch,blocker}=project.projection;
        detail.law = period + " · V" + version + " · 第 " + batch + " 批　" + detail.law;
        if (blocker) detail.note = blocker + "。以下仅供预览，尚未计入工资。";
      }
      refs = detail.refs || [];
      const disabledNext = index >= max;
      const pause = reviewing
        ? "回到当前步骤"
        : state.active
          ? state.paused
            ? "继续"
            : "暂停"
          : localPlay
            ? "暂停"
            : index === max
              ? "重新查看"
              : "逐步查看";
      const status = state.waiting
        ? "待你确认"
        : reviewing
          ? "回看中"
          : state.paused
            ? "已暂停"
            : expanded() && state.active
              ? "阅读中"
              : state.active
                ? "计算中"
                : state.ready
                  ? "已完成"
                  : "独立预览";
      const title =
        index === list.length - 1 && code === "A"
          ? "个人预计应发"
          : stage.title;
      const button = (attr, label, disabled = false) =>
        `<button type="button" data-pay-${attr} ${disabled ? "disabled" : ""}>${attr==="expand"?icon(expanded()?"close":"expand"):""}${safe(label.replace(" ↗",""))}${label.endsWith("↗")?icon("arrow"):""}</button>`;
      shell.innerHTML = `<div class="pay-toolbar">
        <span>${status}</span>
        <div class="pay-track" role="group" aria-label="计算步骤">${list.map((item, i) => `<button data-pay-step="${i}" aria-label="${safe(item.title)}" title="${safe(item.title)}" aria-current="${i === index ? "step" : "false"}" ${i > max ? "disabled" : ""}>${i + 1}</button>`).join("")}</div>
        ${button("expand", expanded() ? "收起" : "放大")}
      </div>
      <div class="salary-sheet" tabindex="0">
        <div class="pay-title"><h2>${safe(title)}</h2>
          <select data-pay-employee aria-label="选择员工">${candidates.map((row) => `<option value="${row.id}" ${row.id === selected.id ? "selected" : ""}>${row.id}${row.role ? " · " + safe(row.role) : ""}</option>`).join("")}</select>
          <button type="button" data-pay-contract aria-haspopup="dialog">${icon("list")}劳动合同</button>
        </div>
        <p class="pay-clause">${safe(detail.law)}</p>
        <div class="pay-math"><span>${safe(detail.formula)}</span><div><span>${safe(detail.expression)}</span><strong>${detail.amount == null ? "暂缺" : "＝ " + yuan(detail.amount)}</strong></div></div>
        <p class="pay-explain">${safe(detail.note)}</p>
        <div class="pay-links">${refs.map((r, i) => `<button type="button" data-pay-source="${i}">${safe(r.label)}${icon("arrow")}</button>`).join("")}${button("rules", ProjectFlow.rulesReady?.(code) ? "小规 · 第 " + chapters[code][index] + " 节 ↗" : "查看规则依据 ↗")}</div>
        ${detail.table || ""}
      </div>
      <div class="pay-summary" role="status">${safe(stage.detail)}</div>
      <div class="pay-actions">${button("prev", "上一步", index === 0)}
        ${button("next", "下一步", disabledNext)}
        ${state.waiting ? button("decision", "回复阿岚") : button("toggle", pause)}
        ${state.ready && index === max && showAudit ? button("audit", "查看小审复核 ↗") : ""}
      </div>`;
      shell.querySelectorAll(".pay-schedule tbody tr").forEach((row) => {
        const id = row.cells[0].textContent;
        if (candidates.some((item) => item.id === id)) {
          row.classList.toggle("selected", id === selected.id);
          row.dataset.employee = id;
        }
      });
      if (localPlay && !linked) {
        if (index < max)
          clock = setTimeout(() => {
            info.step = index + 1;
            localPlay = info.step < max;
            render();
          }, 4800);
        else localPlay = false;
      }
    }
    function go(i) {
      const state = work();
      review(state.active && i !== state.step);
      localPlay = false;
      follow = false;
      info.step = Number(i);
      render();
    }
    const resize = readerZoom(shell, ".salary-sheet,.pay-schedule,.pay-track",
      () => index + ":" + shell.querySelector("[data-pay-employee]")?.value);
    function redraw(done) {
      render();
      shell.querySelector("[data-pay-expand]")?.focus({ preventScroll: true });
      done();
    }
    function expand() {
      if (disposed || dialog.open) return;
      const done = resize(true);
      dialog.append(shell);
      dialog.showModal();
      ProjectFlow.readWork(code, 2, true);
      redraw(done);
    }
    function collapse() {
      if (!dialog.open) return;
      const done = resize(false);
      dialog.close();
      el.prepend(shell);
      ProjectFlow.readWork(code, 2, false);
      if (!disposed) redraw(done);
    }
    function dispose() {
      disposed = true;
      clearTimeout(clock);
      review(false);
      collapse();
      shell.remove();
      dialog.remove();
    }
    dialog.oncancel = (e) => {
      e.preventDefault();
      collapse();
    };
    shell.onchange = (e) => {
      if (e.target.hasAttribute("data-pay-employee")) {
        info.id = e.target.value;
        render();
      }
    };
    shell.onclick = (e) => {
      const b = e.target.closest("button,[data-employee]");
      if (!b) return;
      const d = b.dataset;
      if (d.employee) {
        info.id = d.employee;
        render();
        return;
      }
      if ("payContract" in d) return openContract(code, selectedEmployee.id, selectedEmployee.role);
      if ("payExpand" in d) return expanded() ? collapse() : expand();
      if ("payStep" in d) return go(+d.payStep);
      if ("payPrev" in d) return go(index - 1);
      if ("payNext" in d) return go(index + 1);
      if ("payToggle" in d) {
        const state = work();
        if (state.waiting) return;
        if (reviewing) {
          review(false);
          follow = true;
          render();
          return;
        }
        if (state.active) {
          follow = true;
          if (expanded() && state.paused) collapse();
          ProjectFlow.pauseWork(code, 2, !state.paused);
        } else {
          if (index === steps(code).length - 1) info.step = 0;
          localPlay = !localPlay;
        }
        render();
        return;
      }
      const savedStep = index;
      const savedReference = refs[+d.paySource];
      collapse();
      info.step = savedStep;
      localPlay = false;
      clearTimeout(clock);
      if ("paySource" in d) {
        if (savedReference)
          showSource?.(savedReference.key, savedReference.focus);
      } else if ("payRules" in d) {
        if (ProjectFlow.rulesReady?.(code))
          showRules?.(chapters[code][savedStep]);
        else {
          const rowIndex = {
            A: [0, 1, 2, 1, 3, 4, 5],
            B: [0, 3, 1, 2, 2],
            C: [0, 1, 2, 3],
          }[code][savedStep];
          showSource?.("rules", { key: "rules", rowIndex, column: 2 });
        }
      } else if ("payAudit" in d) showAudit?.();
      else if ("payDecision" in d) showDecision?.();
    };
    render();
    return Object.assign(dispose, { expand, collapse, refresh: render, go });
  }
  return { steps, calculate, resumeAt, mount };
})();
