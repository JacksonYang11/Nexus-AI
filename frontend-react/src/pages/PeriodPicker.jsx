import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../Icon.jsx";
import { useText } from "./Appearance.jsx";
import "../styles/period-picker.css";

const period = (year, month) => year + "-" + String(month).padStart(2, "0");
const values = Array.from({length:12}, (_,i) => i);

function Calendar({anchor, month, change, close}) {
  const ui = useText();
  const dialog = useRef(null);
  const input = useRef(null);
  const [year, setYear] = useState(Number(month.slice(0,4)));
  const [years, showYears] = useState(false);
  const [draft, setDraft] = useState(month);
  const [error, setError] = useState(false);
  const start = Math.min(9988, Math.max(1900,year-4));
  const english = document.documentElement.lang === "en";

  useLayoutEffect(() => {
    const popup = dialog.current;
    function position() {
      const rect = anchor.current.getBoundingClientRect();
      const left = Math.max(12, Math.min(rect.right,innerWidth-12)-popup.offsetWidth);
      const below = rect.bottom+8;
      const top = below+popup.offsetHeight <= innerHeight-12 ? below :
        rect.top > popup.offsetHeight+20 ? rect.top-popup.offsetHeight-8 : innerHeight-popup.offsetHeight-12;
      popup.style.left = left+"px";
      popup.style.top = Math.max(12,top)+"px";
    }
    popup.showModal();
    position();
    const observer = new ResizeObserver(position);
    observer.observe(popup);
    window.addEventListener("resize",position);
    if (matchMedia("(pointer:fine)").matches) input.current.select();
    return () => {
      window.removeEventListener("resize",position);
      observer.disconnect();
      popup.close();
    };
  }, [anchor]);

  function pick(value) {
    close();
    if (value !== month) change(value);
  }
  function viewYear(y) {
    setYear(y);
    setDraft(period(y,month.slice(5)));
    showYears(false);
    setError(false);
  }
  function jump(event) {
    event.preventDefault();
    const value = draft.normalize("NFKC").replace(/\s/g,"");
    const match = value.match(/^(\d{4})(?:[-./年]?(\d{1,2})月?)?$/);
    if (!match || +match[1]<1900 || (match[2] && (+match[2]<1 || +match[2]>12))) {
      setError(true);
      input.current.select();
    } else if (!match[2]) viewYear(+match[1]);
    else pick(period(+match[1],+match[2]));
  }
  function move(by) {
    if (years) setYear(Math.max(1900,Math.min(9999,year+by*12)));
    else viewYear(year+by);
  }
  return <dialog className="period-picker" ref={dialog} aria-label={ui("工资所属月份")}
    onCancel={close} onClick={e=>{
      if(e.target!==e.currentTarget) return;
      const box=e.currentTarget.getBoundingClientRect();
      if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom) close();
    }}>
    <div className="pp-heading">
      <button disabled={years ? start===1900 : year===1900} onClick={()=>move(-1)} aria-label={ui(years?"前一组年份":"上一年")}><Icon name="back"/></button>
      <button className="pp-year" aria-label={ui(years?"选择月份":"选择年份")} onClick={()=>showYears(!years)}>
        {years ? start+" – "+(start+11) : year+(english?"":" 年")}
      </button>
      <button disabled={years ? start===9988 : year===9999} onClick={()=>move(1)} aria-label={ui(years?"后一组年份":"下一年")}><Icon name="back"/></button>
    </div>
    <div className="pp-grid">
      {values.map(i=>years ?
        <button key={"y"+i} aria-pressed={start+i===year} onClick={()=>viewYear(start+i)}>{start+i}</button> :
        <button key={"m"+i} aria-pressed={period(year,i+1)===month} onClick={()=>pick(period(year,i+1))}>
          {english ? new Date(year,i,1).toLocaleString("en",{month:"short"}) : (i+1)+" 月"}
        </button>)}
    </div>
    <form onSubmit={jump}>
      <input ref={input} aria-label={ui("输入年月")} value={draft} placeholder="YYYY-MM" inputMode="numeric"
        autoComplete="off" aria-invalid={error} onFocus={e=>e.target.select()} onChange={e=>{setDraft(e.target.value);setError(false)}}/>
      <button type="submit">{ui("跳转")}</button>
    </form>
    {error && <p role="alert">{ui("请输入有效年月，例如 2026-08")}</p>}
  </dialog>;
}

export default function PeriodPicker({month,change}) {
  const ui = useText();
  const anchor = useRef(null);
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="period-trigger" ref={anchor} aria-haspopup="dialog"
      aria-expanded={open} aria-label={ui("工资所属月份")+" "+month} onClick={()=>setOpen(true)}>
      <Icon name="calendar"/>{month}
    </button>
    {open && createPortal(<Calendar anchor={anchor} month={month} change={change} close={()=>setOpen(false)}/>,document.body)}
  </>;
}
