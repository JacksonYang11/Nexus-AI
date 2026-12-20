import { tabStore } from "../dataStore.js";
import PeriodPicker from "./PeriodPicker.jsx";
import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getAccount, useAccount } from "../accounts.js";
import { useBoard, disableCompany, deleteCompany } from "../board.js";
import { MonthlyUpdates, describeRules } from "./MonthlyUpdates.jsx";
import { DEMO_MONTH } from "../boardState.js";
import { Intake, Office, secretaryGreeting } from "../runtime.js";
import Icon from "../Icon.jsx";
import Company from "./Company.jsx";
import BatchQueue from "./BatchQueue.jsx";
import Decisions, { RuleInbox } from "./Decisions.jsx";
import Achievements from "./Achievements.jsx";
import ClientFolder from "./ClientFolder.jsx";
import CenterTabs from "./CenterTabs.jsx";
import Materials from "./Materials.jsx";
import DotNumber from "./DotNumber.jsx";
import { openPreview } from "../shared/file-preview.jsx";
import { workStages, stageOf, needsDecision, tasksFor, dueState } from "../insights.js";
import "../styles/workbench.css";

const icons = {
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  done: "M5 12l5 5L20 7M21 12a9 9 0 1 1-5-8",
  plus: "M12 4v16M4 12h16",
  search: "M16 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15 15l6 6",
  filter: "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  sort: "M4 6h11M4 12h8M4 18h5M18 5v14m-4-4 4 4 4-4",
  rows: "M8 5h13M8 12h13M8 19h13M3 5h1m-1 7h1m-1 7h1",
  forward: "M4 12h16m-6-6 6 6-6 6",
  prev: "M14 6l-6 6 6 6",
  next: "M10 6l6 6-6 6",
};
function Mark({ name }) {
  if (!icons[name]) return <Icon name={name} />;
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

const initial = { query: "", filter: "all", sort: "default", cards: true, selected: [], offset: 0 };
const viewKey = page => "nexus:workbench:view" + (page === "board" ? "" : ":" + page);
function readView(page = "board", month) {
  const defaults = { ...initial, cards: page !== "payroll" || window.innerWidth < 970 };
  try {
    const saved = JSON.parse(tabStore.getItem(viewKey(page)));
    const view = { ...defaults, ...saved };
    if (month && saved?.month && month !== saved.month) return { ...view, selected: [], offset: 0 };
    return view;
  } catch { return defaults; }
}
function saveView(view, page = "board") {
  try { tabStore.setItem(viewKey(page), JSON.stringify(view)); } catch { /* Ephemeral preview. */ }
}

// The secretary only prepares a scope. The user initiates work in Batch.
export function requestBatch(codes) {
  Office.changePeriod(DEMO_MONTH);
  saveView({...initial, cards:readView("payroll").cards, month:DEMO_MONTH, selected:codes, reviewScope:true}, "payroll");
  Office.payroll();
}

const inProgress = row => row.state === "running";
const archived = row => row.state === "done";
const hasException = row => needsDecision(row) && !row.gate && !!row.project?.waiting;
const dueSoon = row => ["overdue", "soon"].includes(dueState(row));
const metrics = [
  ["all", "客户公司", () => true],
  ["started", "本月算薪人数", row => !!row.project?.started || (row.first && row.state !== "idle")],
  ["running", "处理中", inProgress],
  ["waiting", "待我确认", row => tasksFor(row, getAccount()).some(task => task.decision)],
  ["archived", "已归档", archived],
  ["due", "临近截止", dueSoon],
];

export function showClients(filter, issuesFirst) {
  saveView({ ...initial, cards:readView("clients").cards, filter, sort:issuesFirst ? "issues" : "default" }, "clients");
  Office.clients();
}

// "处理中" covers both source recognition and payroll calculation.
// The stage bar separates those steps, each company counted just once.
const stageFilter = id => ({ running: "calculating", waiting: "awaiting", done: "archived" }[id] || id);
const filters = [
  ...metrics.map(([id, name, test]) => [
    id, id === "all" ? "全部客户" : id === "started" ? "已启动算薪" : name, test,
  ]),
  ...workStages.filter(stage => stage.id !== "done").map(({id,label}) =>
    [stageFilter(id), label, row => (id === "setup" || !!row.project || row.first) && stageOf(row) === id]),
  ["configured", "配置完整", row => row.configured],
  ["done", "本月已生成", row => archived(row) || row.gate === "review"],
  ["unfinished", "未完成", row => !archived(row)],
];

// Each dot represents one company with known headcount for this month.
// Use the same vertical scale on all six cards, independent of list filters.
function Distribution({ group, maximum }) {
  const ui = useText();
  const samples = group.filter(row => (row.project || row.first) && row.count > 0);
  return <span className="wb-plot" aria-hidden="true" data-empty={!samples.length}>
    {samples.map((row, i) => {
      const x = samples.length === 1 ? 80 : 10 + i * 80 / (samples.length - 1);
      const y = 82 - row.count / maximum * 74;
      return <i key={row.code} style={{ left:x + "%", top:y + "%" }}
        title={ui(row.name + " · " + row.count.toLocaleString("zh-CN") + " 人")}/>;
    })}
  </span>;
}

function Metrics({ rows, month, pick }) {
  const ui = useText();
  const [active, setActive] = useState("all");
  const [replay, setReplay] = useState(0);
  function focusMetric(id) {
    setActive(id);
    setReplay(n => n + 1);
    pick(id, false);
  }
  const overdue = rows.filter(row => dueState(row) === "overdue").length;
  const dates = rows.some(row => row.dueDate);
  const maximum = rows.reduce((n,row) => Math.max(n,row.count), 1);
  return <div className="wb-metrics" role="group" aria-label={ui("客户概览")}>
    {metrics.map(([id, label, match]) => {
      const group = rows.filter(match);
      const count = id === "started" ? group.reduce((n,row) => n + row.count, 0) : group.length;
      const missing = id === "due" && !dates;
      const alert = (id === "waiting" && group.some(hasException)) || (id === "due" && overdue > 0);
      const value = missing ? "—" : count.toLocaleString("zh-CN");
      const unit = missing ? "未设日期" : id === "started" ? "人" : "家";
      const hint = id === "due" ? (missing ? "未设置截止日期" : "含逾期和未来 3 天内到期的公司") :
        id === "started" ? "仅统计本月已启动算薪的公司" : label;
      const title = group.some(row => (row.project || row.first) && row.count > 0)
        ? hint + " · 每个点代表一家公司，位置越高表示当月人数越多" : hint;
      const digits = missing ? 1 : String(count).length;
      const width = missing ? 1.1 : digits * .85 - .13 + (value.length - digits) * .31;
      return <button key={id} aria-pressed={active === id} data-alert={alert} data-metric={id}
        aria-label={ui(label + " " + value + " " + unit + (id === "due" && overdue ? "，" + overdue + " 家逾期" : ""))}
        title={ui(title)} onClick={() => focusMetric(id)} >
        <span className="wb-metric-label">{ui(label)}</span>
        <strong data-wide={digits >= 4} data-triple={digits === 3} data-empty={missing}
          style={{ "--digits":width }}>
          <span className="wb-digits" aria-hidden="true">
            {active === id ? <DotNumber key={month + ":" + value + ":" + replay} value={missing ? "—" : count}/>
              : <span className="wb-plain-number">{ui(value)}</span>}
          </span>
          <small>{ui(unit)}</small>
          {id === "due" && overdue > 0 && <em><span>{overdue} {ui("家")}</span>{ui("逾期")}</em>}
          <Mark name="forward"/>
        </strong>
        <Distribution group={group} maximum={maximum}/>
      </button>;
    })}
  </div>;
}

function MonthlyProgress({ rows, filter, pick }) {
  const ui = useText();
  const counts = new Map();
  for (const row of rows) {
    const id = stageOf(row);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const total = counts.get("done") || 0;
  const ratio = rows.length ? Math.round(total / rows.length * 1000) / 10 : 0;
  const stages = workStages.filter(({id}) => counts.has(id) || !["setup", "paused"].includes(id));
  const [hovered, setHovered] = useState(null);
  function stageButton({id, label, color}, segment) {
    const n = counts.get(id) || 0;
    const active = filter === stageFilter(id);
    if (segment && !n) return null;
    const title = label + " " + n + " 家";
    return <button key={id} type="button" title={ui(title)} aria-label={ui(title)}
      data-stage={id}  aria-pressed={active}
      style={{ "--stage-color":`var(--stage-${id},${color})`, flexGrow:segment ? n : undefined }}
      onClick={() => pick(stageFilter(id))}
      onMouseEnter={() => setHovered(id)} onMouseLeave={() => setHovered(null)}
      data-highlight={hovered === id} tabIndex={segment ? -1 : 0}>
      {segment ? <svg className="wb-pulse" aria-hidden="true">
        <line x1="0" x2="100%" y1="50%" y2="50%" stroke="currentColor" strokeWidth="3"
          strokeLinecap="round" strokeDasharray="8 6 35 6 3 6 1 7 18 7 4 6 58 7 8 6 2 8 26 6 1 6 10 6 2 6"/>
      </svg> : <><i/>{ui(label)}<b>{n}</b></>}
    </button>;
  }
  return <section className="wb-monthly glass" aria-label={ui("本月算薪进度")}>
    <div className="wb-total">
      <h2>{ui("本月算薪进度")}</h2>
      {rows.length ? <><span>{ui("已归档")} {total} / {rows.length} {ui("家")}</span><strong>{ratio}%</strong></>
        : <span>{ui("暂无当期项目")}</span>}
    </div>
    <div className="wb-track">{stages.map(stage => stageButton(stage,true))}</div>
    <div className="wb-legend">{stages.map(stage => stageButton(stage,false))}</div>
  </section>;
}
const sorts = [["default","默认顺序"], ["issues","待办优先"], ["count","人数从多到少"], ["name","公司名称"]];
const normalize = value => value.normalize("NFKC").replace(/\s/g, "").toUpperCase();
const pageSize = 12;

function BoardTools({ month, change }) {
  const ui = useText();
  function step(by) {
    const [year, m] = month.split("-").map(Number);
    change(new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7));
  }
  const [host, setHost] = useState(null);
  useLayoutEffect(() => setHost(document.getElementById("workbenchTools")), []);
  const returning = Office.getSnapshot().zoomParent === "home";
  const title = returning ? "返回数字员工办公室" : "进入数字员工办公室";
  const tools = <div className="wb-tools">
    <span>{ui("工资所属月")}</span>
    <div className="wb-month">
      <button aria-label={ui("上个月")} disabled={month <= "1900-01"} onClick={() => step(-1)}><Mark name="prev" /></button>
      <PeriodPicker month={month} change={change}/>
      <button aria-label={ui("下个月")} disabled={month >= "9999-12"} onClick={() => step(1)}><Mark name="next" /></button>
    </div>
    <button className="wb-secretary" aria-label={ui("阿岚，" + title)} title={ui(title)} onClick={Office.switchHome}>
      <img src={secretaryGreeting} alt=""/><span>{ui("阿岚")}</span><Mark name={returning ? "back" : "arrow"}/>
    </button>
  </div>;
  return host ? createPortal(tools, host) : null;
}

function Select({ options, label, icon, value, onChange }) {
  const ui = useText();
  const title = options.find(([id]) => id === value)?.[1];
  return <label className="wb-select" data-on={options[0][0] !== value} title={ui(label + " · " + title)}>
    <Mark name={icon}/><span>{ui(options[0][0] === value ? label : title)}</span>
    <select aria-label={ui(label)} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(([id, name]) => <option key={id} value={id}>{ui(name)}</option>)}
    </select>
  </label>;
}

