import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Docs, Office, ProjectFlow, RawRecognition, Intake, IntakeData, money } from "../runtime.js";
import { accounts, useAccount } from "../accounts.js";
import { saveRuleDraft, decideRules, confirmInput, archive, setDelivery } from "../board.js";
import Icon from "../Icon.jsx";
import "../styles/company.css";

const tabs = ["当期算薪", "规则与标准", "员工档案", "输出模板", "交接记录"];
// A trip to the people view is a detour, not a new company visit. Keep only
// the immediate return context in memory, never in URLs or persistent storage.
const CompanyView = createContext(null);
let returnView = null;

function useViewState(field, fallback) {
  const view = useContext(CompanyView);
  const [value, setValue] = useState(() => view[field] ?? fallback);
  useLayoutEffect(() => { view[field] = value; }, [view, field, value]);
  return [value, setValue];
}

const ruleTemplate = [
  "基本工资　按员工档案中的月薪标准取值。",
  "出勤折算　月薪标准 × 实际出勤天数 ÷ 应出勤天数。",
  "补贴　按当月已确认的补贴明细合计。",
  "异常处理　缺少工资标准或应出勤天数为零时交由经办人核对。",
].join("\n");

function stamp(time) {
  if (!time || !Number.isFinite(new Date(time).getTime())) return "时间未记录";
  return new Date(time).toLocaleString("zh-CN", { hour12: false });
}
const versionName = version => /^\d+$/.test(version) ? "V" + version : version;
const lines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
function clauses(code, item) {
  if (item?.summary) return item.summary;
  if (!Docs.list(code).length) return "";
  return Docs.data(code, "rules").rows.map(row => row.join("　")).join("\n");
}

async function readRules(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error("规则文件需小于 5 MB。");
  const text = await IntakeData.readRuleText(file);
  if (!text.trim() || text.includes("\0")) throw new Error("未读到有效条款，请检查文件。");
  if (text.length > 30000) throw new Error("文件超过 3 万字，请只保留薪资规则和标准。");
  return lines(text).join("\n");
}

function setupTemplate(setup) {
  const basis = {月薪:"实际出勤天数 ÷ 应出勤天数", 日薪:"已确认的出勤天数", 时薪:"已确认的工时"}[setup.period];
  return [
    "服务范围　" + setup.service + "，登记 " + setup.count + " 人，按" + setup.period + "计薪。",
    "工资标准　" + setup.base,
    "考勤口径　" + setup.attendance,
    basis && "出勤折算　" + setup.period + "标准 × " + basis + "。",
    setup.extras && "补贴与扣减　" + setup.extras,
    setup.payDay && "发薪安排　" + setup.payDay,
    "异常处理　缺少工资标准或考勤依据时暂停，交由经办人核对。",
  ].filter(Boolean).join("\n");
}

export function SetupRules({ row, next }) {
  const view = useMemo(() => ({}), [row.code, row.setup?.revision]);
  if (!row.setup && !row.versions.length) return <section className="co-panel">
    <h2>等待小文整理公司资料</h2>
    <div className="co-actions"><button className="co-btn primary" onClick={() => Office.setup(row.code, 0)}>前往小文工位</button></div>
  </section>;
  return <CompanyView.Provider value={view}>
    <RuleBook key={row.code + ":" + row.setup?.revision} row={row} next={next} desk/>
  </CompanyView.Provider>;
}

function RuleBook(props) {
  const {row} = props;
  const account = useAccount();
  const view = useContext(CompanyView);
  const scope = [row.code, row.setup?.revision, row.versions.length, row.ruleDraft?.at, account.id].join(":");
  const form = useMemo(() => view.ruleForm?.scope === scope ? view.ruleForm : {scope}, [view, scope]);
  useLayoutEffect(() => { view.ruleForm = form; }, [view, form]);
  return <CompanyView.Provider value={form}>
    <RuleEditor key={scope} {...props} manager={account.id === "manager"}/>
  </CompanyView.Provider>;
}

