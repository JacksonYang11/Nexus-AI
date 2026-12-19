import { useLayoutEffect, useRef, useState } from "react";
import { achievements } from "../insights.js";
import { Office, ProjectFlow, roles, secretary, secretaryGreeting, deskTextures } from "../runtime.js";
import Icon from "../Icon.jsx";
import "../styles/board-art.css";
import "../styles/achievements.css";

const stamp = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  hour12: false,
});

function Avatar({ role }) {
  const image = role === 4 ? secretaryGreeting : deskTextures[roles[role][0] - 1].talk;
  return <span className="ac-avatar" data-role={role}><img alt="" src={image}/></span>;
}

function Task({ person, task, go }) {
  const { row, entries, amount, done } = task;
  const last = entries.at(-1);
  const working = !done && row.owner === person.name;
  return <article className="ac-task">
    <header>
      <h3>{row.name}</h3>
      <span>{done ? person.metric + " " + amount + " " + person.unit : working ? row.status : last.type}</span>
      <button onClick={() => go(row.code)}>
        {person.role === 4 ? "进入项目" : "进入工位"} <Icon name="arrow"/>
      </button>
    </header>
    <p>{last.work}</p>
    <details>
      <summary>工作记录 · {entries.length} 条</summary>
      <ol>
        {entries.map((entry, index) => <li key={index}>
          <time>{entry.at ? stamp.format(entry.at) : "时间未记录"}</time>
          <b>{[entry.from, entry.to].filter(Boolean).map(ProjectFlow.actorName).join(" → ")} · {entry.type}</b>
          <p>{entry.work}</p>
          {entry.result && entry.result !== entry.work && <p>{entry.result}</p>}
        </li>)}
      </ol>
    </details>
  </article>;
}

function WorkLog({ person, month, dismiss }) {
  const dialog = useRef(null);
  const job = person.role === 4 ? secretary : roles[person.role];
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  function go(code) {
    dialog.current.close();
    dismiss();
    if (person.role === 4) Office.flow(code);
    else Office.desk(code, person.role);
  }
  return <dialog className="ac-log" ref={dialog} aria-labelledby="ac-heading"
    onCancel={dismiss} onClick={e => { if (e.target === dialog.current) dismiss(); }}>
    <div>
      <header>
        <Avatar role={person.role}/>
        <div><h2 id="ac-heading">{person.name} · {job[2]}</h2><p>{month}　{person.metric} {person.count} {person.unit}</p></div>
        <button aria-label="关闭工作明细" onClick={dismiss}><Icon name="close"/></button>
      </header>
      {person.tasks.length === 0 ? <p className="ac-empty">本月暂无工作记录</p> :
        person.tasks.map(task => <Task key={task.row.code} {...{ task, person, go }}/>)}
    </div>
  </dialog>;
}

export default function Achievements({ rows, month }) {
  const [selected, select] = useState(null);
  const team = achievements(rows, month);
  const person = team.find(member => member.role === selected);
  return <section className="ac-panel glass" aria-label="数字员工成果">
    <h2>数字员工成果</h2>
    <div className="ac-team">
      {team.map(member => <button key={member.role} type="button" aria-haspopup="dialog"
        aria-label={member.name + "，" + member.metric + " " + member.count + " " + member.unit + "，查看工作明细"}
        onClick={() => select(member.role)}>
        <span className="ac-name"><Avatar role={member.role}/>{member.name}</span>
        <span className="ac-metric">{member.metric}</span>
        <span className="ac-count"><strong>{member.count}</strong>{member.unit}</span>
      </button>)}
    </div>
    {person && <WorkLog person={person} month={month} dismiss={() => select(null)}/>}
  </section>;
}