function CompanyLabel({ row, cards, open }) {
  const ui = useText();
  const label = <button type="button" className="wb-company" title={ui(row.name)} onClick={open}>
    {!cards && <span className="wb-letter" aria-hidden="true">{Array.from(ui(row.name))[0]}</span>}
    <span><strong>{ui(row.name)}</strong><small>{ui(row.count ? row.count + " 人" : "—")}</small></span>
  </button>;
  if (!cards) return label;

  function preview() {
    const doc = Intake.files(row.code).find(file => file.sample);
    if (doc) openPreview(doc);
  }
  return <div className="wb-identity">
    <button type="button" className="wb-folder" disabled={!row.project}
      aria-label={ui(row.project ? "预览" + row.name + "原表" : row.name + "暂无当期原表")}
      aria-haspopup="dialog" onClick={preview}>
      <ClientFolder row={row}/>
    </button>
    {label}
  </div>;
}

function Progress({ row }) {
  const ui = useText();
  const progress = row.project?.prechecking || row.gate === "input" ? 1 : row.state === "done" ? 4 : row.project?.started ? row.project.role + 1 :
    row.first && row.state !== "idle" ? (row.owner === "小文" ? 1 : row.owner === "小财" ? 3 : 4) : 0;
  return <span className="wb-progress">
    <span>{ui(row.status)}</span>
    <span className="wb-steps" aria-hidden="true">
      {[0,1,2,3].map(i => <i key={i} data-active={i < progress} />)}
    </span>
  </span>;
}

