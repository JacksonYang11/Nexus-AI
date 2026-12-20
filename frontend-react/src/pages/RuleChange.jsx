import { dataset } from "../localData.js";
import { useText } from "./Appearance.jsx";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { Docs, IntakeData } from "../runtime.js";
import { month } from "../boardState.js";
import Icon from "../Icon.jsx";
import { planFields } from "./RuleReview.jsx";
import { readChange, mergeClause, replaceRate, nightClause, nightMaterial, ruleRows } from "./rule-parse.js";
import "../styles/rule-change.css";

export const RuleIntake = createContext(null);

async function extract(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error("规则文件请控制在 5 MB 以内。");
  let rows;
  if (/\.(?:xlsx?|csv|tsv)$/i.test(file.name)) {
    const doc = await IntakeData.read(file);
    rows = doc.sheets.flatMap(sheet => ruleRows(sheet.name, IntakeData.previewRows(sheet)));
  } else {
    const input = await IntakeData.readRuleText(file);
    rows = input.split(/\r?\n/).map((text,i) => ({text:text.trim(),place:"第 " + (i+1) + " " + (/\.docx$/i.test(file.name) ? "段" : "行")})).filter(r => r.text);
  }
  const text = rows.map(r => r.text).join("\n");
  if (!text || text.includes("\0")) throw new Error("没有读到条款，请检查原文。");
  if (text.length > 30000) throw new Error("文件超过 3 万字，请只保留薪资条款。");
  return {name:file.name, rows, text};
}

const sample = dataset.examples.night;
export default function RuleChange(props) {
  return <ChangeInput {...props} key={props.row.code + ":" + (props.initial?.at || props.initial?.mode || "")}/>;
}

