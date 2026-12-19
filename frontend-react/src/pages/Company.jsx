import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Docs, Office, ProjectFlow, RawRecognition, Intake, money } from "../runtime.js";
import { accounts, useAccount } from "../accounts.js";
import { saveRuleDraft, checkRule, runRuleValidation, publishRules, decideRules, confirmInput, archive, setDelivery } from "../board.js";
import { planFields, PlanFields, RuleItems, RuleRecord, Sources, Trial } from "./RuleReview.jsx";
import { ruleItems } from "../ruleEngine.js";
import RuleChange, { RuleIntake } from "./RuleChange.jsx";
import { consumeRuleRequest } from "./rule-request.js";
import Icon from "../Icon.jsx";
import BatchAction from "./BatchAction.jsx";
import { AMaterials } from "./MonthlyUpdates.jsx";
import { openContract } from "../open-contract.js";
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

function setupTemplate(setup) {
  const basis = {月薪:"实际出勤天数 ÷ 应出勤天数", 日薪:"已确认的出勤天数", 时薪:"已确认的工时"}[setup.period];
  return [
    "服务范围　" + setup.service + "，登记 " + setup.count + " 人，按" + setup.period + "计薪。",
    "工资标准　" + setup.base,
    "考勤标准　" + setup.attendance,
    basis && "出勤折算　" + setup.period + "标准 × " + basis + "。",
    setup.extras && "补贴与扣减　" + setup.extras,
    setup.payDay && "发薪安排　" + setup.payDay,
    "异常处理　缺少工资标准或考勤依据时暂停，交由经办人核对。",
  ].filter(Boolean).join("\n");
}

export function SetupRules({ row, next, editorView }) {
  const view = useMemo(() => ({}), [row.code, row.setup?.revision]);
  if (!row.setup && !row.versions.length) return <section className="co-panel">
    <h2>等待小文整理公司资料</h2>
    <div className="co-actions"><button className="co-btn primary" onClick={() => Office.setup(row.code, 0)}>前往小文工位</button></div>
  </section>;
  return <CompanyView.Provider value={editorView || view}>
    <RuleBook key={row.code + ":" + row.setup?.revision} row={row} next={next} desk/>
  </CompanyView.Provider>;
}

function RuleBook(props) {
  const {row} = props;
  const account = useAccount();
  const view = useContext(CompanyView);
  const scope = [row.code, row.setup?.revision, row.versions.length, row.ruleDraft?.at, account.id].join(":");
  const link = useRef({scope,version:!props.desk && Office.getSnapshot().focus?.version});
  const form = useMemo(() => view.ruleForm?.scope === scope ? view.ruleForm : {scope}, [view, scope]);
  useLayoutEffect(() => { view.ruleForm = form; }, [view, form]);
  return <CompanyView.Provider value={form}>
    <RuleEditor key={scope} {...props} focus={scope === link.current.scope && link.current.version} manager={account.id === "manager"}/>
  </CompanyView.Provider>;
}

