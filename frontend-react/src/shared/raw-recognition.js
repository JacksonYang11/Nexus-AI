import { RawAData, originalAddress, originalIssueValue } from "./raw-a-data.js";
import { icon, reduced, safe } from "./ui.js";

const t = (zh,en) => document.documentElement.lang === "en" ? en : zh;
const {proofs, sheets, base, issues} = RawAData;
const documents = [...sheets,...proofs,...base];
const attendance = proofs.find(item=>item.target==="attendance");
const differences = attendance.comparisons.filter(item=>item.status==="diff");

export function intakeHeader(code) {
  return `<header>
    <div><h2>上传资料</h2><small>${safe(code)} 公司　/　小文</small></div>
    <ol><li>选文件</li><li>识别</li><li>结果</li></ol>
    <button type="button" aria-label="关闭上传资料" data-wizard="close">${icon("close")}</button>
  </header>`;
}

export function intakeStep(wizard,step,title) {
  wizard.dataset.step = step;
  wizard.querySelector("h2").textContent = title;
  const index = step==="pick" ? 0 : step==="load" || step==="read" ? 1 : 2;
  wizard.querySelectorAll("header ol li").forEach((el,i)=>
    el.setAttribute("aria-current",i===index?"step":"false"));
}

// For an image the source coordinates differ from the monthly sheet's.
// Use the original row/column references, including the transcribed proofs.
function originalTable(doc,cell) {
  const image = doc===attendance;
  const cells = new Map(differences.map(item=>[image?item.position:item.cell,item]));
  const isAttendance = image || doc.key==="attendance";
  const col = i => originalAddress(doc,0,i).replace(/\d+$/, "");
  const title = doc.headers.map((value,i)=>`<th scope="col">${col(i)} · ${safe(value)}</th>`).join("");
  const rows = doc.rows.map((row,i)=>{
    const line = doc.lineNumbers?.[i] ?? i+1;
    return `<tr><th scope="row">${line}</th>${row.map((value,j)=>{
      const address = originalAddress(doc,i,j);
      const diff = isAttendance && cells.get(address);
      const note = diff ? (image?t("月度表","Worksheet"):t("影像","Image"))+" · "+(image?diff.expected:diff.value) : address;
      return `<td data-cell="${address}" title="${safe(note)}"${address===cell?' aria-current="true"':""}${diff?' data-diff':""}>${safe(value==null || value==="" ? "—" : value).replace("跨期补扣模拟；","跨期补扣，")}</td>`;
    }).join("")}</tr>`;
  }).join("");
  return `<table><thead><tr><th>#</th>${title}</tr></thead><tbody>${rows}</tbody></table>`;
}

