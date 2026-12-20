import { useText } from "./Appearance.jsx";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { tasksFor } from "../insights.js";
import { useAccount } from "../accounts.js";
import { useBoard } from "../board.js";
import { Docs, Office } from "../runtime.js";
import QuickAssistant, { LanAvatar } from "./QuickAssistant.jsx";
import NavIcon from "./NavIcon.jsx";
import "../styles/side-nav.css";

const links = [
  ["board", "工作台"],
  ["clients", "客户中心"],
  ["payroll", "薪资核算"],
  ["todos", "待办中心"],
];
const compactMode = matchMedia("(max-width:800px), (hover:none) and (pointer:coarse)");

export default function SideNav({ screen, openAlbum, accountRef }) {
  const ui = useText();
  const { rows, month } = useBoard();
  const account = useAccount();
  const count = rows.reduce((n, row) => n + tasksFor(row, account).length, 0);
  const current = screen.page === "company"
    ? (screen.zoomParent === "payroll" ? "payroll" : "clients")
    : ["materials", "files"].includes(screen.page) ? "clients" : screen.page;
  const [compact, setCompact] = useState(compactMode.matches);
  const [open, setOpen] = useState(false);
  const [assistant,setAssistant]=useState(null);
  const launch=useRef(null);
  const dismiss=useCallback(()=>{
    setAssistant(null);
    launch.current?.focus({preventScroll:true});
    setOpen(false);
  },[]);
  const [cell, selectCell] = useState(null);
  useLayoutEffect(() => {
    setAssistant(null);
    selectCell(null);
  },[account.id]);
  useLayoutEffect(() => {
    selectCell(prev=>screen.page==="company" && prev?.code===screen.code && prev.month===month ? prev : null);
    if (screen.page !== "company") {
      setAssistant(null);
      return;
    }
    const host = document.getElementById("companyAssistantHost");
    if (host) setAssistant(prev => prev && {code:screen.code, host});
    // A month change can remount the old rule editor during a route transition.
    // Only the workspace that still owns this host may dismiss the assistant.
    function close() {
      if (document.getElementById("quickAssistant")) setAssistant(null);
    }
    function select({detail}) {
      if (detail.code !== screen.code) return;
      const {code,key,row,id,field,value,column,sourceRow,source,coordinate}=detail;
      const index=key==="people" ? undefined : Docs.data(code,key).rows.findIndex(entry=>entry[0]===row[0] && entry[1]===id);
      selectCell({code,key,id,field,value,column,sourceRow,source,coordinate,month,rowIndex:index>=0 ? index : undefined});
    }
    // Amounts emit docs:cell themselves. Daily marks, IDs and job titles
    // are plain cells and need the same selection context for the assistant.
    function pick(event) {
      if (event.target.closest(".co-business .co-tabs button,.co-docs-header nav button")) {
        selectCell(prev=>prev && /^[ABC]-\d{3}$/.test(prev.id) ? {code:prev.code,month,id:prev.id} : null);
        return;
      }
      const td=event.target.closest(".co-docs .pd-scroll tr[data-index] td");
      if (!td) return;
      const panel=td.closest(".pay-doc");
      panel.querySelector(".sn-picked")?.classList.remove("sn-picked");
      if (td.hasAttribute("data-amount")) return;
      const {code,key}=panel.dataset;
      const sheet=Docs.data(code,key);
      const rowIndex=Number(td.parentElement.dataset.index);
      const row=sheet.rows[rowIndex], column=td.cellIndex;
      if (!row) return;
      panel.querySelector(".pd-selected")?.classList.remove("pd-selected");
      td.classList.add("sn-picked");
      selectCell({code,month,key,id:row[1],rowIndex,column,field:sheet.columns[column],value:row[column]});
    }
    window.addEventListener("company:collaborating",close);
    window.addEventListener("docs:cell",select);
    document.addEventListener("click",pick);
    return () => {
      window.removeEventListener("company:collaborating",close);
      window.removeEventListener("docs:cell",select);
      document.removeEventListener("click",pick);
    };
  },[screen.page,screen.code,screen.serial,month]);
  const modal = useRef(null);
  const rail = useRef(null);
  const toggle = useRef(null);

  useLayoutEffect(() => {
    function resize() {
      setOpen(false);
      setCompact(compactMode.matches);
    }
    compactMode.addEventListener("change", resize);
    return () => compactMode.removeEventListener("change", resize);
  }, []);
  useLayoutEffect(() => { if (compact) setOpen(false); }, [compact, screen.serial]);
  useLayoutEffect(() => {
    if (!open) return;
    if (compact) {
      const dialog = modal.current;
      dialog.showModal();
      return () => dialog.close();
    }
    function escape(event) {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      if (rail.current.contains(document.activeElement)) toggle.current.focus({preventScroll:true});
      setOpen(false);
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [compact, open]);

  function enter(go) {
    if (compact) setOpen(false);
    go();
  }

  const panel = <nav ref={rail} className="sn-nav" id="sideNav" aria-label={ui("主导航")}
    data-open={open} data-compact={compact}
    onPointerEnter={e => { if (!compact && e.pointerType === "mouse") setOpen(true); }}
    onPointerLeave={e => {
      if (!compact && e.pointerType === "mouse" && !rail.current.querySelector(":focus-visible")) setOpen(false);
    }}
    onFocus={e => {
      if (!compact && e.target !== toggle.current && e.target.matches(":focus-visible")) setOpen(true);
    }}
    onBlur={e => {
      if (!compact && !rail.current.contains(e.relatedTarget) && !rail.current.matches(":hover")) setOpen(false);
    }}>
    <div className="sn-top">
      <button type="button" className="sn-row" ref={toggle} aria-expanded={open}
        aria-label={ui(open ? "收起导航" : "展开导航")} onClick={() => setOpen(!open)}>
        <span className="sn-icon"><NavIcon name={open ? "close" : "menu"}/></span>
      </button>
      {open && <button type="button" className="sn-brand" aria-label={ui("Nexus-AI，查看员工工牌")} aria-haspopup="dialog"
        onClick={() => { setOpen(false); openAlbum(); }}>
        <img src="./Nexus-AI-nav.svg" width="142" height="28" alt="Nexus-AI" draggable={false}/>
      </button>}
    </div>
    <div className="sn-links">
      {links.map(([page, label]) => <button key={page} type="button" className="sn-row"
        aria-current={current === page ? "page" : undefined}
        aria-label={ui(label + (page === "todos" ? "，" + count + " 项" : ""))}
        onClick={() => enter(() => { if (screen.page !== page) Office[page](); })}>
        <span className="sn-icon"><NavIcon name={page}/></span>
        <span className="sn-caption">{ui(label)}</span>
        {page === "todos" && count > 0 && <b className="sn-badge">{count}</b>}
      </button>)}
    </div>
    <button className="sn-row sn-assist" type="button" ref={compact ? null : launch}
      aria-label={ui("与阿岚对话")} aria-haspopup={screen.page==="company" ? undefined : "dialog"} aria-expanded={!!assistant}
      onClick={()=>{
        setOpen(false);
        const first = document.querySelector(".fp-space");
        if (first) {
          if (first.dataset.focus === "true") first.querySelector(".fp .co-btn[aria-pressed=true]")?.click();
          requestAnimationFrame(() => first.querySelector(".fp-chat input")?.focus());
          return;
        }
        const workspace = document.getElementById("delivery");
        if (workspace) {
          if (workspace.hasAttribute("data-reader")) workspace.querySelector("#expandSource")?.click();
          const chat = workspace.querySelector("#lanConversation textarea");
          if (chat) chat.focus();
          else workspace.querySelector("#workInput input")?.click();
          return;
        }
        const code = screen.page === "materials" ? Office.materialCode :
          screen.page === "files" ? Office.active : screen.page === "company" ? screen.code : null;
        const host = document.getElementById("companyAssistantHost");
        setAssistant(assistant ? null : {code,host});
      }}>
      <span className="sn-icon"><LanAvatar/></span>
      <span className="sn-caption">{ui("与阿岚对话")}</span>
    </button>
    <div id="sideAccount" ref={accountRef}/>
  </nav>;
  const chat=assistant && <QuickAssistant initial={assistant.code} host={assistant.host} close={dismiss} cell={cell} selectCell={selectCell}/>;
  if (!compact) return <>{panel}{chat}</>;
  return <>
    {chat}
    <button type="button" ref={launch} className="sn-trigger" aria-label={ui("打开导航")} aria-controls="sideNav"
      aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <NavIcon name="menu"/>
    </button>
    <dialog ref={modal} className="sn-modal" aria-label={ui("导航菜单")}
      onClick={e => { if (e.target === modal.current) setOpen(false); }}
      onCancel={e => { e.preventDefault(); setOpen(false); }}>{panel}</dialog>
  </>;
}