function RuleEditor({ row, next, desk, manager, focus }) {
  const {versions, code, ruleDraft:local} = row;
  const [selected, select] = useViewState("version", focus || null);
  const latest = versions.at(-1);
  const current = versions.find(v => v.version === selected) || latest;
  const text = clauses(code, current);
  const published = latest ? clauses(code, latest) : "";
  const generated = row.setup && !row.configured;
  const direct = desk && !manager && Office.getSnapshot().editRules && !!latest;
  const origin = {revision:row.setup?.revision, version:versions.length, draftAt:local?.at};
  const submitted = local?.stage === "review";
  const editing = local?.checking && local.items?.length ? "check" : "edit";
  const initialStep = focus && current?.version === focus ? "published" : submitted ? "review" : manager ? (latest ? "published" : "waiting") :
    local ? editing : generated ? "edit" : direct || !latest ? "import" : "published";
  const [step, setStep] = useViewState("ruleStage", initialStep);
  const [initial, setInitial] = useViewState("request", null);
  const [resume, setResume] = useViewState("resume", null);
  const [draft, edit] = useViewState("ruleDraft", local?.summary ?? (generated ? setupTemplate(row.setup) : published));
  const [source, setSource] = useViewState("ruleSource", local?.source || (generated ? "小文交接资料" : latest ? "修订自 " + versionName(latest.version) : "手动录入"));
  const [plan, update] = useViewState("plan", planFields(local || latest, row));
  const [error, setError] = useState("");
  const [reason, setReason] = useState(null);
  const complete = !!local?.items?.length && local.items.every(v => v.status === "confirmed");
  const unchanged = !generated && latest && lines(draft).join("\n") === lines(published).join("\n");
  const reviewTitle = local?.approvedAt ? (local.validation?.ok ? "已批准 · 待发布" : "已批准 · 待校验") : manager ? "审核新版本" : "规则待审核";
  const titles = { published:"薪资规则", import:"制定规则", edit:"起草条款", settings:"适用与资料", check:"整版核对", waiting:"暂无待审核规则", review:reviewTitle };
  const phase = ["edit","settings","check","review"].indexOf(step);
  const warning = useRef(null);
  const report = useContext(RuleIntake);
  useLayoutEffect(() => {
    if (step !== "import") report?.(step);
  },[step,report]);
  useLayoutEffect(() => {
    function read() {
      const msg = consumeRuleRequest(code);
      if (msg && !manager && !submitted) {
        setInitial(msg);
        setStep("import");
        setError("");
      }
    }
    read();
    window.addEventListener("rule:request",read);
    return () => window.removeEventListener("rule:request",read);
  },[code,manager,submitted]);
  useLayoutEffect(() => {
    if (error) warning.current?.scrollIntoView({block:"nearest"});
  },[error]);
  function move(target) {
    if (target === "published" && !manager && !submitted) setResume(step);
    setStep(target);
    setError("");
    setReason(null);
  }
  function act(fn) {
    try { fn(); }
    catch (err) { setError(err.message); }
  }
  function prepare({summary,source,details}) {
    if (code === "A" && step === "import" && details?.evidence?.length) {
      act(() => saveRuleDraft(code,summary,source,"edit",origin,{...details,checking:false,formula:"",expectedAmount:""}));
      return;
    }
    edit(summary);
    setSource(source);
    update({...planFields(latest,row),evidence:[],...details});
    move("edit");
  }
  function save(checking) {
    if (checking) {
      if (!plan.scope?.trim() || !plan.effectiveDate || !source?.trim()) return setError("请填好规则来源、适用范围和生效日期。");
      if (!plan.materials.length || plan.materials.some(m => m.split("·").filter(v => v.trim()).length < 3))
        return setError("请补全每份资料的名称、所需字段与必交条件。");
      if (unchanged && plan.scope.trim() === latest.scope && plan.effectiveDate === latest.effectiveDate &&
          JSON.stringify(plan.materials.map(v => v.trim())) === JSON.stringify(latest.materials))
        return setError("条款、范围、日期和月度资料与最新版本相同，请核实变更内容。");
      if (!!plan.formula?.trim() !== (plan.expectedAmount !== "" && plan.expectedAmount != null))
        return setError("请同时填写试算公式与预期金额。");
    }
    act(() => saveRuleDraft(code,draft,source,"edit",origin,{...plan,checking}));
  }
  function startRequest(mode) {
    setInitial({mode});
    move("import");
  }
  const runTrial = () => act(() => runRuleValidation(code,origin));
  return <section className="co-panel rule-review-panel">
    <div className="co-line">
      <h2>{titles[step]}</h2>
      {step === "published" ? <div className="co-actions">
        {submitted ? <button className="co-btn" onClick={() => move("review")}>查看提交版本</button> :
          !manager && <>
            {(local || resume) && <button className="co-btn" onClick={() => move(resume || editing)}>返回草稿</button>}
            <button className="co-btn" onClick={() => startRequest("file")}>导入新规则</button>
            {current === latest ? <button className="co-btn primary" onClick={() => startRequest()}>变更规则</button> :
              <button className="co-btn primary" onClick={() => prepare({summary:text,source:"恢复自 " + versionName(current.version),details:planFields(current,row)})}>恢复此版本</button>}
          </>}
      </div> : <div className="co-actions">
        {step === "edit" && <button className="co-btn" onClick={() => startRequest("file")}>导入或口述</button>}
        {latest && <button className="co-btn" onClick={() => move("published")}>查看已发布版本</button>}
      </div>}
    </div>
    {phase >= 0 && <ol className="rule-review-steps">{["起草条款","适用与资料","整版核对","审核发布"].map((label,i) =>
      <li key={label} aria-current={phase === i ? "step" : undefined} data-past={i < phase}><span>0{i+1}</span>{label}</li>)}</ol>}
    {local?.stage === "returned" && <div className="co-alert" role="status">{local.reviewer} 已退回 · {stamp(local.at)}<p>{local.reason}</p></div>}
    {step === "waiting" && <p className="co-note">等待业务员提交薪资规则。</p>}
    {step === "published" && <>
      {latest?.submittedAt && <div className="co-success" role="status">
        {latest.operator} 已发布 {versionName(latest.version)} · {stamp(latest.at)}
        <button className="co-link" onClick={next}>{desk ? "查看公司档案" : "进入当期算薪"} <Icon name="arrow"/></button></div>}
      <div className="co-versions">
        <nav aria-label="规则版本">
          {[...versions].reverse().map(v => <button key={v.version} aria-pressed={v === current}
            onClick={() => select(v.version)}>
            <b>{versionName(v.version)}{v === latest && " · 最新"}</b>
            <span>{v.operator || "系统导入"}</span>
            <time>{v.at ? stamp(v.at) : "初始导入"}</time>
          </button>)}
        </nav>
        <div key={current.version}>
          <div className="co-meta">{current.source || "初始规则"} · {lines(text).length} 条</div>
          <RuleRecord data={current}/>
          <Clauses text={text} items={current.items}/>
          {row.project && <button className="co-link" onClick={() => Office.desk(code, 1, "rules")}>查看算薪依据 <Icon name="arrow"/></button>}
        </div>
      </div>
    </>}
    {step === "import" && <>
      <RuleChange key={initial?.at} row={row} initial={initial} onPrepare={prepare}/>
      <div className="co-actions">
        {draft && <button className="co-btn" onClick={() => move("edit")}>{local ? "继续编辑草稿" : generated ? "按小文资料生成" : "手动修订"}</button>}
        {!latest && !row.setup && <button className="co-btn" onClick={() => prepare({summary:ruleTemplate,source:"通用计薪模板"})}>使用通用模板</button>}
        {!latest && <button className="co-btn" onClick={() => prepare({summary:"",source:"手动录入"})}>手动录入</button>}
      </div>
    </>}
    {step === "edit" && <>
      <div className="co-line">
        <label className="rule-review-source">本版来源<input aria-label="规则来源" value={source} maxLength={500} onChange={e => setSource(e.target.value)}/></label>
        <span className="co-meta">{lines(draft).length} 条 · 每行一条</span>
      </div>
      <Sources data={plan}/>
      <textarea aria-label="薪资条款" value={draft} maxLength={30000}
        placeholder="输入本公司的工资标准和计算规则" onChange={e => edit(e.target.value)}/>
      {latest && !unchanged && <details className="rule-review-fold"><summary>对照 {versionName(latest.version)} 查看修订</summary>
        <ClauseDiff current={published} draft={draft} version={latest.version}/></details>}
      <div className="co-actions">
        <button className="co-btn" disabled={!draft.trim()} onClick={() => save(false)}>保存本地草稿</button>
        <button className="co-btn primary" disabled={!draft.trim() || !source.trim()} onClick={() => move("settings")}>下一步 · 适用与资料 <Icon name="arrow"/></button>
        {local?.stage === "edit" && local.summary === draft && local.source === source &&
          <span className="co-meta" role="status">本机已保存 · {stamp(local.at)}</span>}
        {unchanged && <span className="co-meta">条款沿用当前版本</span>}
      </div>
    </>}
    {step === "settings" && <>
      <PlanFields plan={plan} change={update}/>
      <div className="co-actions">
        <button className="co-btn" onClick={() => move("edit")}>返回条款</button>
        <button className="co-btn" onClick={() => save(false)}>保存本地草稿</button>
        <button className="co-btn primary" onClick={() => save(true)}>开始整版核对 <Icon name="arrow"/></button>
      </div>
    </>}
    {step === "check" && <>
      <p>{local.scope} · {local.effectiveDate} 起 · {local.materials.length} 份月度资料 · {local.source}</p>
      <Sources data={local}/>
      <RuleItems code={code} data={local} onCheck={(...args) => act(() => checkRule(code,origin,...args))}/>
      <Trial result={local.validation}/>
      <div className="co-actions">
        <button className="co-btn" onClick={() => move("edit")}>修改草稿</button>
        <button className="co-btn" onClick={runTrial}>{local.validation ? "重新校验" : "计算校验"}</button>
        <button className="co-btn primary" disabled={!complete || local.validation?.ok === false}
          onClick={() => act(() => saveRuleDraft(code,local.summary,local.source,"review",origin))}>提交审核</button>
        {!complete && <span className="co-meta">未改与删除项也需逐条确认</span>}
      </div>
    </>}
    {step === "review" && <>
      <div className="co-meta">{local.submittedBy || "业务员"} 提交 · {stamp(local.submittedAt || local.at)} · {source}</div>
      <RuleRecord data={local} review/>
      {local.items ? <details className="rule-review-fold"><summary>查看整版原文</summary><Clauses text={draft} items={local.items}/></details> :
        <><Clauses text={draft}/><p className="co-alert">旧草稿缺少逐条确认记录，请退回重新核对。</p></>}
      <div className="rule-review-gates">{[[complete,"整版核对"],[local.approvedAt,"经理批准"],[local.validation?.ok,"计算校验"]].map(([pass,label]) =>
        <span key={label} data-pass={!!pass}>{pass ? "✓" : "○"} {label}</span>)}</div>
      {manager ? reason === null ? <div className="co-actions">
        <button className="co-btn" onClick={() => setReason("")}>退回修改</button>
        {!local.approvedAt && <button className="co-btn primary" disabled={!complete || local.validation?.ok === false}
          onClick={() => act(() => decideRules(code,origin))}>批准本版</button>}
        <button className={"co-btn" + (local.approvedAt && !local.validation?.ok ? " primary" : "")} disabled={!complete} onClick={runTrial}>
          {local.validation ? "重新校验" : "计算校验"}</button>
        <button className={"co-btn" + (local.approvedAt && local.validation?.ok ? " primary" : "")} disabled={!complete || !local.approvedAt || !local.validation?.ok}
          onClick={() => act(() => publishRules(code,origin))}>发布规则</button>
      </div> : <>
        <textarea className="rule-review-reason" aria-label="退回原因" maxLength={500} placeholder="请说明需要修改的条款" value={reason} onChange={e => setReason(e.target.value)}/>
        <div className="co-actions">
          <button className="co-btn" onClick={() => setReason(null)}>取消</button>
          <button className="co-btn primary" disabled={!reason.trim()} onClick={() => act(() => decideRules(code,origin,reason))}>确认退回</button>
        </div>
      </> : <p className="co-success" role="status">{local.approvedAt ? "已批准，等待审核经理完成发布。" : "已提交，等待审核经理确认。"}</p>}
    </>}
    {error && <p ref={warning} role="alert">{error}</p>}
    <p className="co-note">规则和审核记录仅保存在此浏览器。发布新版本不会改写历史工资。</p>
  </section>;
}

