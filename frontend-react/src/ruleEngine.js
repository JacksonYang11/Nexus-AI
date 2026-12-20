// Local test fixtures only. Never evaluate a file, formula or chat message as JS.
const inputs = {
  夜班数:4, 夜班次数:4, 月薪标准:3000, 实际出勤天数:20, 应出勤天数:25,
  日薪标准:150, 已确认的出勤天数:20, 时薪标准:20, 已确认的工时:160, 工时:160,
  病假天数:2, 日工资:150,
};
const money = value => Math.round(value * 100) / 100;
const clean = value => String(value ?? "").trim();
const lines = text => text.split(/\r?\n/).map(clean).filter(Boolean);
const list = values => Array.isArray(values) ? values.map(clean).filter(Boolean) : [];
const dateOK = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;

export function calculateRule(expression) {
  const text = clean(expression).normalize("NFKC").replace(/×/g,"*").replace(/÷/g,"/").replace(/−/g,"-");
  if (!text || text.length > 300) throw new Error("请提供不超过 300 字的试算公式");
  const tokens = text.match(/\d+(?:\.\d+)?|[\p{L}_]+|[^\s]/gu);
  let index = 0;
  function take(value) {
    if (tokens[index] !== value) return false;
    index++;
    return true;
  }
  function factor() {
    if (take("-")) return -factor();
    if (take("(")) {
      const value = sum();
      if (!take(")")) throw new Error("公式缺少右括号");
      return value;
    }
    const token = tokens[index++];
    const value = Object.hasOwn(inputs, token) ? inputs[token] : Number(token);
    if (!Number.isFinite(value)) throw new Error(token ? "未定义的试算字段或符号：" + token : "公式不完整");
    return take("%") ? value / 100 : value;
  }
  function product() {
    let n = factor();
    while (true) {
      if (take("*")) n *= factor();
      else if (take("/")) {
        const divisor = factor();
        if (divisor === 0) throw new Error("除数不能为零");
        n /= divisor;
      } else return n;
    }
  }
  function sum() {
    let n = product();
    while (true) {
      if (take("+")) n += product();
      else if (take("-")) n -= product();
      else return n;
    }
  }
  const result = sum();
  if (index !== tokens.length || !Number.isSafeInteger(Math.round(result * 100)))
    throw new Error("请检查试算公式的字段、运算符和金额范围");
  return money(result);
}

// Match exact lines first (including reordered or repeated entries), then pair
// amended clauses by their subject. Unmatched old clauses require confirmation.
function subject(text) {
  const parts = text.split(/[\s:：]+/);
  return /　/.test(text) && text.split("　").length > 2 ? text.split("　")[1] : parts[0];
}

export function ruleItems(summary, source, previous) {
  const old = lines(previous?.summary || "");
  const next = lines(summary);
  const used = new Set();
  const match = (text, key) => {
    const i = old.findIndex((line, i) => !used.has(i) && key(line) === key(text));
    if (i >= 0) used.add(i);
    return i;
  };
  const ids = next.map(text => match(text, value => value));
  const items = [];
  function add(kind, text, before, oldIndex) {
    const origin = oldIndex >= 0 ? "V" + previous.version + " · 第 " + (oldIndex + 1) + " 行" : "";
    const issue = /待核|待确认|有争议|尚未确定|待定稿/.test(text) ? text : "";
    items.push({
      id:"line-" + (items.length + 1), kind, text, before,
      source:kind === "unchanged" ? origin : [source, origin].filter(Boolean).join(" · "),
      status:issue ? "disputed" : "pending", issue, resolution:"", by:"", at:0, history:[],
    });
  }
  next.forEach((text, i) => {
    const index = ids[i] >= 0 ? ids[i] : match(text, subject);
    add(ids[i] >= 0 ? "unchanged" : index >= 0 ? "changed" : "added", text, old[index] || "", index);
  });
  old.forEach((line,i) => { if (!used.has(i)) add("removed", "", line, i); });
  return items;
}

