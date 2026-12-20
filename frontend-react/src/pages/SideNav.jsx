import { useText } from "./Appearance.jsx";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { tasksFor } from "../insights.js";
import { useAccount } from "../accounts.js";
import { useBoard } from "../board.js";
import { Office } from "../runtime.js";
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
  const { rows } = useBoard();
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
  useLayoutEffect(()=>setAssistant(null),[screen.serial,account.id]);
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
      aria-label={ui("与阿岚对话")} aria-haspopup="dialog" aria-expanded={!!assistant}
      onClick={()=>{
        setOpen(false);
        const code = screen.page === "materials" ? Office.materialCode :
          screen.page === "files" ? Office.active : screen.page === "company" ? screen.code : null;
        setAssistant(assistant ? null : {code});
      }}>
      <span className="sn-icon"><LanAvatar/></span>
      <span className="sn-caption">{ui("与阿岚对话")}</span>
    </button>
    <div id="sideAccount" ref={accountRef}/>
  </nav>;
  const chat=assistant && <QuickAssistant initial={assistant.code} close={dismiss}/>;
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