function Clauses({ text, items }) {
  const active = items?.filter(item => item.kind !== "removed");
  return <ol className="co-clauses">{lines(text).map((line,i) => <li key={i}>
    {line}
    {active?.[i]?.resolution && <p className="co-success">
      已核实 · {active[i].resolution}　{active[i].by} · {stamp(active[i].at)}
    </p>}
  </li>)}</ol>;
}

function ClauseDiff({ current, draft, version }) {
  const changes = ruleItems(draft, "", {summary:current,version}).filter(item => item.kind !== "unchanged");
  return <section className="co-diff">
    <h3>对比当前版本 {versionName(version)} · {changes.length} 处变更</h3>
    {changes.map(({ id,before,text }) => <div className="co-compare" key={id}>
      <div><b>改前</b>{before || "无此条款"}</div>
      <div><b>{!before ? "新增" : !text ? "删除" : "改后"}</b>{text || "已移除"}</div>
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
    <p className="co-note">{code === "A" ? "A 公司目前可查 2026 年 8 月和 9 月的工资资料。" : "这家公司本月还没有算薪资料。"}</p>
    {Docs.list(code).length ? <button className="co-btn" onClick={() => board.setMonth("2026-08")}>查看 2026 年 8 月</button> :
      <button className="co-btn" onClick={rules}>{row.versions?.length ? "查看规则版本" : "导入规则"}</button>}
  </section>;
  const question = project.waiting && !gate ? ProjectFlow.question(code) : null;
  const target = question ? ProjectFlow.evidence(code) : {
    key:project.done ? "salary" : row.batchGate?.kind === "rule" ? "rules" : row.batchGate ? "onsite" : "attendance"
  };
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
    <div className="co-line co-task" data-alert={!!question || !!row.batchGate}>
      <div><h2>{question?.heading || row.issue || (row.canStart ? "核对本月资料" : row.status)}</h2>
        <p>{row.batchGate?.message || question?.message || (gate === "input" ? "小文已整理本月资料，小审已完成初核。请核对下表，确认后由小财试算。" :
          gate === "review" ? "小审已复核。请核对工资明细和交接记录，再确认归档。" :
          row.canStart ? row.payroll ? "小文将核对本月资料。如需更正夜班次数，请先上传考勤表并确认更改。" : "小文将按已有资料核对。新上传的文件仅供预览。" :
          project.archived ? "本月结果已归档，可查阅核算明细和交接记录。" : "可查看办理进度和原始凭证。")}</p>
      </div>
      <div className="co-actions">
        {question && <button className="co-btn" onClick={() => locator.current?.()}>{target.label || "定位问题"}</button>}
        {question && code === "A" && <button className="co-btn" onClick={() => RawRecognition.open({results:true, issueCell:"G13"})}>原件 G13</button>}
        {row.canStart && manager ? <span className="co-note">等待业务员发起</span> :
          row.canStart ? <button className="co-btn primary" onClick={() => onStart([code])}>识别本月资料 <Icon name="arrow"/></button> : <>
          <button className="co-btn" onClick={flow}>{project.done ? "查看报告" : "查看流转"} <Icon name="arrow"/></button>
          {project.groupId && (gate || question || project.done) ? <BatchAction row={row}/> : <>
            {(gate || question) && !canDecide && <span className="co-note">等待{manager ? "业务员" : "审核经理"}确认</span>}
            {(gate || question) && canDecide && <button className="co-btn primary" disabled={!!row.payroll?.blocker} onClick={proceed}>
              {gate === "input" ? "确认资料并计算" : gate === "review" ? "确认结果并归档" : question.confirm}</button>}
          </>}
        </>}
      </div>
    </div>
    {approvalError && <p role="alert">{approvalError}</p>}
    {row.payroll && <AMaterials row={row} rules={rules}/>}
    <Evidence code={code} target={target} canUpload={!project.started || (gate === "input" && !row.batchGate)} onLocate={locator}
      key={((!project.started || gate === "input") ? "upload" : "proof") + (row.payroll?.batch || "")}/>
  </>;
}

const logFilters = ["全部", "交接", "问题复盘", "规则发布"];

function issueGroups(log) {
  const groups = new Map();
  for (const event of log) {
    if (!event.issueId) continue;
    const key = event.issueId + "-" + (event.batch || 1);
    if (!groups.has(key)) groups.set(key, { key, first:event });
    const group = groups.get(key);
    if (event.type === "请示") group.request = event;
    if (event.type === "决策" || event.type === "暂停") group.answer = event;
    if (event.type === "交接") group.transfer = event;
  }
  return [...groups.values()].reverse();
}

function IssueReview({ group, open, batch }) {
  const { first, request, answer, transfer } = group;
  const historical = batch && (first.batch || 1) < batch;
  const resolved = answer?.type === "决策";
  const route = [first.from, first.to, request?.to].filter(Boolean).map(ProjectFlow.actorName);
  const proof = Docs.evidence(first.issueId) || first;
  return <article className="co-event">
    <div>
      <time>{stamp(first.at)}{batch && " · 第 " + (first.batch || 1) + " 批"}</time>
      <b>{route.join(" → ")}</b>
      {answer && <time>{stamp(answer.at)} · {resolved ? "已确认" : "已暂缓"}</time>}
    </div>
    <div>
      <strong className={resolved ? "" : "co-alert"}>{first.issue || first.work}</strong>
      {request && <p>{request.work}</p>}
      <p className="co-result">{historical ? "历史批次 · " + (answer?.decision || "已更正，重新核对") : answer ?
        ProjectFlow.actorName(answer.from) + " · " + answer.decision + (transfer ? "，交由" + transfer.to + "继续处理" : "") :
        "等待" + ProjectFlow.actorName(request?.to || first.to) + "确认"}</p>
      {resolved && answer.result && <p>{answer.result}</p>}
      {(answer?.outstanding || request?.outstanding) && <p>{answer?.outstanding || request.outstanding}</p>}
      <div className="co-actions">
        {historical ?
          <button className="co-link" onClick={() => Office.company("A","payroll",{batch:(first.batch || 1)+1})}>查看本次更正 <Icon name="arrow"/></button> :
          <button className="co-link" onClick={() => open(proof)}>{proof.label || first.source || "原始凭证"} <Icon name="arrow"/></button>}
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
    at:v.at, from:v.operator, to:v.submittedBy || "小规",
    work:"发布规则 " + versionName(v.version), result:[v.source,v.scope,v.effectiveDate && v.effectiveDate + " 起"].filter(Boolean).join(" · "), version:v,
  }));
  const manager = accounts.find(a => a.id === "manager").name;
  function approvalLog(item) {
    if (item.submittedAt) log.push({type:"交接", at:item.submittedAt, from:item.submittedBy || "小规",
      to:item.approvedBy || item.reviewer || manager, work:"提交规则审核", result:item.source});
    if (item.approvedAt) log.push({type:"交接", at:item.approvedAt, from:item.approvedBy, to:"小规",
      work:"批准规则", result:item.items?.length + " 项全部确认"});
    if (item.validation?.at) log.push({type:"交接", at:item.validation.at, from:item.validation.by, to:"小规",
      work:"规则计算校验" + (item.validation.ok ? "通过" : "未通过"),
      result:item.validation.checks.map(v => v.label + " · " + (v.error || v.expression + (v.actual != null ? " = " + v.actual : ""))).join("；")});
  }
  for (const item of [...row.versions, row.ruleDraft]) {
    if (!item) continue;
    if (item.stage !== "returned") approvalLog(item);
    for (const rejection of item.returns || []) {
      approvalLog(rejection);
      log.push({type:"交接", at:rejection.at, from:rejection.reviewer, to:rejection.submittedBy, work:"退回修改", result:rejection.reason});
    }
  }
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
      <IssueReview key={item.key} batch={row.payroll?.batch} group={item} open={open}/> :
      <article key={filter + i} className="co-event">
        <div><time>{stamp(item.at)}</time><b>{[item.from,item.to].filter(Boolean).map(ProjectFlow.actorName).join(" → ")}</b></div>
        <div><strong>{item.work}</strong>
          {item.issue && item.issue !== item.work && <p className="co-alert">{item.issue}</p>}
          {item.decision && item.decision !== item.work && <p>{item.decision}</p>}
          {item.result && item.result !== item.work && <p>{item.result}</p>}
          {item.outstanding && <p>{item.outstanding}</p>}
          {item.key && <button className="co-link" onClick={() => open(item)}>{item.source || "原始凭证"} <Icon name="arrow"/></button>}
          {item.version && <details><summary>查看条款</summary><RuleRecord data={item.version}/><Clauses text={item.version.summary} items={item.version.items}/></details>}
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
        <button className="co-btn" onClick={() => choose(d.key)}>预览报表</button>
        <button className="co-btn" onClick={() => Docs.export(row.code,d.key)}><Icon name="download"/>导出 CSV</button>
      </div>
    </article>)}
  </section>;
}