export function ruleContent(summary, source, details) {
  return {
    summary:clean(summary), source:clean(source), scope:clean(details.scope),
    changeReason:clean(details.changeReason),
    effectiveDate:clean(details.effectiveDate), materials:list(details.materials),
    evidence:list(details.evidence), formula:clean(details.formula),
    expectedAmount:clean(details.expectedAmount) === "" ? null : Number(details.expectedAmount),
  };
}

export function requireConfirmed(draft, previous) {
  if (!draft?.scope || !dateOK(draft.effectiveDate)) throw new Error("请填写适用范围和有效的生效日期");
  if (!draft.materials?.length || draft.materials.some(line => line.split("·").filter(v => v.trim()).length < 3)) throw new Error("请列明每月所需资料、字段和必交条件");
  if (!draft.source) throw new Error("请补充本版规则来源");
  const all = ruleItems(draft.summary, draft.source, previous);
  if (!all.length || all.length !== draft.items?.length || all.some((base, i) => {
    const item = draft.items[i];
    return ["id","text","before","source","kind"].some(key => item?.[key] !== base[key]) ||
      item.status !== "confirmed" || !item.by || !item.at || !item.history?.length ||
      ((base.issue || item.issue) && !item.resolution?.trim());
  })) throw new Error("请逐项完成整版核对，解决全部疑问后再继续");
}

const nightClause = text => /夜餐|夜班补助|夜班补贴/.test(text);
export function nightRate(text) {
  // Recognise one complete rate statement. Never silently ignore extra terms,
  // contradictory rates or unknown variables elsewhere in the same clause.
  const normalized = text.normalize("NFKC").replace(/\s+/g, "");
  const rate = /(?:夜班(?:次)?数[×*]|每(?:个|次)?(?:夜)?班(?:补助|补贴|改发|发放|发)?|(?:夜餐|夜班)(?:补贴|补助)(?:单价)?(?:为|改为|:|=)?)(\d+(?:\.\d{1,2})?)元/;
  const match = normalized.match(rate);
  if (!match) return null;
  const rest = normalized.replace(rate, "");
  if (/[×÷*/+%=−]|\d+元|(?:加上|加发|另加|乘以|除以|减去)|(?:^|[^0-9])-/.test(rest)) return null;
  return Number(match[1]);
}