function Client({ row, cards, month, checked, change, payroll, onDelete }) {
  const ui = useText();
  const account = useAccount();
  const custom = account.id === "sales" && /^X[0-9]+$/.test(row.code);
  const tasks = tasksFor(row, account);
  const task = tasks[0];
  const [more, setMore] = useState(false);
  const rules = row.ruleDraft?.stage === "review";
  const ruleAction = account.id === "manager" ? (tasks.find(t => t.section === "rules")?.action || "") :
    rules ? "查看规则" : row.ruleDraft?.stage === "returned" ? "修改规则" : row.versions.length || (custom && row.setup) ? "更改规则" :
    row.ruleDraft || (row.setup && !row.configured) ? "制定规则" : !row.configured ? "小文建档" : "";
  const setup = () => {
    if (rules || account.id==="manager") return Office.company(row.code,"rules",{submittedAt:row.ruleDraft?.submittedAt});
    const edit = row.versions.length && !row.ruleDraft;
    Office.setup(row.code,row.setup || row.versions.length ? 1 : 0,edit?"edit":undefined);
  };
  function open(event) {
    const selection = window.getSelection();
    if (event.detail && selection && !selection.isCollapsed && selection.containsNode(event.currentTarget, true)) return;
    Office.company(row.code, payroll ? "payroll" : undefined);
  }
  function openRow(event) {
    // The company name is the keyboard entry. Keep preview, actions and batch selection independent.
    if (event.defaultPrevented || event.target.closest("button,input,label,a,select,textarea")) return;
    open(event);
  }
  const deadline = dueState(row);
  const manage = account.id === "sales" && (custom || row.hasRecords);
  return <article className="wb-client" onClick={openRow} data-phase={row.state} data-alert={hasException(row)} data-code={row.code} data-selected={payroll && account.id === "sales" && checked}>
    {payroll && <input className="wb-check" type="checkbox" disabled={account.id !== "sales"} checked={account.id === "sales" && checked} aria-label={ui("选择" + row.name)} onChange={change} />}
    <CompanyLabel row={row} cards={cards} open={open}/>
    <div className="wb-rule" title={ui(row.rule)}>
      {cards && <small>{ui("规则 / 标准 / 员工")}</small>}
      <span data-complete={row.configured}>{row.payroll && !row.payroll.blocker && !row.ruleDraft ? "V" + row.payroll.version + " · " : ""}{ui(row.rule)}</span>
    </div>
    {cards && <span className="wb-config">{ui(row.configured ? "配置完整" : "待配置")}</span>}
    <div className="wb-stage">{cards && <small>{month}</small>}<Progress row={row}/></div>
    <div className="wb-task">
      {cards && <small>{ui("当月待处理")}</small>}
      <span title={ui(tasks.map(t => t.issue).join("、") || row.owner)}>
        {ui(cards && task && tasks.length + " 项 · ")}{ui(task?.issue || (cards ? "0 项" : row.state === "running" ? row.owner : "—"))}
      </span>
      {(deadline === "soon" || deadline === "overdue") &&
        <span className="wb-due" data-late={deadline === "overdue"}>
          {ui(deadline === "overdue" ? "已逾期" : "临近截止")} · {row.dueLabel} {row.dueDate}
        </span>}
    </div>
    {!payroll && <div className="wb-actions">
      <button type="button" className="wb-materials-link" onClick={() => Office.materials(row.code)}>
        <Icon name="folder"/>{ui("客户资料")}
      </button>
      {(ruleAction || manage) && <button type="button" className="mp-more"
        aria-label={ui("更多操作")} aria-expanded={more} onClick={()=>setMore(!more)}>•••</button>}
      {more && <div className="mp-secondary">
        {ruleAction && <button onClick={setup}>{ui(ruleAction)}</button>}
        {manage && <button className={row.hasRecords ? "" : "wb-delete"} onClick={() => onDelete(row)} aria-haspopup="dialog">{ui(row.hasRecords ? "停用" : "删除")}</button>}
      </div>}
    </div>}
  </article>;
}