function Personnel({ row }) {
  const [q, search] = useViewState("employeeSearch", "");
  const [limit, more] = useViewState("employeeLimit", 20);
  const [employeeId, view] = useViewState("employeeId", new URLSearchParams(location.search).get("contract"));
  const sheet = row.project && Docs.data(row.code, "salary");
  const record = sheet?.rows.find(r => r[1] === employeeId);
  const start = () => openContract(row.code, record[1], row.code === "C" ? "" : record[2]);
  useLayoutEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("contract")) return;
    url.searchParams.delete("contract");
    history.replaceState(history.state, "", url);
    if (record) start();
  }, []);
  if (!row.project) return <section className="co-panel">暂无本期员工档案。</section>;
  const members = sheet.rows.filter(r => String(r[1]).toUpperCase().includes(q.trim().toUpperCase()));
  if (record) return <>
    <button className="co-link" onClick={() => view(null)}><Icon name="back"/>员工档案</button>
    <section className="co-panel">
      <div className="co-line">
        <h2>{record[1]}{row.code !== "C" && " · " + record[2]}</h2>
        <button className="co-btn primary" onClick={start} aria-haspopup="dialog"><Icon name="list"/>生成劳动合同</button>
      </div>
      <p className="co-meta">{sheet.title} · {sheet.source}</p>
      <dl className="co-record">{sheet.columns.map((field,i) =>
        <div key={i}><dt>{field}</dt><dd>{record[i] ?? "—"}</dd></div>)}</dl>
    </section>
  </>;
  return <section className="co-panel">
    <div className="co-line"><h2>员工档案 · {members.length}</h2>
      <input aria-label="搜索员工编号" placeholder="搜索员工编号" value={q} onChange={e => {search(e.target.value);more(20);}}/>
    </div>
    <p className="co-meta">来自《{sheet.title}》的员工档案</p>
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
  const message = reviewing ? row.rule : row.ruleDraft?.stage === "returned" ? "规则已退回，等待业务员修改。" :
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
          小规 · {reviewing && manager ? (row.ruleDraft.approvedAt ? "校验与发布" : "审核规则") : manager || reviewing || row.configured ? "查看规则" : "制定规则"}<Icon name="arrow"/>
        </button>}
      </div>
    </div>
    {data ? <>
      <dl className="co-record">{fields.map(([key,value]) =>
        <div key={key}><dt>{key}</dt><dd>{value || "—"}</dd></div>)}</dl>
      <p className="co-note">{message}</p>
    </> : <p className="co-note">先由小文整理公司资料和计薪规则。</p>}
  </section>;
}

