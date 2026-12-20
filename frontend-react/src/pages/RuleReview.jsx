import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import { demoResolution } from "./deskPrompts.js";
import "../styles/rule-review.css";

const kinds = { added:"新增", changed:"修改", unchanged:"未改", removed:"删除" };
const states = { confirmed:"已确认", disputed:"有疑问", pending:"待核对" };
const when = at => at && new Date(at).toLocaleString("zh-CN", { hour12:false });
const amount = value => Number.isFinite(value) ? "¥" + value.toFixed(2) : "—";
const monthly = {
  A:[
    "逐日考勤 · 编号、日期、班制、夜班数、年休折算 · 每月必交",
    "用餐明细 · 编号、归属、个人缴纳、餐补 · 每月必交",
    "质量扣款 · 编号、扣款金额、事由 · 每月必交，无扣款须说明",
    "月度指标 · 指标、数值、单位、所属期、范围 · 计发当月绩效时必交",
  ],
  B:[
    "单位薪资原表 · 工号、岗位、底薪、津贴、延付 · 每月必交",
    "驻场月薪标准 · 编号、城市、月工资、出勤、延付 · 有驻场员工时必交",
    "费用表 · 工号、所属期、延付金额 · 核对延付差异时必交",
  ],
  C:[
    "考勤纸质转录 · 图号、编号、逐日考勤、加班、病事假 · 每月必交",
    "独立补漏表 · 编号、加班、病事假、依据 · 缺少原始考勤时必交",
    "费用分表 · 工资所属月、项目、编号、金额 · 跨月核对费用时必交",
  ],
  default:[
    "员工及工资标准 · 工号、岗位、计薪标准 · 每月必交",
    "逐日考勤 · 工号、日期、班次、出勤、夜班数 · 按出勤或夜班计薪时必交",
  ],
};
const materialFields = ["资料名称","所需字段","必交条件"];

export function planFields(data, row) {
  return {
    scope:data?.scope ?? (row.setup ? row.setup.service + "全体员工" : ""),
    effectiveDate:data?.effectiveDate || "",
    materials:data?.materials?.length ? data.materials : [...(monthly[row.code] || monthly.default)],
    evidence:data?.evidence || [],
    formula:data?.formula || "",
    expectedAmount:data?.expectedAmount ?? "",
  };
}

export function PlanFields({ plan, change }) {
  const ui = useText();
  const update = patch => change({...plan, ...patch});
  const field = key => ({value:plan[key], onChange:e => update({[key]:e.target.value})});
  const replace = (index, value) => update({materials:plan.materials.map((line,i) => i === index ? value : line)});
  return <>
    <div className="rule-review-fields">
      <label>{ui("适用范围")}<input {...field("scope")} maxLength={240} placeholder={ui("例如，原享有夜餐补助的人员")}/></label>
      <label>{ui("生效日期")}<input type="date" {...field("effectiveDate")}/></label>
    </div>
    <div className="rule-review-materials">
      <div className="co-line"><h3>{ui("月度资料清单")}</h3>
        <button className="co-link" onClick={() => update({materials:[...plan.materials,""]})}>{ui("＋ 添加资料")}</button>
      </div>
      <div className="rule-review-head" aria-hidden="true">{materialFields.map(name => <span key={name}>{ui(name)}</span>)}</div>
      {plan.materials.map((line,i) => {
        const [name="",fields="",...terms] = line.split(/ *· */);
        const parts = [name,fields,terms.join(" · ")];
        return <div key={i} className="rule-review-material">
          {parts.map((value,j) => <input value={value} key={j} aria-label={ui(materialFields[j] + " " + (i+1))}
            placeholder={ui(materialFields[j])} maxLength={200}
            onChange={e => {
              parts[j] = e.target.value.replaceAll("·","、");
              replace(i,parts.join(" · "));
            }}/>)}
          <button className="co-btn" aria-label={ui("移除资料 " + (i+1))} disabled={plan.materials.length === 1}
            onClick={() => update({materials:plan.materials.filter((_,n) => n !== i)})}>{ui("移除")}</button>
        </div>;
      })}
    </div>
    <details className="rule-review-fold" open={!!plan.formula || plan.expectedAmount !== ""}>
      <summary>{ui("补充试算公式与预期金额")}</summary>
      <p>{ui("出勤折算、夜餐补助等可自动校验。其他公式请在这里补充。")}</p>
      <div className="rule-review-fields">
        <label>{ui("试算公式")}<input {...field("formula")} placeholder={ui("夜班数 × 18")} maxLength={300}/></label>
        <label>{ui("预期金额（元）")}<input type="number" step="0.01" {...field("expectedAmount")} placeholder="72"/></label>
      </div>
      <Fixtures/>
    </details>
  </>;
}