function Todos({ rows, month }) {
  const ui = useText();
  const account = useAccount();
  const waiting = rows.flatMap(row => tasksFor(row, account)).sort((a,b)=>Number(b.section==="rules")-Number(a.section==="rules"));
  return <section className="wb-directory">
    <div className="wb-heading"><h1>{ui("待办中心")} <small>{waiting.length}</small></h1>
      <button className="wb-button" onClick={() => Office.board()}><Mark name="back"/>{ui("工作台")}</button>
    </div>
    {waiting.length === 0 && <div className="wb-empty glass"><Mark name="done"/>{month} {ui("暂无待处理问题")}</div>}
    {waiting.map(({row, section, owner, issue, detail, action}) =>
      <article className="wb-todo glass" key={row.code + section} data-code={row.code}>
        <div><CompanyLabel row={row} open={()=>Office.company(row.code,section)}/><small>{section==="rules"? "V"+(row.ruleDraft.version+1)+" · "+ui(row.ruleDraft.submittedBy || row.ruleDraft.reviewer) : month+" · "+ui(owner)}</small></div>
        <h2>{ui(issue)}</h2>
        <p>{section==="rules" && <>{ui(describeRules(row.ruleDraft))} · {row.ruleDraft.effectiveDate} {ui("起")}<br/></>}{ui(detail)}</p>
        <button className="wb-action" onClick={() => Office.company(row.code,section,{collaborate:true,submittedAt:row.ruleDraft?.submittedAt})}>
          {ui(action)}<Mark name="forward"/></button>
      </article>)}
  </section>;
}