function Detail({ row,board,onStart }) {
  const [settings, showSettings] = useState(false);
  const [filter, setFilter] = useViewState("journalFilter", "全部");
  const [tab, switchTab] = useViewState("tab", { rules:1, people:2, templates:3, history:4 }[Office.getSnapshot().section] ?? 0);
  const { project,code } = row;
  const profile = !Object.hasOwn(Office.projects, code);
  const doc = project?.done ? Docs.data(code,"salary") : null;
  const amount = doc ? money(doc.rows.reduce((sum,r) => sum + Number(r[doc.total] || 0),0)) : "—";
  const amountLabel = { A:"预计应发", B:"参考应发", C:"预计基础工资" }[code] || "应发工资";
  const info = [["员工人数",row.count || "—"],[amountLabel,amount],["规则状态",row.payroll && !row.payroll.blocker && !row.ruleDraft ? "V" + row.payroll.version + " · " + row.rule : row.rule],["当前经办",row.owner || "—"]];
  if (profile) info[1] = ["计薪方式", row.setup?.period || "—"];
  return <div className="wb-co">
    <header className="co-line">
      <button className="co-btn" onClick={Office.customerList}><Icon name="back"/>客户列表</button>
      {project?.groupId && <button className="co-btn" onClick={Office.payroll}>批量算薪 <Icon name="arrow"/></button>}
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
    {tab===1 && row.batchGate?.kind === "rule" && row.batchGate.stage !== "existing" &&
      <div className="co-line co-task" data-alert="true">
        <div><h2>{row.batchGate.title}</h2><p>{row.batchGate.message}</p></div>
        <BatchAction row={row} trigger="查看冲突与修订"/>
      </div>}
    {tab===1 && (profile && !row.setup && !row.versions.length ?
      <CompanyProfile row={row}/> : <RuleBook row={row} next={() => switchTab(0)} desk={profile}/>)}
    {tab===2 && <Personnel row={row}/>}
    {tab===3 && <Outputs row={row}/>}
    {tab===4 && <Journal row={row} filter={filter} setFilter={setFilter}/>}
  </div>;
}

export default function Company(props) {
  const { section,focus } = Office.getSnapshot();
  const scope = [props.board.month,props.row.code,section,focus?.version,focus?.batch].join(":");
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