function Fixtures() {
  const ui = useText();
  return <p>{ui("夜班 4 班，月薪 3,000 元，实际出勤 20 天，应出勤 25 天。日薪 150 元，时薪 20 元，工时 160 小时。")}</p>;
}

export function Sources({ data }) {
  const ui = useText();
  return data.evidence?.length ? <details className="rule-review-fold">
    <summary>{ui("原始依据与答复 ·")} {data.evidence.length} {ui("条")}</summary>
    {data.evidence.map((line,i) => <p key={i}>{line}</p>)}
  </details> : null;
}

function Detail({ code, item, onCheck }) {
  const ui = useText();
  const disputed = item.status === "disputed";
  const [asking, ask] = useState(false);
  const [note, setNote] = useState("");
  const answer = disputed || asking;
  const suggestion = !note && !asking && demoResolution(code,item);
  const input = useRef(null);
  return <div className="rule-review-item" data-status={item.status}>
    <div className="co-line"><b>{ui(kinds[item.kind])} · {ui(states[item.status])}</b>
      {item.by && <time>{item.by} · {when(item.at)}</time>}</div>
    {["removed","changed"].includes(item.kind) &&
      <div className="rule-review-before"><small>{ui(item.kind === "removed" ? "拟删除的原文" : "原文")}</small>{item.before}</div>}
    {item.text && <div className="rule-review-text">{item.kind === "changed" && <small>{ui("本版")}</small>}{item.text}</div>}
    <p>{ui("来源 ·")} {ui(item.source)}</p>
    {item.issue && item.issue !== item.text && <p className={disputed ? "co-alert" : "co-meta"}>{ui("疑问 ·")} {ui(item.issue)}</p>}
    {item.resolution && <p>{ui("处理 ·")} {ui(item.resolution)}</p>}
    {item.history?.length > 1 && <details className="rule-review-fold"><summary>{ui("本条核对记录")}</summary>
      {item.history.map(record => <p key={record.at}>
        {record.by} · {when(record.at)} · {ui(states[record.status])} {ui(record.resolution || record.issue)}
      </p>)}
    </details>}
    {onCheck && <>
      {suggestion && <button className="co-link" type="button" title={ui(suggestion)}
        onClick={() => { setNote(suggestion); input.current?.focus(); }}>{ui("填入建议答复")}</button>}
      {answer && <textarea ref={input} key={asking} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
        aria-label={ui(asking ? "登记疑问" : "核实答复")}
        placeholder={ui(asking ? "指出哪一处需要核实" : "记录授权人的答复、依据与最终处理方式")}/>}
      <div className="co-actions">
        {asking ? <>
          <button className="co-btn" onClick={() => {ask(false); setNote("");}}>{ui("取消")}</button>
          <button className="co-btn primary" disabled={!note.trim()} onClick={() => onCheck(item.id,"disputed",note)}>{ui("登记疑问")}</button>
        </> : <>
          {!disputed && <button className="co-btn" onClick={() => ask(true)}>{ui("有疑问")}</button>}
          {item.status !== "confirmed" && <button className="co-btn primary" disabled={disputed && !note.trim()}
            onClick={() => onCheck(item.id,"confirmed",note)}>{ui(disputed ? "记录答复并确认" : item.kind === "removed" ? "确认删除此条" : "确认此条")}</button>}
        </>}
      </div>
    </>}
  </div>;
}

