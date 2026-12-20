import { ruleReminderAt } from "../officeTasks.js";
import { payrollApi } from "../payrollApi.js";
import { sharedStore } from "../dataStore.js";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { verifyDemoCode, hasDemoCode, changeDemoCode, accounts, noticesFor, setAccount, useAccount, useSignedOut } from "../accounts.js";
import { readA } from "../aPayroll.js";
import { useBoard } from "../board.js";
import { isCurrentRuleNotice } from "../boardState.js";
import { Office } from "../runtime.js";
import { Appearance, usePreferences, useText } from "./Appearance.jsx";
import Icon from "../Icon.jsx";
import "../styles/account-menu.css";

const timestamp = new Intl.DateTimeFormat("zh-CN", {
  month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false,
});
const readKey = id => "nexus:notice-read:v1:" + id;
function readIds(id) {
  try { return new Set(JSON.parse(sharedStore.getItem(readKey(id))) || []); }
  catch { return new Set(); }
}

// A manager can consult their own release history without receiving a new
// unread notification for a decision they just made.
const unreadNotice = (item, read) => !item.own && !read.has(item.id);

function Identity({ account }) {
  const ui = useText();
  return <>
    <span className="am-avatar" data-id={account.id}>{ui(account.name)[0]}</span>
    <span className="am-id">{ui(account.name)}<small>{ui(account.role)}</small></span>
  </>;
}

function Bell() {
  return <svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 20.7a2.6 2.6 0 0 0 4 0M5.5 10a6.5 6.5 0 0 1 13 0c0 2.5.2 3.7 1.45 5.35.87 1.15.23 2.65-1.19 2.65H5.24c-1.42 0-2.06-1.5-1.19-2.65C5.3 13.7 5.5 12.5 5.5 10ZM12 2v1.5"/>
  </svg>;
}

function DemoInput({ label, name }) {
  const ui = useText();
  return <label>{ui(label)}
    <input type="password" inputMode="numeric" autoComplete="new-password" name={name}
      minLength={4} maxLength={6} placeholder={ui("4 至 6 位数字")} required/>
  </label>;
}

function CodeForm({account, complete}) {
  const ui = useText();
  const [error, setError] = useState("");
  const [status, report] = useState("");
  const [busy, setBusy] = useState(false);
  const enabled = hasDemoCode(account.id);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const {previous, pin, repeat} = form.elements;
    const remove = event.nativeEvent.submitter?.value === "remove";
    setError("");
    report("");
    if (busy) return;
    setBusy(true);
    try {
      if (complete) {
        await verifyDemoCode(account.id, previous.value);
        complete(account.id);
      } else {
        if (!remove && pin.value !== repeat.value) throw new Error("两次输入的口令不一致。");
        await changeDemoCode(account.id, previous?.value, remove ? null : pin.value);
        form.reset();
        report(remove ? "已恢复免口令登录" : "口令已更新，下次登录时生效");
      }
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }
  return <form className="am-form" onSubmit={submit}>
    {complete && <div className="am-owner"><Identity account={account}/></div>}
    <p>{ui("口令仅在此浏览器生效，请勿使用真实密码。")}</p>
    {(enabled || complete) && <DemoInput label={complete ? "口令" : "当前口令"} name="previous"/>}
    {!complete && <>
      <DemoInput label="新口令" name="pin"/>
      <DemoInput label="确认口令" name="repeat"/>
    </>}
    {error && <p role="alert">{ui(error)}</p>}
    {status && <p role="status">{ui(status)}</p>}
    <div className="am-actions">
      {enabled && !complete && <button type="submit" formNoValidate value="remove" disabled={busy}>{ui("移除口令")}</button>}
      <button type="submit" className="am-primary" disabled={busy}>{ui(complete ? "登录" : "保存口令")}</button>
    </div>
  </form>;
}