let current;
function open(options={}) {
  current?.close();
  const {host,onScanned} = options;
  // When opened inside the upload picker, only replace its content. A review
  // with an existing host shares that host, never stacking another dialog.
  const picker = !host && document.querySelector("#intakeDialog[open] #intakePick:not([hidden])");
  const wizard = picker ? picker.parentElement : document.createElement(host?"section":"dialog");
  const previous = document.activeElement;
  const events = new AbortController();
  const listen = (el,type,fn) => el.addEventListener(type,fn,{signal:events.signal});
  if (picker) picker.hidden = true;
  else {
    wizard.id = "intakeOriginal";
    wizard.innerHTML = intakeHeader("A");
    wizard.setAttribute("aria-label",t("A 公司原始资料","Original records for A Company"));
    (host || document.body).append(wizard);
    listen(wizard.querySelector("[data-wizard=close]"),"click",close);
    listen(wizard,"cancel",event=>{event.preventDefault();close();});
  }
  wizard.dataset.original = "";
  const content = document.createElement("section");
  content.className = "iw-original";
  content.tabIndex = -1;
  wizard.append(content);
  let timer;
  function close() {
    if (events.signal.aborted) return;
    events.abort();
    clearTimeout(timer);
    current = null;
    content.remove();
    delete wizard.dataset.original;
    if (picker) {
      picker.hidden = false;
      intakeStep(wizard,"pick","上传资料");
    } else {
      if (!host) wizard.close();
      wizard.remove();
    }
    options.onClose?.();
    if (previous?.isConnected) previous.focus({preventScroll:true});
  }
  current = {wizard,close};
  listen(wizard,"close",close);
  listen(window,"nexus:account",close);
  listen(window,"office:period",close);
  if (host) listen(wizard,"keydown",event=>{
    if (event.key==="Escape") {event.stopPropagation();event.preventDefault();close();}
  });
  const button = (action,label) => `<button type="button" data-wizard="${action}">${label}</button>`;
  function scan() {
    options.onScan?.();
    intakeStep(wizard,"read",t("正在识别","Reading records"));
    const steps = [t("读取原始影像","Reading source images"),t("匹配员工编号","Matching employees"),t("比对月度表","Comparing worksheets")];
    let index = 0;
    content.innerHTML = `<div class="iw-scan" role="status">
      <div aria-hidden="true">${icon("list")}</div>
      <strong></strong><small>${proofs.length} ${t("张影像","images")} · ${sheets.length} ${t("张月度表","worksheets")}</small>
    </div>`;
    const thought = content.querySelector("strong");
    function next() {
      if (index===steps.length) {
        results();
        options.onComplete?.();
        return;
      }
      thought.textContent = steps[index++];
      timer = setTimeout(next, reduced.matches ? 250 : 960);
    }
    next();
  }
  function preview(key,cell) {
    const doc = documents.find(item=>item.key===key);
    if (!doc) return;
    content.querySelector("select").value = key;
    const table = content.querySelector(".iw-sheet");
    table.hidden = false;
    table.innerHTML = originalTable(doc,cell);
    table.scrollLeft = table.scrollTop = 0;
    table.querySelector('[aria-current=true]')?.scrollIntoView({block:"center",inline:"center"});
  }
  function results() {
    intakeStep(wizard,"result",t("识别结果","Recognition results"));
    const labels = {
      shifts:t("考勤标记不同","Different shifts"),
      prior:t("跨期餐费待核对","Meal period to verify"),
      staff:t("员工编号待确认","Missing employee IDs"),
    };
    const amounts = {
      shifts:differences.length+t(" 格"," cells"),
      prior:"¥"+originalIssueValue(issues.find(issue=>issue.key==="prior")),
      staff:base.find(d=>d.key==="staff").rows.filter(row=>!row[0]).length+t(" 人"," people"),
    };
    content.innerHTML = `<div class="iw-compare">
      <p role="status">${t("已比对","Compared")} ${proofs.length} ${t("张影像","images")} · ${sheets.length} ${t("张月度表","worksheets")}<small>${RawAData.period}</small></p>
      ${issues.map(item=>`<button type="button" data-original-cell="${item.cell}">
        <span>${labels[item.key]}</span><b>${amounts[item.key]}</b><small>${item.cell}</small>${icon("arrow")}</button>`).join("")}
      <select aria-label="${t("查看原表","View source")}">
        <option value="">${t("查看原表","View source")}</option>
        ${documents.map(doc=>`<option value="${doc.key}">${safe(doc.source)}</option>`).join("")}
      </select>
      <div class="iw-sheet" tabindex="0" hidden></div>
    </div><div class="iw-actions">
      ${picker?button("original-back",t("返回选文件","Choose files")):""}
      ${!options.key && !options.issueCell && !options.focusCell && !options.tableCell ? button("original-retry",t("重新识别","Scan again")):""}
      ${button("original-done",onScanned?t("核对考勤差异","Review differences"):t("完成","Done"))}
    </div>`;
    const select = content.querySelector("select");
    select.onchange = () => {
      if (select.value) preview(select.value);
      else content.querySelector(".iw-sheet").hidden = true;
    };
    const issue = issues.find(item=>item.cell===options.issueCell);
    const photo = attendance.comparisons.find(item=>item.cell===options.focusCell);
    if (photo) preview(attendance.key,photo.position);
    else if (issue) preview(issue.target,issue.cell);
    else if (options.key) preview(options.key,options.tableCell);
  }
  content.onclick = event => {
    const el = event.target.closest("button");
    if (!el) return;
    const issue = issues.find(item=>item.cell===el.dataset.originalCell);
    if (issue) return preview(issue.target,issue.cell);
    if (el.dataset.wizard==="original-retry") return scan();
    if (el.dataset.wizard==="original-back") return close();
    if (el.dataset.wizard==="original-done") {
      close();
      if (picker) wizard.querySelector("[data-wizard=close]").click();
      onScanned?.();
    }
  };
  if (!host && !picker) wizard.showModal();
  if (options.results || options.key || options.focusCell || options.issueCell || options.tableCell) results();
  else scan();
  content.focus({preventScroll:true});
  return true;
}

export const RawRecognition = {open,close(wizard) {
  if (!wizard || current?.wizard===wizard) current?.close();
}};