const payrollFilters = filters.filter(([id]) => !["configured","setup"].includes(id));

function DirectoryHeading({ page, count, children }) {
  const ui = useText();
  const center = page === "clients" || page === "materials";
  return <div className={center ? "wb-heading center-heading" : "wb-heading"}>
    <h1>{ui(center ? "客户中心" : page === "board" ? "智能看板" : "薪资核算")}
      {page === "clients" && <small>{count}</small>}
    </h1>
    {center && <CenterTabs page={page}/>}
    {children}
  </div>;
}

function ActiveProjects({projects}) {
  const ui = useText();
  const active = projects.filter(row => row.project?.started && !row.project.archived && !row.project.groupId ||
    row.first && !["idle","done"].includes(row.state));
  if (!active.length && projects.some(row=>row.project?.groupId)) return null;
  return <section className="mp-summary glass">
    <div className="mp-line"><h2>{ui("当期项目")} <small>{active.length}</small></h2>
      <button onClick={Office.payroll}>{ui("薪资核算")} <Mark name="forward"/></button>
    </div>
    {active.slice(0,4).map(row => <button className="mp-project" key={row.code}
      onClick={() => Office.company(row.code, "payroll")}>
      <strong>{ui(row.name)}</strong><span>{ui(row.owner)}</span><span>{ui(row.status)}</span>
      <Mark name="forward"/>
    </button>)}
    {!active.length && <p>{ui("暂无进行中的项目")}</p>}
  </section>;
}