function Settings({account, prefs, change}) {
  const ui = useText();
  const [password, showPassword] = useState(false);
  const [confirming,confirm] = useState(false);
  const [busy,saving] = useState(false);
  const [error,fail] = useState(false);
  async function reset() {
    if (busy) return;
    saving(true);
    try {
      await payrollApi.resetTestData();
      window.dispatchEvent(new Event("nexus:reset"));
    } catch {
      fail(true);
      saving(false);
    }
  }
  if (confirming) return <div className="am-reset">
    <h3>{ui("重置测试数据？")}</h3>
    <p>{ui("将清除本浏览器两个账号新增的公司、规则、模板、算薪记录、对话和通知。所有打开的工作台将回到初始数据，未保存的修改会丢失。")}</p>
    <p>{ui("保留登录账号、口令、主题、语言和通知偏好。此操作无法撤销。")}</p>
    {error && <p role="alert">{ui("重置失败，请检查浏览器存储权限。")}</p>}
    <div className="am-actions">
      <button disabled={busy} onClick={()=>confirm(false)}>{ui("取消")}</button>
      <button disabled={busy} onClick={reset}>{ui(busy ? "正在重置" : "确认重置")}</button>
    </div>
  </div>;
  if (password) return <>
    <button className="am-return" onClick={() => showPassword(false)}><Icon name="back"/>{ui("账号资料")}</button>
    <CodeForm account={account}/>
  </>;
  return <>
    <div className="am-owner"><Identity account={account}/><small>{ui("本机账号")}</small></div>
    <button className="am-setting" onClick={() => showPassword(true)}>{ui("设置登录口令")}
      <span>{ui(hasDemoCode(account.id) ? "已设置口令" : "免口令登录")}</span><Icon name="arrow"/>
    </button>
    <Appearance/>
    <h3>{ui("通知偏好")}</h3>
    <label className="am-setting">{ui("登录时自动打开未读通知")}
      <input type="checkbox" role="switch" checked={prefs.autoOpen} onChange={e => change({autoOpen:e.target.checked})}/>
    </label>
    <label className="am-setting">{ui("显示铃铛未读数")}
      <input type="checkbox" role="switch" checked={prefs.badge} onChange={e => change({badge:e.target.checked})}/>
    </label>
    <button type="button" className="am-setting am-reset-action" onClick={()=>confirm(true)}>
      {ui("重置测试数据")}<Icon name="arrow"/>
    </button>
  </>;
}