export function RuleItems({ code, data, onCheck }) {
  const ui = useText();
  const items = data.items;
  const [filter, setFilter] = useState("全部");
  const [target, setTarget] = useState(null);
  const selected = useRef(null);
  const confirmed = items.filter(v => v.status === "confirmed").length;
  const groups = {
    "全部":items, "差异":items.filter(v => v.kind !== "unchanged"),
    "待核对":items.filter(v => v.status === "pending"), "有疑问":items.filter(v => v.status === "disputed"),
  };
  const list = groups[filter];
  const active = list.find(v => v.id === target) || list.find(v => v.status !== "confirmed") || list[0];
  useLayoutEffect(() => {
    const el = selected.current;
    if (el) el.parentElement.scrollTop = el.offsetTop - el.parentElement.clientHeight / 3;
  },[active?.id,filter]);
  return <section className="rule-review-check">
    <div className="co-line">
      <h3>{ui("整版已确认")} {confirmed} / {items.length}</h3>
      <div className="rule-review-filters" aria-label={ui("核对范围")}>
        {Object.entries(groups).map(([name,rows]) => <button key={name} data-issue={name === "有疑问" && !!rows.length}
          onClick={() => {setFilter(name);setTarget(null);}} aria-pressed={filter === name}>
          {ui(name)} {rows.length}</button>)}
      </div>
    </div>
    <div className="rule-review-track" aria-hidden="true">{items.length <= 100 ? items.map(item => <i key={item.id} data-status={item.status}/>) :
      ["confirmed","pending","disputed"].map(status => <i key={status} data-status={status}
        style={{flex:items.filter(v => v.status === status).length}}/>)}</div>
    {active ? <div className="rule-review-columns">
      <div className="rule-review-list" role="group" aria-label={ui("本版条款")}>
        {list.map(item => <button key={item.id} data-status={item.status} aria-pressed={active === item}
          ref={active === item ? selected : null} onClick={() => setTarget(item.id)}>
          <span>{ui(kinds[item.kind])}</span><strong>{item.text || item.before}</strong>
          <span aria-label={ui(states[item.status])}>{ui(({confirmed:"✓",disputed:"!",pending:"○"})[item.status])}</span>
        </button>)}
      </div>
      <Detail key={active.id} code={code} item={active} onCheck={onCheck}/>
    </div> : <p>{ui("没有符合条件的条款。")}<button className="co-link" onClick={() => setFilter("全部")}>{ui("查看全部")}</button></p>}
  </section>;
}

export function Trial({ result }) {
  const ui = useText();
  if (!result) return null;
  return <section className="rule-review-trial" data-ok={result.ok}>
    <div className="co-line"><h3>{ui("计算校验")}{ui(result.ok ? "通过" : "未通过")}</h3><time>{result.by} · {when(result.at)}</time></div>
    {result.checks.map((check,i) => <div className="rule-review-case" data-ok={check.ok} key={i}>
      <span>{ui(check.label)}</span><span>{check.expression}</span>
      <span>{ui(check.expected != null && "预期 " + amount(check.expected) + "　")}
        {ui(check.actual != null && "试算 " + amount(check.actual) + "　")}{ui(check.ok ? "通过" : check.error)}</span>
    </div>)}
    <details className="rule-review-fold"><summary>{ui("查看试算条件")}</summary><Fixtures/></details>
  </section>;
}

export function RuleRecord({ data, review = false }) {
  const ui = useText();
  if (!data?.items?.length) return null;
  return <section className="rule-review-record">
    <div className="co-line">
      <span>{data.scope} · {data.effectiveDate} {ui("起")}</span>
      {data.approvedAt && <span className="co-meta">{data.approvedBy} {ui("已批准 ·")} {when(data.approvedAt)}</span>}
    </div>
    <details className="rule-review-fold">
      <summary>{ui("月度资料清单 ·")} {data.materials.length} {ui("份")}</summary>
      {data.materials.map((line,i) => <p key={i}>{line}</p>)}
    </details>
    <Sources data={data}/>
    {data.returns?.length > 0 && <details className="rule-review-fold"><summary>{ui("退回记录 ·")} {data.returns.length} {ui("次")}</summary>
      {data.returns.map(r => <p key={r.at}>{r.reviewer} · {when(r.at)} · {ui(r.reason)}</p>)}
    </details>}
    <details className="rule-review-fold" open={review && !data.approvedAt}><summary>{ui("条款核对与变更记录 ·")} {ui(data.items.length)} {ui("项")}</summary>
      <RuleItems data={data}/>
    </details>
    <Trial result={data.validation}/>
  </section>;
}