function Directory({ page, board, view, update, onStart, onCreate, onBatch }) {
  const ui = useText();
  const dashboard = page === "board";
  const sales = useAccount().id === "sales";
  const [removing, setRemoving] = useState(null);
  const [retired, showRetired] = useState(false);
  useLayoutEffect(() => { if (!sales) setRemoving(null); }, [sales]);
  const payroll = page === "payroll";
  const { month } = board;
  const projects = board.rows.filter(row => row.project || row.first);
  const groupId = payroll && projects.find(row=>row.project?.groupId)?.project.groupId;
  const rows = payroll ? projects.filter(row=>!groupId || row.project?.groupId !== groupId) : board.rows;
  const options = payroll ? payrollFilters : filters;
  const toolbar = useRef(null);
  const {query, filter, sort, cards, selected, offset} = view;
  const match = options.find(([id]) => id === filter)?.[2] || options[0][2];
  const term = normalize(query);
  const visible = rows.filter(row => match(row) && (normalize(row.name).includes(term) || normalize(ui(row.name)).includes(term) || normalize(row.code).includes(term)));
  if (filter === "due" && sort === "default") visible.sort((a,b) => a.dueDate.localeCompare(b.dueDate));
  if (sort === "issues") visible.sort((a,b) => Number(!!b.issue) - Number(!!a.issue));
  if (sort === "count") visible.sort((a,b) => b.count - a.count);
  if (sort === "name") visible.sort((a,b) => a.name.localeCompare(b.name,"zh-CN",{numeric:true}));
  const start = Math.min(offset, Math.max(0, Math.floor((visible.length-1)/pageSize)*pageSize));
  const shown = visible.slice(start, start+pageSize);
  const all = visible.length > 0 && visible.every(r => selected.includes(r.code));
  const change = (patch) => update({ offset: 0, selected: [], ...patch });
  const select = codes => update({ selected: codes });
  function goToPage(offset) {
    update({ offset });
    toolbar.current?.scrollIntoView({ block:"start" });
  }
  function pick(id, scroll = true) {
    if (dashboard) {
      if (!scroll) return;
      showClients(id);
      return;
    }
    change({ filter:filter === id ? "all" : id, query:"", sort:"default" });
    if (scroll && toolbar.current.getBoundingClientRect().top > window.innerHeight - 225)
      toolbar.current.scrollIntoView({block:"start"});
  }
  const projectsInView = visible.filter(r => r.project);
  const chooseAll = () => select(all ? [] : visible.map(row => row.code));
  if (payroll && groupId && !rows.length) return <section className="wb-directory"><DirectoryHeading page={page}/><BatchQueue board={board}/></section>;
  if (payroll && !rows.length) return <section className="wb-directory">
    <div className="wb-heading"><h1>{ui("薪资核算")}</h1></div>
    <div className="wb-empty glass">
      {month} {ui("暂无算薪项目")}
      <button className="wb-button" onClick={() => board.setMonth(DEMO_MONTH)}>{ui("查看 2026 年 8 月")}</button>
    </div>
  </section>;
  if (dashboard) return <section className="wb-directory">
    <DirectoryHeading page={page}/>
    <div className="wb-dashboard">
      <RuleInbox rows={rows}/>
      <Metrics rows={rows} month={month} pick={pick}/>
      <BatchQueue board={board} compact/>
      <div className="wb-stats">
        <MonthlyProgress rows={projects} filter="all" pick={pick}/>
        <Achievements rows={rows} month={month}/>
      </div>
      <MonthlyUpdates rows={rows} key={month}/>
      <Decisions rows={rows} month={month}/>
      <ActiveProjects projects={projects}/>
    </div>
  </section>;
  return <section className="wb-directory" data-directory={page}>
    <DirectoryHeading page={page} count={visible.length}>
      {sales && <div className="bq-start">
        {payroll && !selected.length && projectsInView.length > 1 && projectsInView.some(row => row.canStart) &&
          <button type="button" className="wb-button wb-primary"
            onClick={() => onBatch(projectsInView.map(row => row.code))}><Mark name="sum"/>{ui("批量算薪")}</button>}
        {!payroll && <button className="wb-button wb-primary" onClick={onCreate}><Mark name="plus"/>{ui("创建公司")}</button>}
      </div>}
    </DirectoryHeading>
    {retired && <InactiveList board={board} close={()=>showRetired(false)}/>}
    {sales && removing && <DeleteCompany row={removing} onClose={() => setRemoving(null)} onDeleted={() => {
      const remaining = selected.filter(code => code !== removing.code);
      update({ selected:remaining, offset:shown.length === 1 ? Math.max(0, start - pageSize) : start });
      setRemoving(null);
    }}/>}
    {payroll && <BatchQueue board={board}/>}
    {payroll && !groupId && <MonthlyProgress rows={projects} filter={filter} pick={pick}/>}
    <div id="wb-clients" ref={toolbar} className="wb-bar">
      {payroll && <h2>{ui("当期项目")} <small>{visible.length}</small></h2>}
      {filter !== "all" && <button className="wb-chip" onClick={() => change({ filter:"all" })}>
        {ui(filters.find(([id]) => id === filter)?.[1])}<Mark name="close"/>
      </button>}
      <div className="wb-controls">
        {page==="clients" && board.inactive.length>0 && <button className="wb-button" onClick={()=>showRetired(true)}>{ui("已停用")} · {board.inactive.length}</button>}
        <label className="wb-query"><Mark name="search"/><input type="search" placeholder={ui("搜索公司名称")} aria-label={ui("搜索公司名称")}
          value={query} onChange={e => change({query:e.target.value})}/></label>
        <Select options={options} value={filter} label="筛选" icon="filter" onChange={filter => change({filter})}/>
        <Select options={sorts} value={sort} label="排序" icon="sort" onChange={sort => change({sort})}/>
        <div className="wb-switch">
          <button aria-label={ui("列表视图")} title={ui("列表视图")} aria-pressed={!cards} onClick={() => update({cards:false})}><Mark name="rows"/></button>
          <button aria-label={ui("卡片视图")} title={ui("卡片视图")} aria-pressed={cards} onClick={() => update({cards:true})}><Mark name="grid"/></button>
        </div>
      </div>
    </div>
    {shown.length === 0 ? <div className="wb-empty glass">
      {filter === "due" && !rows.some(r => r.dueDate) ? "本月未设置截止日期" : "没有符合条件的客户"}
      <button className="wb-button" onClick={() => change({ filter:"all", query:"" })}>{ui("清除筛选")}</button></div> :
      <>
        <div className={cards ? "wb-cardset" : "wb-list glass"}>
          {!cards && <div className="wb-columns">
            {payroll && <input className="wb-check" type="checkbox" aria-label={ui("全选筛选结果")} disabled={!sales} checked={sales && all}
              ref={el => {if (el) el.indeterminate = sales && !!selected.length && !all;}} onChange={chooseAll}/>}
            <span>{ui("客户公司")}</span><span>{ui("当期规则")}</span><span>{ui("算薪进度")}</span><span>{ui("需要我做什么")}</span>{!payroll && <span>{ui("操作")}</span>}
          </div>}
          {shown.map(row => <Client key={row.code} row={row} cards={cards} month={month} payroll={payroll} onDelete={setRemoving} checked={selected.includes(row.code)}
            change={() => select(selected.includes(row.code) ? selected.filter(id => id !== row.code) : selected.concat(row.code))} />)}
        </div>
        <div className="wb-footer">
          {sales && payroll && cards && <button onClick={chooseAll}>{ui(all ? "取消全选" : "全选")}</button>}
          {sales && payroll && selected.length > 0 && <span>{ui("已选")} {selected.length} {ui("家")}</span>}
          {visible.length > pageSize && <div className="wb-pages">
            <button disabled={!start} onClick={() => goToPage(start-pageSize)} aria-label={ui("上一页")}><Mark name="prev"/></button>
            {start/pageSize+1} / {Math.ceil(visible.length/pageSize)}
            <button disabled={start+pageSize>=visible.length} onClick={() => goToPage(start+pageSize)} aria-label={ui("下一页")}><Mark name="next"/></button>
          </div>}
          {sales && payroll && selected.length>0 && <button className="wb-button wb-primary" onClick={() => onStart(selected)}>
            <Mark name="sum"/>{ui(selected.length > 1 ? "批量算薪" : "发起算薪")}</button>}
        </div>
      </>}
  </section>;
}