function RuleEditor({ row, next, desk, manager }) {
  const versions = row.versions;
  const [selected, select] = useViewState("version", null);
  const latest = versions.at(-1);
  const current = versions.find(v => v.version === selected) || latest;
  const generated = row.setup && !row.configured;
  const local = row.ruleDraft;
  const direct = desk && !manager && Office.getSnapshot().editRules && !!latest;
  const origin = {revision:row.setup?.revision, version:versions.length, draftAt:local?.at};
  const [stage, setStep] = useViewState("ruleStage", local?.stage === "review" ? "review" :
    manager ? (latest ? "published" : "waiting") : local || generated || direct ? "edit" : latest ? "published" : "import");
  const [reading, setReading] = useState(false);
  const step = reading ? "reading" : stage;
  const [error, setError] = useState("");
  const [reason, setReason] = useState(null);
  const [draft, edit] = useViewState("ruleDraft", local?.summary ?? (generated ? setupTemplate(row.setup) : direct ? clauses(row.code, latest) : ""));
  const [source, setSource] = useViewState("ruleSource", local?.source || (generated ? "小文交接资料" : direct ? "修订自 " + versionName(latest.version) : ""));
  const picker = useRef(null);
  const [dragging, setDragging] = useState(false);
  const text = clauses(row.code, current);
  const reviewing = step === "review";
  const isCurrent = current === latest;
  const published = latest ? clauses(row.code, latest) : "";
  const unchanged = !generated && !!latest && lines(draft).join("\n") === lines(published).join("\n");
  function prepare(content, origin) {
    edit(content);
    setSource(origin);
    setStep("edit");
    setError("");
  }
  async function read(file) {
    if (!file) return;
    setReading(true);
    setError("");
    try {
      const [content] = await Promise.all([readRules(file), new Promise(resolve => setTimeout(resolve, 800))]);
      prepare(content, file.name);
    } catch (err) {
      setError(err.message);
      setStep("import");
    } finally { setReading(false); }
  }
  function saveDraft(stage) {
    try { saveRuleDraft(row.code, draft, source, stage, origin); }
    catch (err) { setError(err.message); }
  }
  function decide(returnReason) {
    try { decideRules(row.code, origin, returnReason); }
    catch (err) { setError(err.message); }
  }
  return <section className="co-panel">
    <div className="co-line">
      <h2>{({ published: "薪资规则", import: "导入规则", reading: "小规正在提取条款", edit: "核对条款", waiting:"暂无待审核规则", review: manager ? "审核新版本" : "规则待审核" })[step]}</h2>
      {step === "published" ? <div className="co-actions">
        {local?.stage === "review" ? <button className="co-btn" onClick={() => setStep("review")}>查看待审核规则</button> :
          !manager && <>
            <button className="co-btn" onClick={() => setStep("import")}>导入新规则</button>
            <button className="co-btn primary" onClick={() => prepare(text, (isCurrent ? "修订自 " : "恢复自 ") + versionName(current.version))}>
              {isCurrent ? "变更规则" : "恢复此版本"}</button>
          </>}
      </div> : step !== "reading" && (latest || step === "edit") &&
        <button className="co-btn" onClick={() => {setError("");setReason(null);setStep(latest ? "published" : "import");}}>
          {latest ? "查看已发布版本" : "重新导入"}</button>}
    </div>
    {manager && local?.stage === "returned" && <p className="co-note" role="status">已退回修改 · {local.reason}</p>}
    {step === "waiting" && <p className="co-note">等待业务员提交薪资规则。</p>}
    {step === "published" && <>
      {latest?.submittedAt && <div className="co-success" role="status">
        {latest.operator} 已审核发布 {versionName(latest.version)} · {stamp(latest.at)}
        <button className="co-link" onClick={next}>{desk ? "查看公司档案" : "进入当期算薪"} <Icon name="arrow"/></button></div>}
      <div className="co-versions">
        <nav aria-label="规则版本">
          {[...versions].reverse().map(v => <button key={v.version} aria-pressed={v === current}
            onClick={() => select(v.version)}>
            <b>{versionName(v.version)}{v === latest && " · 当前"}</b>
            <span>{v.operator || "系统导入"}</span>
            <time>{v.at ? stamp(v.at) : "初始导入"}</time>
          </button>)}
        </nav>
        <div>
          <div className="co-meta">{current?.source || "内置规则"} · {lines(text).length} 条</div>
          <Clauses text={text}/>
          {row.project && <button className="co-link" onClick={() => Office.desk(row.code, 1, "rules")}>查看内置算薪依据 <Icon name="arrow"/></button>}
        </div>
      </div>
    </>}
    {step === "import" && <>
      <input hidden ref={picker} type="file" accept=".docx,.md,.txt,.csv,.tsv,.xlsx" onChange={e => read(e.target.files[0])}/>
      <button className="co-drop" data-active={dragging} onClick={() => picker.current.click()}
        onDragOver={e => {e.preventDefault();setDragging(true);}} onDragLeave={() => setDragging(false)}
        onDrop={e => {e.preventDefault();setDragging(false);read(e.dataTransfer.files[0]);}}>
        <Icon name="folder"/><b>拖入文件或选择本地规则</b><span>DOCX · TXT · MD · CSV · TSV · XLSX　/　5 MB 以内</span>
      </button>
      <div className="co-actions">
        {row.setup ?
          <button className="co-btn primary" onClick={() => prepare(setupTemplate(row.setup), "小文交接资料")}>按小文资料生成</button> :
          <button className="co-btn primary" onClick={() => prepare(ruleTemplate, "通用演示模板")}>使用演示模板</button>}
        <button className="co-btn" onClick={() => prepare("", "手动录入")}>手动录入</button>
      </div>
    </>}
    {step === "reading" && <div className="co-scanning" role="status">识别薪资标准与计算条件…</div>}
    {reviewing && <>
      <div className="co-meta">{local.submittedBy || "业务员"} 提交 · {stamp(local.submittedAt || local.at)} · {source}</div>
      {latest && <ClauseDiff current={published} draft={draft} version={latest.version}/>}
      <Clauses text={draft}/>
      {manager ? reason === null ? <div className="co-actions">
        <button className="co-btn" onClick={() => setReason("")}>退回修改</button>
        <button className="co-btn primary" onClick={() => decide()}>审核通过并发布</button>
      </div> : <>
        <textarea aria-label="退回原因" maxLength={500} placeholder="请说明需要修改的条款" value={reason} onChange={e => setReason(e.target.value)}/>
        <div className="co-actions">
          <button className="co-btn" onClick={() => setReason(null)}>取消</button>
          <button className="co-btn primary" disabled={!reason.trim()} onClick={() => decide(reason)}>确认退回</button>
        </div>
      </> : <p className="co-success" role="status">已提交，等待审核经理确认。</p>}
    </>}
    {step === "edit" && <>
      {local?.stage === "returned" && <div className="co-alert" role="status">{local.reviewer} 已退回 · {stamp(local.at)}<p>{local.reason}</p></div>}
      <div className="co-meta">{source} · {lines(draft).length} 条　每行一条，可直接修改</div>
      <textarea aria-label="薪资条款" value={draft} maxLength={30000}
        placeholder="输入本公司的工资标准和计算规则" onChange={e => edit(e.target.value)}/>
      {latest && !unchanged && <ClauseDiff current={published} draft={draft} version={latest.version}/>}
      <div className="co-actions">
        <button className="co-btn" disabled={!draft.trim()} onClick={() => saveDraft("edit")}>保存本地草稿</button>
        <button className="co-btn primary" disabled={!draft.trim() || unchanged}
          onClick={() => saveDraft("review")}>提交审核</button>
        {local?.stage === "edit" && local.summary === draft &&
          <span className="co-meta" role="status">已保存到本机 · {stamp(local.at)}</span>}
        {unchanged && <span className="co-meta">条款与当前版本相同</span>}
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
    <p className="co-note">规则版本保存在本地浏览器，仅模拟审核与发布。演示算薪仍使用原有口径。</p>
  </section>;
}

function Clauses({ text }) {
  return <ol className="co-clauses">{lines(text).map((line,i) => <li key={i}>{line}</li>)}</ol>;
}

// Anchor on matching clauses, so inserting or removing one line doesn't mark
// every subsequent clause as changed. Consume duplicate occurrences in order.
function clauseChanges(before, after) {
  const positions = new Map();
  for (let i = before.length - 1; i >= 0; i--) {
    if (!positions.has(before[i])) positions.set(before[i], []);
    positions.get(before[i]).push(i);
  }
  const changes = [];
  let oldIndex = 0, newIndex = 0;
  function flush(oldEnd, newEnd) {
    while (oldIndex < oldEnd || newIndex < newEnd) {
      changes.push({
        from: oldIndex < oldEnd ? { n: oldIndex + 1, text: before[oldIndex++] } : null,
        to: newIndex < newEnd ? { n: newIndex + 1, text: after[newIndex++] } : null,
      });
    }
  }
  after.forEach((line, index) => {
    const matches = positions.get(line);
    while (matches?.length && matches.at(-1) < oldIndex) matches.pop();
    if (!matches?.length) return;
    flush(matches.pop(), index);
    oldIndex++;
    newIndex++;
  });
  flush(before.length, after.length);
  return changes;
}

function ClauseDiff({ current, draft, version }) {
  const changes = clauseChanges(lines(current), lines(draft));
  return <section className="co-diff">
    <h3>对比当前版本 {versionName(version)} · {changes.length} 处变更</h3>
    {changes.map(({ from,to },index) => <div className="co-compare" key={index}>
      <div><b>改前{from && " · 第 " + from.n + " 行"}</b>{from ? from.text : "无此条款"}</div>
      <div><b>{!from ? "新增" : !to ? "删除" : "改后"}{to && " · 第 " + to.n + " 行"}</b>{to ? to.text : "已移除"}</div>
    </div>)}
    <details><summary>查看发布后的完整条款</summary><Clauses text={draft}/></details>
  </section>;
}

// The existing upload wizard and table own their DOM. Keep their hosts stable
// across progress notifications, including a pause for a single-cell decision.
function Evidence({ code, target, canUpload, onLocate, section = "month" }) {
  const view = useContext(CompanyView);
  const pane = useRef(null);
  const table = useRef(null);
  const intake = useRef(null);
  const { key, focus } = target;
  useLayoutEffect(() => {
    const host = table.current;
    if (canUpload) {
      intake.current = Intake.mount(code, {
        pane: pane.current, flow: false, manual() {},
        current: () => host.querySelector(".pay-doc")?.dataset.key || "attendance",
        open: (sheet, id) => Docs.mount(host,code,0,sheet,id ? { key:sheet, focus:id } : null),
      });
    }
    const children = [...pane.current.querySelectorAll("#uploadIntake,#toggleIntake,#intakeFiles,[data-raw-a],.intake,#intakeDialog")];
    return () => {
      intake.current?.close();
      RawRecognition.close();
      children.forEach(el => el.remove());
    };
  }, [code, canUpload]);
  useLayoutEffect(() => {
    intake.current?.leave();
    const host = table.current;
    // Each issue gets its own sheet. A newly raised question must still
    // open at the relevant cell even if a different document was open.
    const slot = [section,key,focus].join(":");
    const savedSheet = view[slot];
    const locate = focus && !savedSheet;
    Docs.mount(host, code, 0, savedSheet || key, locate ? { key, focus } : null);
    const frame = locate && requestAnimationFrame(() => {
      table.current?.querySelector(".pd-selected")?.scrollIntoView({ block:"nearest", inline:"nearest" });
    });
    if (onLocate) onLocate.current = () => {
      intake.current?.leave();
      Docs.focus(table.current,code,{ key,focus });
      table.current.scrollIntoView({ block:"nearest",behavior:"smooth" });
    };
    return () => {
      if (frame) cancelAnimationFrame(frame);
      view[slot] = host.querySelector(".pay-doc")?.dataset.key;
    };
  }, [code,key,focus,onLocate,section,view]);
  return <section id="evidence" ref={pane} aria-label="核对原始凭证">
    <div className="evidence-tools"><h3>{canUpload ? "月度资料" : "原始凭证"}</h3>
      <button id="resumeFollow" hidden/>
    </div>
    <div id="sourceTable" ref={table}/>
    <section id="evidenceDetail" hidden/>
  </section>;
}

function Month({ row, board, onStart, rules }) {
  const { code, project, gate } = row;
  const manager = useAccount().id === "manager";
  const canDecide = manager === (gate === "review");
  const locator = useRef(null);
  const [approvalError, setApprovalError] = useState("");
  if (!project) return <section className="co-panel">
    <h2>{board.month} · 暂无月度资料</h2>
    <p className="co-note">本地演示仅支持 A、B、C 公司的 2026 年 8 月算薪。当前客户与月份没有可计算的批次。</p>
    {Docs.list(code).length ? <button className="co-btn" onClick={() => board.setMonth("2026-08")}>查看 2026 年 8 月</button> :
      <button className="co-btn" onClick={rules}>{row.versions?.length ? "查看规则版本" : "导入规则"}</button>}
  </section>;
  const question = project.waiting && !gate ? ProjectFlow.question(code) : null;
  const target = question ? ProjectFlow.evidence(code) : { key:project.done ? "salary" : "attendance" };
  const flow = () => Office.flow(code);
  function proceed() {
    if (!canDecide) return;
    // Only a decision opened from the dashboard returns there automatically.
    // Stay on the evidence if a gate rejects the operation.
    let accepted = false;
    if (gate === "review") accepted = archive(code);
    else if (gate === "input") accepted = confirmInput(code);
    else if (question && project.waiting && ProjectFlow.evidence(code).focus === target.focus) {
      ProjectFlow.answer(code,question.confirm);
      accepted = !!project.decisions[target.focus];
    }
    if (!accepted) {
      setApprovalError("当前步骤未通过核对，请查看流转记录。");
      return;
    }
    if (window.history.state?.opener?.selector?.startsWith(".wb-decision[")) Office.board();
    else if (gate !== "review") flow();
  }
  return <>
    <div className="co-line co-task" data-alert={!!question}>
      <div><h2>{question?.heading || row.issue || (row.canStart ? "核对本月资料" : row.status)}</h2>
        <p>{question?.message || (gate === "input" ? "小文已整理月度资料。小审已核实识别结果，请确认下方表格后继续试算。" :
          gate === "review" ? "小审已复核。请核对工资明细和交接记录，再确认归档。" :
          row.canStart ? "可上传本地资料预览。启动后，小文将整理内置的脱敏演示资料。" :
          project.archived ? "本月结果已归档，可查阅核算明细和交接记录。" : "进入协作流转，查看当前任务和原始依据。")}</p>
      </div>
      <div className="co-actions">
        {question && <button className="co-btn" onClick={() => locator.current?.()}>{target.label || "定位问题"}</button>}
        {question && code === "A" && <button className="co-btn" onClick={() => RawRecognition.open({results:true, issueCell:"G13"})}>原件 G13</button>}
        {row.canStart ? <button className="co-btn primary" onClick={() => onStart([code])}>导入演示资料并识别 <Icon name="arrow"/></button> : <>
          <button className="co-btn" onClick={flow}>{project.done ? "查看报告" : "查看流转"} <Icon name="arrow"/></button>
          {(gate || question) && !canDecide && <span className="co-note">等待{manager ? "业务员" : "审核经理"}确认</span>}
          {(gate || question) && canDecide && <button className="co-btn primary" onClick={proceed}>
            {gate === "input" ? "确认资料并计算" : gate === "review" ? "确认结果并归档" : question.confirm}</button>}
        </>}
      </div>
    </div>
    {approvalError && <p role="alert">{approvalError}</p>}
    <Evidence code={code} target={target} canUpload={!project.started || gate === "input"} onLocate={locator}
      key={(!project.started || gate === "input") ? "upload" : "proof"}/>
  </>;
}

const logFilters = ["全部", "交接", "问题复盘", "规则发布"];

function issueGroups(log) {
  const groups = new Map();
  for (const event of log) {
    if (!event.issueId) continue;
    if (!groups.has(event.issueId)) groups.set(event.issueId, { first:event });
    const group = groups.get(event.issueId);
    if (event.type === "请示") group.request = event;
    if (event.type === "决策" || event.type === "暂停") group.answer = event;
    if (event.type === "交接") group.transfer = event;
  }
  return [...groups.values()].reverse();
}

function IssueReview({ group, open }) {
  const { first, request, answer, transfer } = group;
  const resolved = answer?.type === "决策";
  const route = [first.from, first.to, request?.to].filter(Boolean).map(ProjectFlow.actorName);
  const proof = Docs.evidence(first.issueId) || first;
  return <article className="co-event">
    <div>
      <time>{stamp(first.at)}</time>
      <b>{route.join(" → ")}</b>
      {answer && <time>{stamp(answer.at)} · {resolved ? "已确认" : "已暂缓"}</time>}
    </div>
    <div>
      <strong className={resolved ? "" : "co-alert"}>{first.issue || first.work}</strong>
      {request && <p>{request.work}</p>}
      <p className="co-result">{answer ?
        ProjectFlow.actorName(answer.from) + " · " + answer.decision + (transfer ? "，交由" + transfer.to + "继续处理" : "") :
        "等待" + ProjectFlow.actorName(request?.to || first.to) + "确认"}</p>
      {resolved && answer.result && <p>{answer.result}</p>}
      {(answer?.outstanding || request?.outstanding) && <p>{answer?.outstanding || request.outstanding}</p>}
      <div className="co-actions">
        <button className="co-link" onClick={() => open(proof)}>{proof.label || first.source || "原始凭证"} <Icon name="arrow"/></button>
        {first.issueId === "meals" && <button className="co-link"
          onClick={() => RawRecognition.open({ results:true, issueCell:"G13" })}>查看原件 G13 <Icon name="arrow"/></button>}
      </div>
    </div>
  </article>;
}

function Journal({ row, filter, setFilter }) {
  const [proof, setProof] = useViewState("journalProof", null);
  const open = item => setProof(item ? { key:item.key, focus:item.focus } : null);
  const [limit, show] = useViewState("journalLimit", 6);
  const log = row.project ? [...ProjectFlow.history(row.code)] : (row.setup?.events || []).map(item => ({
    ...item, type:"交接", work:item.action,
  }));
  const versions = (row.versions || []).filter(v => v.at).map(v => ({
    at:v.at, from:v.revision ? "小规" : v.operator, to:v.revision ? "阿岚" : "",
    work:"发布规则 " + versionName(v.version), result:(v.revision ? v.operator + " 审核通过 · " : "") + v.source, version:v,
  }));
  for (const item of [...row.versions, row.ruleDraft]) {
    for (const rejection of item?.returns || []) {
      log.push({type:"交接", at:rejection.submittedAt, from:rejection.submittedBy, to:rejection.reviewer, work:"提交规则审核"});
      log.push({type:"交接", at:rejection.at, from:rejection.reviewer, to:rejection.submittedBy, work:"退回修改", result:rejection.reason});
    }
  }
  for (const version of row.versions || []) {
    if (version.submittedAt) log.push({type:"交接", at:version.submittedAt, from:version.submittedBy || "小规", to:version.operator, work:"提交规则审核"});
  }
  if (row.ruleDraft?.stage === "review")
    log.push({type:"交接", at:row.ruleDraft.at, from:row.ruleDraft.submittedBy || "小规", to:accounts.find(a => a.id === "manager").name, work:"提交规则审核"});
  const entries = {
    "全部": [...log,...versions].reverse().sort((a,b) => (b.at || 0) - (a.at || 0)),
    "交接": [...log.filter(item => item.type === "交接"), ...versions.filter(item => item.to)].reverse().sort((a,b) => b.at - a.at),
    "问题复盘": issueGroups(log),
    "规则发布": versions.reverse(),
  }[filter];
  useLayoutEffect(() => () => RawRecognition.close(), []);
  if (proof) return <>
    <button className="co-link" onClick={() => open(null)}><Icon name="back"/>返回{filter === "全部" ? "交接记录" : filter}</button>
    <Evidence code={row.code} section="journal" target={proof}/>
  </>;
  return <section className="co-panel">
    <div className="co-line">
      <h2>交接记录 · {entries.length}</h2>
      <nav className="co-filters" aria-label="筛选交接记录">{logFilters.map(name =>
        <button key={name} aria-pressed={name === filter} onClick={() => { setFilter(name); show(6); }}>{name}</button>)}</nav>
    </div>
    {!entries.length && <p className="co-note">暂无{filter === "全部" ? "" : filter}记录。</p>}
    {entries.slice(0,limit).map((item,i) => filter === "问题复盘" ?
      <IssueReview key={item.first.issueId} group={item} open={open}/> :
      <article key={filter + i} className="co-event">
        <div><time>{stamp(item.at)}</time><b>{[item.from,item.to].filter(Boolean).map(ProjectFlow.actorName).join(" → ")}</b></div>
        <div><strong>{item.work}</strong>
          {item.issue && item.issue !== item.work && <p className="co-alert">{item.issue}</p>}
          {item.decision && item.decision !== item.work && <p>{item.decision}</p>}
          {item.result && item.result !== item.work && <p>{item.result}</p>}
          {item.outstanding && <p>{item.outstanding}</p>}
          {item.key && <button className="co-link" onClick={() => open(item)}>{item.source || "原始凭证"} <Icon name="arrow"/></button>}
          {item.version && <details><summary>查看条款</summary><Clauses text={item.version.summary}/></details>}
        </div>
      </article>)}
    {entries.length > limit && <button className="co-link" onClick={() => show(limit+6)}>加载更多 · 还剩 {entries.length-limit} 条</button>}
  </section>;
}

function Outputs({ row }) {
  const [chosen, choose] = useViewState("template", null);
  const docs = row.project ? Docs.list(row.code).filter(d => d.role >= 2) : [];
  if (chosen) return <>
    <button className="co-link" onClick={() => choose(null)}><Icon name="back"/>输出模板</button>
    <Evidence code={row.code} section="template" target={{ key:chosen }}/>
  </>;
  return <section className="co-panel">
    <h2>输出模板</h2>
    {!docs.length && <p className="co-note">暂无输出模板。</p>}
    {docs.map(d => <article className="co-output" key={d.key}>
      <h3>{d.title}</h3>
      <p>{Docs.data(row.code,d.key).columns.join("　/　")}</p>
      <div className="co-actions">
        <button className="co-btn" onClick={() => choose(d.key)}>预览示例</button>
        <button className="co-btn" onClick={() => Docs.export(row.code,d.key)}><Icon name="download"/>导出示例 CSV</button>
      </div>
    </article>)}
  </section>;
}

function Personnel({ row }) {
  const [q, search] = useViewState("employeeSearch", "");
  const [limit, more] = useViewState("employeeLimit", 20);
  const [employeeId, view] = useViewState("employeeId", null);
  if (!row.project) return <section className="co-panel">暂无本期员工档案。</section>;
  const sheet = Docs.data(row.code, "salary");
  const record = sheet.rows.find(r => r[1] === employeeId);
  const members = sheet.rows.filter(r => String(r[1]).toUpperCase().includes(q.trim().toUpperCase()));
  if (record) return <>
    <button className="co-link" onClick={() => view(null)}><Icon name="back"/>员工档案</button>
    <section className="co-panel"><h2>{record[1]}</h2>
      <p className="co-meta">{sheet.title} · {sheet.source}</p>
      <dl className="co-record">{sheet.columns.map((field,i) =>
        <div key={i}><dt>{field}</dt><dd>{record[i] ?? "—"}</dd></div>)}</dl>
    </section>
  </>;
  return <section className="co-panel">
    <div className="co-line"><h2>员工档案 · {members.length}</h2>
      <input aria-label="搜索脱敏编号" placeholder="搜索脱敏编号" value={q} onChange={e => {search(e.target.value);more(20);}}/>
    </div>
    <p className="co-meta">来自《{sheet.title}》的脱敏档案</p>
    <div className="co-people">{members.slice(0,limit).map(r =>
      <button className="co-btn" key={r[1]} onClick={() => view(r[1])}><Icon name="person"/>{r[1]}<Icon name="arrow"/></button>)}</div>
    {!members.length ? <p className="co-note">未找到匹配的员工。</p> : limit < members.length &&
      <button className="co-link" onClick={() => more(limit+20)}>加载更多</button>}
  </section>;
}

const deliveryDates = [
  ["input", "资料截止"], ["payroll", "算薪截止"],
  ["confirm", "客户确认"], ["pay", "发放日期"],
];

function DeliverySettings({ row, month, close }) {
  const dialog = useRef(null);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const target = dialog.current;
    target.showModal();
    return () => target.close();
  }, []);
  function save(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      setDelivery(row.code, month, values);
      close();
    } catch (err) {
      setError(err.message);
    }
  }
  return <dialog className="wb-modal co-delivery" ref={dialog} aria-label="交付设置"
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === dialog.current) close(); }}>
    <div>
      <header><h2>交付设置</h2>
        <button onClick={close} aria-label="关闭交付设置"><Icon name="close"/></button>
      </header>
      <p>{row.name}　/　{month}</p>
      <form onSubmit={save} onChange={() => setError("")}>
        <div className="co-dates">
          {deliveryDates.map(([id,label]) => <label key={id}>{label}
            <input type="date" name={id} defaultValue={row.delivery?.[id] || ""}
              min="1900-01-01" max="9999-12-31"/>
          </label>)}
        </div>
        <label>交付负责人
          <input name="owner" placeholder="填写负责人（选填）" maxLength={40}
            autoComplete="off" defaultValue={row.delivery?.owner || ""}/>
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" className="wb-button" onClick={close}>取消</button>
          <button className="wb-button wb-primary">保存设置</button>
        </footer>
      </form>
    </div>
  </dialog>;
}