function ChangeInput({row, initial, onPrepare}) {
  const ui = useText();
  const latest = row.versions.at(-1);
  const base = latest?.summary || (latest && Docs.list(row.code).length ?
    Docs.data(row.code, "rules").rows.map(r => r.join("　")).join("\n") : "");
  const [mode, choose] = useState(initial?.mode || (latest || initial?.text ? "spoken" : "file"));
  const [message, say] = useState(initial?.text || "");
  const [doc, setDoc] = useState(null);
  const [loading, busy] = useState(false);
  const [dragging, drag] = useState(false);
  const [error, fail] = useState("");
  const [edits, edit] = useState({});
  const picker = useRef(null);
  const report = useContext(RuleIntake);
  useLayoutEffect(() => {
    if (!report) return;
    report(loading ? "reading" : "editing");
    return () => report("");
  },[report,loading]);
  const file = mode === "file";
  const input = (file ? doc?.text || "" : message).trim();
  const parsed = readChange(input, base, month, file);
  if (file && doc) {
    const rates = doc.rows.filter(r => r.newRate !== undefined);
    if (rates.length) parsed.rate = rates.length === 1 ? rates[0].newRate : "";
  }
  const {kind, index, rate, effectiveDate, scope, lines} = {...parsed, ...edits};
  const original = lines[index] || "";
  const night = kind === "part" && nightClause.test(original);
  const formula = night && replaceRate(original, rate);
  const revised = edits.revised ?? (kind === "full" ? input : formula || "");
  const summary = kind === "full" ? revised.trim() : mergeClause(lines,index,revised);
  const changed = summary && summary !== base;
  const missing = [
    !kind && "局部调整还是整套替换",
    kind === "part" && index < 0 && "要改哪一条",
    night && !formula && !edits.revised && "每班发多少元",
    !effectiveDate && "从哪一天起生效", !scope.trim() && "适用哪些人",
  ].filter(Boolean);
  const wrongCompany = [...input.matchAll(/([ABC])\s*(?:公司|单位)/gi)].some(m => m[1].toUpperCase() !== row.code);
  const version = latest && "V" + latest.version;
  const rowRef = file && doc && doc.rows.find(r => r.newRate || /(?:调整为|改为|每班|调至).{0,6}\d+\s*元/.test(r.text));
  const source = (file ? "小文提取 · " + doc?.name + (rowRef ? " · " + rowRef.place : "") :
    initial?.origin || "小规对话") + (version ? " · 基于 " + version : "");
  function reset() {
    edit({});
    fail("");
  }
  function patch(next) { edit({...edits, ...next}); }
  async function read(file) {
    if (!file || loading) return;
    reset();
    busy(true);
    setDoc(null);
    try {
      const [result] = await Promise.all([extract(file), new Promise(done => setTimeout(done,1020))]);
      setDoc(result);
    } catch (err) { fail(err.message); }
    finally { busy(false); }
  }
  function prepare() {
    if (wrongCompany || !changed || missing.length) return;
    const evidence = file ? doc.rows.map(r => doc.name + " · " + r.place + "　" + r.text)
      : (initial?.text || input).split("\n补充答复　").map((text,i) =>
        (i ? "补充答复" : initial?.origin || "小规对话") + "　" + text);
    if (!file && initial?.text && input !== initial.text) evidence.push("更正说明　" + input);
    if (version) evidence.push(version + (kind === "full" ? " · 整套替换" : " · 局部调整 · " + (original || "新增条款")));
    if (Object.keys(edits).length) evidence.push("补充确认　" + effectiveDate + " 起，" + scope + "。" + (kind === "part" ? revised : "整套替换。"));
    const materials = [...planFields(latest, row).materials];
    if (nightClause.test(summary) && !materials.some(s => /考勤/.test(s) && /夜班/.test(s))) materials.push(nightMaterial);
    onPrepare({source, summary, details:{scope:scope.trim(),effectiveDate,materials,evidence}});
  }
  return <div className="rc-change">
    <div className="co-line">
      <nav className="co-tabs" aria-label={ui("规则来源")}>
        <button aria-pressed={!file} disabled={loading} onClick={() => {choose("spoken"); reset();}}>{ui("口头说明")}</button>
        <button aria-pressed={file} disabled={loading} onClick={() => {choose("file"); reset();}}>{ui("导入规则文件")}</button>
      </nav>
      <span className="co-meta">{ui(row.name)}{ui(version && " · 基于 " + version)}</span>
    </div>
    {!file ? <>
      <textarea aria-label={ui("口头说明")} value={message} maxLength={3000}
        placeholder={ui(row.code === "A" ? sample : "告诉小规要变更的条款、新标准、适用人员和生效日。")}
        onChange={e => {say(e.target.value);reset();}}/>
      {!message && row.code === "A" && <button className="co-link" onClick={() => {say(sample);reset();}}>{ui("填入夜餐补助调整建议")} <Icon name="arrow"/></button>}
    </> : <>
      <input hidden type="file" ref={picker} accept=".docx,.txt,.md,.csv,.tsv,.xlsx,.xls"
        onChange={e => {read(e.target.files[0]);e.target.value="";}}/>
      {loading ? <div className="co-scanning" role="status">{ui("小文正在提取条款与出处…")}</div> :
        doc ? <div className="co-line"><details><summary>{ui(doc.name)} · {doc.rows.length} {ui("行原文")}</summary>
          <ol>{doc.rows.map((entry,i) => <li key={i}><small>{entry.place}</small>{ui(entry.text)}</li>)}</ol>
        </details><button className="co-link" onClick={() => picker.current.click()}>{ui("重新选择")}</button></div> :
        <button className="co-drop" data-active={dragging} onClick={() => picker.current.click()}
          onDragOver={e => {e.preventDefault();drag(true);}} onDragLeave={() => drag(false)}
          onDrop={e => {e.preventDefault();drag(false);read(e.dataTransfer.files[0]);}}>
          <Icon name="folder"/><b>{ui("拖入制度、通知或标准表")}</b><span>{ui("DOCX · TXT · MD · CSV · TSV · XLSX · XLS　/　5 MB 以内")}</span>
        </button>}
    </>}
    {error && <p role="alert">{ui(error)}</p>}
    {wrongCompany ? <p role="alert">{ui("原文中的公司与")}{ui(row.name)}{ui("不一致，请切换公司或核实来源。")}</p> : input && <>
      <p role="status" className="rc-prompt">{ui("小规")}　{ui(missing.length ? "请确认" + missing.join("、") + "。" :
        kind === "full" ? (base ? "新版将替换整套规则，请确认旧版未保留的条款是否停用。" : "请核对第一版条款，确认后可生成草稿。") :
        "本次只改一条，其余 " + (lines.length - (original ? 1 : 0)) + " 条沿用 " + version + "。")}</p>
      {base && <div className="co-actions">
        {["part","full"].map((item,i) => <button key={item} className="co-btn" aria-pressed={kind === item}
          onClick={() => patch({kind:item,revised:undefined})}>{ui(["局部调整","整套替换"][i])}</button>)}
      </div>}
      {kind === "part" && <label>{ui("原条款")}<select aria-label={ui("选择原条款")} value={index}
        onChange={e => patch({index:Number(e.target.value),revised:undefined})}>
        <option value="-1" disabled>{ui("请选择要改的条款")}</option>
        {lines.map((line,i) => <option key={i} value={i}>{line}</option>)}
        <option value={lines.length}>{ui("新增一条")}</option>
      </select></label>}
      <div className="rc-fields">
        {night && <label>{ui("每班标准（元）")}<input inputMode="decimal" value={rate} placeholder={ui("请输入新单价")}
          onChange={e => patch({rate:e.target.value,revised:undefined})}/></label>}
        <label>{ui("生效日期")}<input type="date" min="1900-01-01" max="9999-12-31" value={effectiveDate}
          onChange={e => patch({effectiveDate:e.target.value})}/></label>
        <label>{ui("适用人员")}<input placeholder={ui("请确认适用人员")} value={scope} maxLength={240}
          onChange={e => patch({scope:e.target.value})}/></label>
      </div>
      {kind === "part" && index >= 0 && formula && <p className="rc-result">{ui("调整后")}　{formula}</p>}
      {((kind === "part" && index >= 0 && !formula && (!night || rate)) || kind === "full") &&
        <label>{ui(kind === "full" ? "新版全文" : "新条款")}<textarea value={revised} maxLength={30000}
          placeholder={ui("请根据来源填写完整的新条款")} onChange={e => patch({revised:e.target.value})}/></label>}
      <div className="co-line">
        <span className="co-meta">{ui(summary === base && base ? "与原版相同，请核实调整内容。" : night ? "请核对每班补助金额和适用人员。" : "请按原文核对条款和适用范围。")}</span>
        <button className="co-btn primary" disabled={!!missing.length || !changed} onClick={prepare}>{ui("生成规则草稿")}</button>
      </div>
    </>}
  </div>;
}