export function selectRuleVersion(versions, date, appliesTo) {
  if (!dateOK(date)) return null;
  return versions.filter(v => !v.stage && v.version &&
    (!v.effectiveDate || (dateOK(v.effectiveDate) && v.effectiveDate <= date)) && appliesTo(v))
    .sort((a,b) => (b.effectiveDate || "").localeCompare(a.effectiveDate || "") || b.version - a.version)[0] || null;
}
export function validateRulePlan(code, plan, previous) {
  const checks = [];
  const fail = (label, expression, error) => checks.push({label, expression, ok:false, error, actual:null, expected:null});
  function test(label, expression, expected) {
    try {
      const actual = calculateRule(expression);
      const ok = Number.isFinite(expected) && actual === expected;
      checks.push({label, expression, expected, actual, ok, error:ok ? "" : "试算金额与预期不一致"});
    } catch (err) { fail(label, expression, err.message); }
  }
  const clauses = lines(plan.summary);
  const nights = clauses.filter(line => nightClause(line) && !/^(适用范围|适用人员|人员范围)[\s：:]/.test(line));
  const date = plan.effectiveDate;
  if (nights.length) {
    const rate = nightRate(nights[0]);
    const old = lines(previous?.summary || "").find(line => nightClause(line) && nightRate(line));
    const oldRate = old && nightRate(old);
    const name = code === "A" ? "A-002" : "试算人员";
    if (!dateOK(date) || !plan.scope) fail("适用条件", date, "需要适用人员和有效日期");
    else if (nights.length !== 1 || !rate)
      fail("夜餐补助", nights.join("；"), "仅支持单一夜班单价，请核对冲突金额或多余运算，例如夜班数 × 18 元");
    else if (!plan.materials?.some(v => /考勤|夜班|班次/.test(v)))
      fail("夜餐补助", nights[0], "请补充逐日考勤或夜班班次资料");
    else {
      const prior = new Date(Date.parse(date) - 86400000).toISOString().slice(0,10);
      // Stage a hypothetical publication without mutating either the draft
      // or the payroll batch. Test the same worker on both sides of the date.
      const candidate = {version:(previous?.version || 0) + 1, effectiveDate:date, scope:plan.scope};
      const versions = previous ? [previous, candidate] : [candidate];
      function probe(day, expectedRate) {
        const active = selectRuleVersion(versions, day, () => true);
        const applied = active === candidate ? rate : active === previous ? oldRate : null;
        if (!applied) fail(name + " · " + day, "", "当日没有适用的夜班单价");
        else test(name + " · " + day, "4 × " + applied, money(inputs.夜班数 * expectedRate));
      }
      if (old) probe(prior, oldRate);
      probe(date, rate);
      const outside = selectRuleVersion(versions, date, () => false);
      checks.push({label:"适用范围外", expression:"不套用本版单价，另核适用制度",
        actual:null, expected:null, ok:outside === null, error:outside ? "范围外人员误用了本版规则" : ""});
    }
  }
  for (const clause of clauses) {
    if (nights.includes(clause)) continue;
    const fold = clause.match(/出勤折算[\s：:]+(.+?)[。.]?$/);
    const expr = fold?.[1];
    if (expr) {
      const expected = expr.startsWith("月薪标准") ? 2400 : expr.startsWith("日薪标准") ? 3000 : expr.startsWith("时薪标准") ? 3200 : null;
      test("出勤折算", expr, expected);
    } else if (/病假天数\s*[×*]/.test(clause)) {
      const illness = clause.match(/^(?:(?:模拟配置|试算依据)\s+病假扣款\s+原文写成事假天数。本轮暂按|(?:第 2 条　)?病假扣款[\s=＝:：]+)?(病假天数\s*[×*]\s*日工资\s*[×*]\s*([\d.]+)%)(?:\s*扣减，待确认)?[。.]?$/);
      if (illness && Number(illness[2]) <= 100)
        test("病假扣款 · 2 天，日工资 150 元", illness[1], money(2 * 150 * Number(illness[2]) / 100));
      else fail("病假扣款", clause, "请核对病假天数、日工资及唯一的扣减比例");
    } else if (code === "B" && /病假扣|旷工扣/.test(clause)) {
      const absence = clause.match(/^(?:(?:模拟配置|试算依据)\s+缺勤\s+)?按\s*([\d.]+)\s*折算，病假扣\s*([\d.]+)%[，,]事假、旷工扣\s*([\d.]+)%。(?:不按 BD 再次扣减。)?$/);
      if (absence && Number(absence[1]) > 0 && Number(absence[2]) <= 100 && Number(absence[3]) <= 100) {
        const [,days,sick,leave] = absence.map(Number);
        const daily = inputs.月薪标准 / days;
        test("病假扣减 · 2 天", "月薪标准 ÷ " + days + " × 2 × " + sick + "%", money(daily * 2 * sick / 100));
        test("事假或旷工扣减 · 1 天", "月薪标准 ÷ " + days + " × " + leave + "%", money(daily * leave / 100));
      } else fail("缺勤折算", clause, "请核对折算天数及病假、事假和旷工扣减比例");
    } else if (/[×÷*=＝+＋]|(?:公式|算法)[：:]|(?:乘以|除以)\s*(?:0(?![.\d])|[^\d\s])|\d\s*\/\s*\d/.test(clause)) {
      const formula = clause.split(/[=＝：:]/).at(-1).replace(/[。；]$/, "").trim();
      if (!plan.formula || formula !== plan.formula)
        fail("未识别公式", clause, "请提供对应的可执行试算公式和预期金额");
    }
  }
  if (plan.formula || plan.expectedAmount != null) test("自定义试算", plan.formula, plan.expectedAmount);
  if (!checks.length) fail("缺少试算依据", "", "请填写可执行的试算公式与预期金额");
  return {ok:checks.every(check => check.ok), checks};
}