function Modal({ title, onClose, children }) {
  const ui = useText();
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="wb-modal" onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={e => { if (e.target === ref.current) onClose(); }} aria-label={ui(title)}>
    <div>
      <header><h2>{ui(title)}</h2><button aria-label={ui("关闭")} onClick={onClose}><Mark name="close"/></button></header>
      {children}
    </div>
  </dialog>;
}

function InactiveList({board,close}) {
  const ui = useText();
  const [query, search] = useState("");
  const rows = board.inactive.filter(row=>normalize(row.name+row.code).includes(normalize(query)));
  function inspect(row) {
    const latest = row.history[0];
    if (latest) board.setMonth(latest.month);
    close();
    Office.company(row.code,latest ? "payroll" : "rules");
  }
  return <Modal title="已停用" onClose={close}>
    <input type="search" aria-label={ui("搜索公司名称")} placeholder={ui("搜索公司名称")} value={query} onChange={e=>search(e.target.value)}/>
    <ul>{rows.map(row=><li key={row.code}><span>{ui(row.name)}</span>
      <button className="wb-action" onClick={()=>inspect(row)}>{ui("查阅记录")}<Mark name="forward"/></button>
    </li>)}</ul>
    {!rows.length && <p className="co-note">{ui("没有符合条件的客户")}</p>}
  </Modal>;
}

function DeleteCompany({ row, onClose, onDeleted }) {
  const ui = useText();
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const disable = row.hasRecords;
  async function remove() {
    if (!disable && confirmation !== row.name) return;
    try {
      if (disable) await disableCompany(row.code);
      else await deleteCompany(row.code);
      onDeleted();
    } catch (err) { setError(err.message); }
  }
  return <Modal title={disable ? "停用客户" : "删除客户公司"} onClose={onClose}>
    <p className="wb-delete-name">{ui(disable ? "确认停用「" : "确认删除「")}{ui(row.name)}」？</p>
    <p className="wb-delete-impact">{ui(disable ? "停用后移出工作台，历史记录仍可查阅。" : "公司资料、规则草稿与历史版本、交接记录及交付设置将一并删除，无法恢复。")}</p>
    {!disable && <input value={confirmation} onChange={e=>setConfirmation(e.target.value)} aria-label={ui("输入公司名称确认")} placeholder={ui("输入公司名称确认")}/>}
    {error && <p role="alert">{ui(error)}</p>}
    <footer>
      <button className="wb-button" onClick={onClose}>{ui("取消")}</button>
      <button className={disable ? "wb-button wb-primary" : "wb-button wb-delete"} disabled={!disable && confirmation !== row.name} onClick={remove}>{ui(disable ? "确认停用" : "确认删除")}</button>
    </footer>
  </Modal>;
}