function CompanyProfile({ row }) {
  const data = row.setup;
  const manager = useAccount().id === "manager";
  const reviewing = row.ruleDraft?.stage === "review";
  const message = reviewing ? "规则待审核" : row.ruleDraft?.stage === "returned" ? "规则已退回，等待业务员修改。" :
    row.ruleDraft ? "小规的规则草稿已保存在本机。" : row.configured ? "档案与薪资规则已就绪，暂无当期算薪资料。" :
    "小文已提交资料，等待小规制定并审核规则。";
  const fields = data && [
    ["服务类型",data.service], ["计薪方式",data.period], ["计薪基数",data.base],
    ["标准工时 / 天数",data.attendance], ["发薪日",data.payDay], ["补贴与扣减",data.extras],
    ["员工表",data.attachments.join("、")], ["资料更新时间",stamp(data.updatedAt)],
  ];
  return <section className="co-panel">
    <div className="co-line">
      <h2>公司资料</h2>
      <div className="co-actions">
        {(data || !manager) && <button className={"co-btn" + (!data ? " primary" : "")} onClick={() => Office.setup(row.code, 0)}>
          小文 · {manager || reviewing ? "查看资料" : data ? "编辑资料" : "补充资料"}<Icon name="arrow"/>
        </button>}
        {(data || row.versions.length > 0) && <button className="co-btn primary" onClick={() => Office.setup(row.code, 1)}>
          小规 · {reviewing && manager ? "审核规则" : manager || reviewing || row.configured ? "查看规则" : "制定规则"}<Icon name="arrow"/>
        </button>}
      </div>
    </div>
    {data ? <>
      <dl className="co-record">{fields.map(([key,value]) =>
        <div key={key}><dt>{key}</dt><dd>{value || "—"}</dd></div>)}</dl>
      <p className="co-note">{message}</p>
    </> : <p className="co-note">先由小文整理公司资料和计薪口径。</p>}
  </section>;
}

