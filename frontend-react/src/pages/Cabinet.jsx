import { useBoard } from "../board.js";
import { visibleDocuments } from "../materials.js";
import { tabStore } from "../dataStore.js";
import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../Icon.jsx";
import { openPreview } from "../shared/file-preview.jsx";
import { Docs, Intake, Office, RawRecognition, money, roles } from "../runtime.js";

const store = "nexus:cabinet:v1";
const symbols = {
  attendance: "calendar", salary: "sum", review: "check", meals: "compare",
  onsite: "person", deductions: "compare", rooms: "work",
};

function savedDocuments() {
  try { return JSON.parse(tabStore.getItem(store)) || {}; }
  catch { return {}; }
}

function normalize(text) {
  return text.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function placeMenu(menu, toggle) {
  const anchor = toggle.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
  const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
  const size = Math.min(width - 24, Math.max(296, anchor.width));
  const below = top + height - anchor.bottom - 18, above = anchor.top - top - 18;
  const upwards = below < 230 && above > below;
  menu.style.width = size + "px";
  menu.style.maxHeight = Math.min(390, Math.max(140, upwards ? above : below)) + "px";
  menu.style.left = Math.min(left + width - size - 12, Math.max(left + 12, anchor.left)) + "px";
  const y = upwards ? anchor.top - 6 - menu.offsetHeight : anchor.bottom + 6;
  menu.style.top = Math.max(top + 8, Math.min(top + height - menu.offsetHeight - 8, y)) + "px";
}

export function CompanyPicker({ code, onChoose, rows }) {
  const ui = useText();
  const toggle = useRef(null), menu = useRef(null), input = useRef(null), list = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(null);
  const options = useMemo(() => rows
    ? [{ code: "", name: "全部公司" }, ...rows]
    : Object.values(Office.projects), [rows]);
  const name = options.find(p => p.code === code)?.name || code;
  const companies = useMemo(() => !open ? [] : options.map(({code:id, name}) => {
    const label = normalize(name), key = normalize(id);
    return { id, name, showCode: !!id && label !== key && label !== key + "公司", index: label + "\n" + key + "\n" + normalize(ui(name)) };
  }), [open,options,ui]);
  const needle = normalize(query);
  const matches = companies.filter(p => p.index.includes(needle));
  const selected = matches.findIndex(p => p.id === code);
  const active = cursor ?? (needle ? 0 : Math.max(0, selected));

  useLayoutEffect(() => {
    if (!open) return;
    const node = menu.current;
    const controller = new AbortController();
    const { signal } = controller;
    const reposition = () => placeMenu(node, toggle.current);
    function outside(e) {
      if (!node.contains(e.target) && !toggle.current.contains(e.target)) setOpen(false);
    }
    node.showPopover?.();
    input.current.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, { capture: true, signal });
    document.addEventListener("focusin", outside, { signal });
    for (const target of [window, window.visualViewport]) {
      target?.addEventListener("resize", reposition, { signal, passive: true });
      target?.addEventListener("scroll", reposition, { signal, passive: true });
    }
    return () => {
      controller.abort();
      node.hidePopover?.();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    placeMenu(menu.current, toggle.current);
    list.current.scrollTop = 0;
  }, [open, query]);
  useLayoutEffect(() => {
    const box = list.current;
    const item = box.children[active];
    if (!item) return;
    const y = item.offsetTop;
    if (y < box.scrollTop) box.scrollTop = y;
    else if (y + item.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = y + item.offsetHeight - box.clientHeight;
  }, [active, query, open]);

  function show() {
    setQuery("");
    setCursor(null);
    setOpen(true);
  }
  function dismiss() {
    setOpen(false);
    toggle.current.focus({ preventScroll: true });
  }
  function choose(id) {
    if (!options.some(item => item.code === id)) return;
    dismiss();
    if (id !== code) onChoose(id);
  }
  function navigate(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      dismiss();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (matches[active]) choose(matches[active].id);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = matches.length;
      if (n) setCursor((active + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    }
  }
  return <>
    <button type="button" ref={toggle} id="cabCompanyToggle" aria-haspopup="listbox"
      title={ui(name)} aria-label={ui("选择公司，当前为" + name)} aria-controls="cabCompanyList" aria-expanded={open}
      onClick={open ? dismiss : show} onKeyDown={e => {
        if (["ArrowDown", "ArrowUp"].includes(e.key)) {
          e.preventDefault();
          if (!open) show();
        }
      }}>
      <Icon name="folder" /><span>{ui(name)}</span>
      <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <div ref={menu} className="cab-company-menu" popover="manual" hidden={!open} onKeyDown={navigate}>
      <label>
        <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.8" /><path d="m16 16 5 5" />
        </svg>
        <input id="cabCompanySearch" ref={input} role="combobox" aria-controls="cabCompanyList"
          aria-expanded={open} aria-autocomplete="list" aria-label={ui("搜索公司名称或代码")}
          aria-activedescendant={matches[active] ? "cab-option-" + active : undefined}
          placeholder={ui("搜索公司名称或代码")} autoComplete="off" spellCheck={false}
          value={query} onChange={e => { setQuery(e.target.value); setCursor(null); }} />
      </label>
      <div id="cabCompanyList" ref={list} role="listbox" aria-label={ui("公司")}>
        {matches.map(({ id, name, showCode }, i) =>
          <div role="option" id={"cab-option-" + i} data-code={id} key={id}
            aria-selected={id === code} title={ui(name)} data-active={active === i ? "" : undefined}
            onMouseDown={e => e.preventDefault()} onClick={() => choose(id)}>
            <span>{ui(name)}</span>{showCode && <small>{id}</small>}
            <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7" /></svg>
          </div>)}
      </div>
      <p id="cabCompanyEmpty" hidden={!!matches.length} role="status">{ui("没有匹配的公司")}</p>
    </div>
  </>;
}

function SourceFiles({ code }) {
  const ui = useText();
  const [original, ...uploads] = Intake.files(code).filter(doc => doc.kind !== "error");
  if (!original) return null;
  return <section className="cab-files glass" aria-label={ui("客户资料")}>
    <h2>{ui(code === "A" && Office.projects.A.period !== "2026-08" ? "8 月原表" : "原表")}</h2>
    <div className="cab-preview-items">
      {original.sheets.map((sheet, index) =>
        <button key={sheet.key} type="button" aria-haspopup="dialog"
          title={ui(sheet.source)} onClick={() => openPreview(original, index)}>
          <Icon name="list"/><span>{ui(sheet.name)}</span>
        </button>)}
    </div>
    {uploads.length > 0 && <>
      <h2>{ui("已上传")}</h2>
      <div className="cab-preview-items">
        {uploads.map((doc, index) =>
          <button key={index} type="button" aria-haspopup="dialog"
            title={ui(doc.name)} onClick={() => openPreview(doc)}>
            <Icon name={doc.kind === "sheet" ? "list" : "folder"}/><span>{ui(doc.name)}</span>
          </button>)}
      </div>
    </>}
  </section>;
}

function OriginalEntry() {
  const slot = useRef(null);
  useLayoutEffect(() => {
    const button = Intake.originalEntry("cabinet");
    slot.current.append(button);
    return () => {
      RawRecognition.close();
      button.remove();
    };
  }, []);
  return <div ref={slot} style={{ display: "contents" }} />;
}

function DocumentViewer({ code, file, body, onSelect, keys, revision }) {
  const ui = useText();
  const contents = useRef(null), viewer = useRef(null), zoom = useRef(null);
  const [expanded, expand] = useState(false);
  const [readout, setReadout] = useState("");
  const key = file?.key, role = file?.role;
  // The portal host moves into the native top layer. Its sheet keeps the
  // same scroll offsets, selected cells, filters and keyboard handlers.
  const [sheet] = useState(() => {
    const node = document.createElement("div");
    node.className = "cab-document glass";
    return node;
  });
  useLayoutEffect(() => {
    const dialog = viewer.current;
    body.current.append(sheet);
    return () => {
      if (dialog.open) dialog.close();
      sheet.remove();
    };
  }, [sheet, body]);

  useLayoutEffect(() => {
    const el = contents.current;
    if (!el) return;
    function cell({ detail: d }) {
      setReadout(d.id + "　" + d.field + "　" + money(d.value) + "　·　" + d.source + " / " + d.coordinate);
    }
    const change = e => onSelect(e.detail.key);
    el.addEventListener("docs:cell", cell);
    el.addEventListener("docs:change", change);
    return () => {
      el.removeEventListener("docs:cell", cell);
      el.removeEventListener("docs:change", change);
    };
  }, [onSelect, code, key]);

  useLayoutEffect(() => {
    setReadout("");
    if (!key) return;
    const el = contents.current;
    Docs.mount(el, code, role, key, null, keys.split(","));
  }, [code, key, role, keys, revision]);

  function resize(next) {
    const scroller = contents.current.querySelector(".pd-scroll");
    if (!scroller) return;
    const { scrollLeft, scrollTop } = scroller;
    if (next) {
      viewer.current.append(sheet);
      viewer.current.showModal();
    } else {
      viewer.current.close();
      body.current.append(sheet);
    }
    expand(next);
    scroller.scrollTo(scrollLeft, scrollTop);
    zoom.current.focus({ preventScroll: true });
  }
  function visitOwner() {
    if (expanded) resize(false);
    if (role === 0) Intake.openAtDesk(code, key);
    else Office.desk(code, role, key);
  }
  return <>
    <dialog id="cabViewer" aria-label={ui("展开文件")} ref={viewer} onCancel={e => { e.preventDefault(); resize(false); }} />
    {createPortal(<>
      <div className="cab-doc-title">
        <h2>{ui(Office.projects[code].name)}{file && <> · {ui(file.title)}{file.preview && " · " + ui("资料预览")}</>}</h2>
        <button type="button" id="cabOwner" hidden={!file} onClick={visitOwner}>
          {ui(file && roles[role][1])}{ui("工位")} <Icon name="arrow" />
        </button>
        <button type="button" ref={zoom} id="cabZoom" hidden={!file}
          aria-expanded={expanded} onClick={() => resize(!expanded)}>
          <Icon name={expanded ? "back" : "expand"} />{ui(expanded ? "返回" : "放大")}
        </button>
      </div>
      <div id="cabReadout" hidden={!readout}>
        <span>{readout}</span>
        <button aria-label={ui("关闭金额依据")} onClick={() => setReadout("")}><Icon name="close" /></button>
      </div>
      {file ? <div id="cabContents" ref={contents} /> :
        <div id="cabContents" key="empty"><div className="cab-unavailable" role="status">
          <Icon name="folder" />{ui("暂无资料")}
        </div></div>}
    </>, sheet)}
  </>;
}

export default function Cabinet({ code: initialCode, docKey }) {
  const ui = useText();
  const body = useRef(null);
  const remembered = useRef(null);
  if (!remembered.current) remembered.current = savedDocuments();
  const [code, setCode] = useState(initialCode);
  const [key, select] = useState(docKey || remembered.current[initialCode]);
  const [, refresh] = useReducer(n => n + 1, 0);
  const board = useBoard();
  const row = board.rows.find(item => item.code === code);
  const docs = visibleDocuments(row);
  // Bookmarked document links can still show an explicitly requested template.
  // Never list a future calculation or review as a completed handoff.
  if (row?.project && code === initialCode && docKey && !docs.some(d => d.key === docKey)) {
    const preview = Docs.list(code).find(d => d.key === docKey);
    if (preview) docs.push({...preview, preview:true, summary:"资料预览"});
  }
  const keys = docs.map(item => item.key).join(",");
  const revision = [board.month,row?.payroll?.batch,row?.payroll?.version,row?.project?.onsiteSupplied,row?.project?.batchRuleVersion].join(":");
  const file = docs.find(d => d.key === key) || docs[0];
  const current = file?.key;

  useLayoutEffect(() => {
    if (current) {
      remembered.current[code] = current;
      try { tabStore.setItem(store, JSON.stringify(remembered.current)); } catch {}
    }
    Office.replaceFile(code, current);
  }, [code, current]);

  useLayoutEffect(() => {
    function update({ detail }) { if (detail?.code === code) refresh(); }
    window.addEventListener("intake:files", update);
    return () => window.removeEventListener("intake:files", update);
  }, [code]);

  function chooseCompany(next) {
    setCode(next);
    select(remembered.current[next]);
  }
  return (
    <section className="cabinet" aria-label={ui("资料详情")}>
      <div className="cab-top">
        <button type="button" id="cabBack" onClick={() => Office.back()}><Icon name="back" /> {ui("返回")}</button>
        <h1>{ui("资料详情")}</h1><span>{board.month}</span>
        <button type="button" className="cab-list" onClick={() => Office.materials(code)}>
          <Icon name="folder"/>{ui("资料视图")}
        </button>
      </div>
      {row?.project && <SourceFiles key={code} code={code}/>}
      <div className="cab-body" ref={body}>
        <aside className="glass">
          <CompanyPicker code={code} onChoose={chooseCompany} />
          {code === "A" && row?.project && <OriginalEntry />}
          <div className="cab-index">
            {docs.map(d => <button key={d.key} type="button" data-key={d.key}
              aria-pressed={current === d.key} onClick={() => select(d.key)}>
              <Icon name={symbols[d.key] || "list"} />
              <span>{ui(d.title)}<small>{ui(d.summary)}</small></span>
            </button>)}
          </div>
          <button type="button" id="cabProject" disabled={!file} onClick={() => Office.flow(code)}>
            {ui("进入项目")} <Icon name="arrow" />
          </button>
        </aside>
      </div>
      <DocumentViewer code={code} file={file} body={body} onSelect={select} keys={keys} revision={revision} />
    </section>
  );
}