export default function AccountMenu({accountHost}) {
  const ui = useText();
  const account = useAccount();
  const signedOut = useSignedOut();
  const { rows:activeRows, inactive, setMonth } = useBoard();
  const rows = [...activeRows, ...inactive];
  const [scope,setScope] = useState("all");
  const periods = ["2026-08","2026-09"].map(period => ({project:Office.projectAt(period),batch:readA(period).batch}));
  const [menu, setMenu] = useState(null);
  const popup = useRef(null);
  const [seen, setSeen] = useState(() => Object.fromEntries(accounts.map(a => [a.id,readIds(a.id)])));
  const read = seen[account.id];
  const [,refreshNotices]=useState(0);
  const now=Date.now();
  const nextReminder=account.id==="sales" ? Math.min(...activeRows.map(row=>ruleReminderAt(row.ruleDraft))
    .filter(at=>at>now)) : Infinity;
  useLayoutEffect(()=>{
    if(!Number.isFinite(nextReminder)) return;
    const timer=setTimeout(()=>refreshNotices(n=>n+1),Math.max(0,nextReminder-Date.now()));
    return ()=>clearTimeout(timer);
  },[nextReminder]);
  const notices = noticesFor(account, rows, Office.projects, periods, now);
  const visibleNotices = notices.filter(item => scope === "all" || item.completed === (scope === "completed"));
  const count = notices.filter(item => unreadNotice(item,read)).length;
  const [challenge, setChallenge] = useState(null);
  const {config,prefs,change,failed} = usePreferences();
  const pane = challenge ? "verify" : signedOut ? "login" : menu;
  const title = { verify:"验证口令", settings:"设置", login:"选择账号登录", accounts:"切换账号", notices:"审核通知" }[pane];

  useLayoutEffect(() => {
    function sync(event) {
      if (event.key === null) {
        setSeen(Object.fromEntries(accounts.map(a => [a.id,readIds(a.id)])));
        return;
      }
      const target = accounts.find(a => readKey(a.id) === event.key);
      if (target) setSeen(prev => ({...prev,[target.id]:readIds(target.id)}));
    }
    const openAccounts = () => setMenu("accounts");
    window.addEventListener("nexus:open-accounts", openAccounts);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("nexus:open-accounts", openAccounts);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useLayoutEffect(() => {
    const dialog = popup.current;
    if (!pane) return;
    dialog.showModal();
    return () => dialog.close();
  }, [pane]);

  function dismiss() {
    if (challenge) setChallenge(null);
    else if (!signedOut) setMenu(null);
  }
  function login(id) {
    const next = setAccount(id);
    setScope("all");
    const unread = noticesFor(next,rows,Office.projects,periods).some(item => unreadNotice(item,seen[id]));
    setChallenge(null);
    setMenu(unread && config[id].autoOpen ? "notices" : null);
    document.querySelector(".sn-modal[open]")?.requestClose?.();
  }
  function mark(items) {
    const next = new Set([...readIds(account.id), ...read]);
    for (const item of items) next.add(item.id);
    setSeen(prev => ({ ...prev, [account.id]: next }));
    try { sharedStore.setItem(readKey(account.id), JSON.stringify([...next])); } catch {}
  }
  function visit(item) {
    if (item.destination === "rules" && item.focus && !isCurrentRuleNotice(item.code,item.focus)) {
      window.dispatchEvent(new Event("office:board"));
      return;
    }
    mark([item]);
    dismiss();
    if (item.period) setMonth(item.period);
    Office.company(item.code, item.destination, item.completed ? item.focus : {...item.focus,collaborate:true});
  }

  const trigger = <button className="am-account" type="button" aria-haspopup="dialog"
      aria-label={ui(account.name + "，" + account.role + "，切换账号")} aria-expanded={pane === "accounts"}
      onClick={() => setMenu("accounts")}>
      <Identity account={account}/>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.35" strokeLinecap="round"><path d="m4 6 4 4 4-4"/></svg>
    </button>;

  return <div className="am-tools">
    <button className="am-bell" type="button" aria-label={ui("审核通知，" + count + " 条未读")}
      aria-haspopup="dialog" aria-expanded={pane === "notices"} onClick={() => {setScope("all");setMenu("notices");}}>
      <Bell/>{prefs.badge && count > 0 && <b aria-hidden="true">{count > 99 ? "99+" : count}</b>}
    </button>
    {accountHost ? createPortal(trigger,accountHost) : trigger}
    <dialog ref={popup} className="am-dialog" data-side={!!accountHost} data-pane={pane} aria-labelledby="am-title"
      onClick={e => { if (e.target === popup.current) dismiss(); }}
      onCancel={e => {e.preventDefault();dismiss();}}>
      <div className="am-inner">
        {signedOut && <img src="./Nexus-AI-nav.svg" width="142" alt="Nexus-AI"/>}
        <div className="am-heading">
          <h2 id="am-title">{ui(title)}</h2>
          {pane === "notices" && count > 0 && <button className="am-all" type="button" onClick={() => mark(notices)}>{ui("全部已读")}</button>}
          {(!signedOut || challenge) && <button className="am-close" type="button" aria-label={ui("关闭")} onClick={dismiss}><Icon name="close"/></button>}
        </div>
        {challenge ? <CodeForm account={challenge} complete={login}/> :
        pane === "settings" ? <>
          <Settings account={account} prefs={prefs} change={change}/>
          {failed && <p role="alert">{ui("浏览器未允许保存偏好，本次设置仅在页面内生效。")}</p>}
        </> : pane === "notices" ? <>
          <p className="am-context">{ui(account.name)} · {ui(account.role)}　{count} {ui("条未读")}</p>
          <nav className="am-language" aria-label={ui("审核通知")}>
            {[["all","全部"],["pending","待处理"],["completed","已完成"]].map(([value,label])=>
              <button key={value} type="button" aria-pressed={scope===value} onClick={()=>setScope(value)}>{ui(label)}</button>
            )}
          </nav>
          <div className="am-notices">
            {!visibleNotices.length && <p className="am-empty"><Bell/>{ui("暂无审核通知")}</p>}
            {visibleNotices.map(item => <button key={item.id} type="button" className="am-item"
              data-unread={unreadNotice(item,read)} onClick={() => visit(item)}>
              <span>{ui(item.company)}</span>{item.at && <time>{timestamp.format(item.at)}</time>}
              <strong>{ui(item.title)}</strong><Icon name="arrow"/>
              {item.detail && <small>{ui(item.detail)}</small>}
            </button>)}
          </div>
        </> : pane && <>
          {accounts.map(a => <button key={a.id} type="button" className="am-option"
            onClick={() => hasDemoCode(a.id) ? setChallenge(a) : login(a.id)} disabled={!signedOut && account.id === a.id}>
            <Identity account={a}/>
            <Icon name={!signedOut && account.id === a.id ? "check" : "arrow"}/>
          </button>)}
          {!signedOut && <div className="am-actions">
            <button type="button" onClick={() => setMenu("settings")}>{ui("设置")}</button>
            <button type="button" onClick={() => { setMenu(null); setAccount("out"); }}>{ui("退出登录")}</button>
          </div>}
        </>}
      </div>
    </dialog>
  </div>;
}