function Detail({ row,board,onStart }) {
  const [settings, showSettings] = useState(false);
  const [filter, setFilter] = useViewState("journalFilter", "全部");
  const [tab, switchTab] = useViewState("tab", Office.getSnapshot().section === "rules" ? 1 : 0);
  const { project,code } = row;
  const profile = !Object.hasOwn(Office.projects, code);
  const doc = project?.done ? Docs.data(code,"salary") : null;
  const amount = doc ? money(doc.rows.reduce((sum,r) => sum + Number(r[doc.total] || 0),0)) : "—";
  const amountLabel = { A:"模拟应发", B:"参考应发", C:"模拟基础工资" }[code] || "应发工资";
  const info = [["员工人数",row.count || "—"],[amountLabel,amount],["规则状态",row.rule],["当前经办",row.owner || "—"]];
  if (profile) info[1] = ["计薪方式", row.setup?.period || "—"];
  return <div className="wb-co">
    <header className="co-line">
      <button className="co-btn" onClick={Office.customerList}><Icon name="back"/>客户列表</button>
      <h1>{row.name}</h1>
      <span>{board.month}</span>
      <strong data-state={row.state}>{row.status}</strong>
      <button className="co-btn co-delivery-open" aria-label="交付设置" onClick={() => showSettings(true)}>
        <Icon name="calendar"/>交付设置{row.dueDate && <small>{row.dueLabel} {row.dueDate}</small>}
      </button>
    </header>
    {settings && <DeliverySettings row={row} month={board.month} close={() => showSettings(false)}/>}
    <dl className="co-stats">{info.map(([label,val]) => <div key={label}><dt>{label}</dt><dd>{val}</dd></div>)}</dl>
    <nav className="co-tabs" aria-label="公司资料">{tabs.map((name,i) =>
      <button key={name} aria-pressed={tab === i} onClick={() => switchTab(i)}>{profile && i === 0 ? "公司资料" : name}</button>)}</nav>
    {tab===0 && (profile ? <CompanyProfile row={row}/> : <Month {...{row,board,onStart}} rules={() => switchTab(1)}/>)}
    {tab===1 && (profile && !row.setup && !row.versions.length ?
      <CompanyProfile row={row}/> : <RuleBook row={row} next={() => switchTab(0)} desk={profile}/>)}
    {tab===2 && <Personnel row={row}/>}
    {tab===3 && <Outputs row={row}/>}
    {tab===4 && <Journal row={row} filter={filter} setFilter={setFilter}/>}
  </div>;
}

export default function Company(props) {
  const scope = props.board.month + ":" + props.row.code + ":" + Office.getSnapshot().section;
  const view = useMemo(() => {
    const returning = Office.getSnapshot().returningFrom === "home";
    return returning && returnView?.scope === scope ? returnView.view : {};
  }, [scope]);
  useLayoutEffect(() => {
    returnView = null;
    return () => {
      if (Office.page === "home") returnView = { scope, view };
    };
  }, [scope, view]);
  return <CompanyView.Provider value={view}><Detail key={scope} {...props}/></CompanyView.Provider>;
}