function Batch({ month, rows, selected, onClose, submit }) {
  const ui = useText();
  const companies = rows.filter(r => selected.includes(r.code));
  const sales = useAccount().id === "sales";
  const [checked, setChecked] = useState(selected);
  const ready = companies.filter(r => r.canStart && checked.includes(r.code));
  const count = ready.reduce((n,r) => n+r.count, 0);
  const skipped = companies.some(r => r.project?.started);
  const all = companies.every(r => !r.canStart || checked.includes(r.code));
  return <Modal title={ui("确认算薪范围")} onClose={onClose}>
    <p aria-live="polite">{month}　{ui("已选")} {ready.length} {ui("家 ·")} {count} {ui("人")}</p>
    <ul className="bq-scope">
      {companies.map(r => <li key={r.code}><label>
        <input type="checkbox" disabled={!r.canStart} className="wb-check" checked={r.canStart && checked.includes(r.code)}
          onChange={event => setChecked(event.target.checked ? [...checked,r.code] : checked.filter(code => code !== r.code))}/>
        {ui(r.name)}
        <small>{ui(r.canStart ? r.count + " 人 · " + r.rule : "跳过 · " + (!r.project ? (r.first?.stage && r.first.stage !== "idle" ? r.status : r.configured ? "请进入公司导入当期资料" : "待配置") : r.status))}</small>
      </label></li>)}
    </ul>
    {skipped && <small>{ui("已发起的公司保留原进度，可在薪资核算中继续。")}</small>}
    <footer>
      {companies.some(r => r.canStart) && <button style={{marginRight:"auto"}} onClick={() => setChecked(all ? [] : selected)}>{ui(all ? "取消全选" : "全选")}</button>}
      <button className="wb-button" onClick={onClose}>{ui("取消")}</button>
      <button className="wb-button wb-primary" disabled={!sales || !ready.length} onClick={() => submit(ready.map(r => r.code))}>{ui("确认发起")}</button></footer>
  </Modal>;
}

export default function Workbench({ page, code }) {
  const board = useBoard();
  const { rows, month } = board;
  const current = rows.find(r => r.code === code) || board.inactive.find(r=>r.code===code);
  const [view, setView] = useState(() => readView(page, month));
  const [batch, setBatch] = useState(page === "payroll" && view.reviewScope ? view.selected : null);
  useLayoutEffect(() => {
    if (view.reviewScope) update({reviewScope:false});
  }, [view.reviewScope]);
  function update(patch) {
    const next = { ...view, ...patch };
    saveView({ ...next, month }, page);
    setView(next);
  }
  async function onStart(codes) {
    if (!Array.isArray(codes)) codes = [codes || code];
    const selected = rows.filter(row => codes.includes(row.code));
    if (selected.length === 1 && selected[0].canStart) {
      const [started] = await board.start(codes);
      if (started) {
        update({ selected: [] });
        if (page !== "company") Office.company(started, "payroll",{collaborate:true});
      }
    } else setBatch(codes);
  }
  function create() {
    update({ ...initial, cards:view.cards });
    Office.setup();
  }
  return <div className="wb">
    <BoardTools month={month} change={value => {
      update({ selected: [], offset: 0 });
      board.setMonth(value);
    }}/>
    <div className="wb-mid">
      {page === "company" && current ? <Company row={current} board={board} onStart={onStart}/>
        : page === "materials" ? <section className="wb-directory">
          <DirectoryHeading page={page}/>
          <Materials board={board}/>
        </section>
        : page === "todos" ? <Todos rows={rows} month={month}/>
        : <Directory page={page} board={board} view={view} update={update} onStart={onStart} onBatch={setBatch} onCreate={create}/>}
    </div>
    {batch && <Batch month={month} rows={rows} selected={batch} onClose={() => setBatch(null)}
      submit={async codes => {
        const started = await board.start(codes);
        update({ selected: [] });
        setBatch(null);
        if (started.length === 1) Office.company(started[0], "payroll",{collaborate:true});
        else if (started.length && page !== "payroll") Office.payroll();
      }}/>}
  </div>;
}
