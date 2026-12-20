// The office derives its queue from the same records as the dashboard.
// The 24-hour window only changes visibility. The workbench owns the underlying task.
export const day = 24 * 60 * 60 * 1000;
function ruleHandoffAt(draft) {
  return draft?.stage==="review" ? draft.approvedAt || draft.submittedAt || draft.at : draft?.at;
}
export function railDeadline(task) {
  return task.at && (task.status==="done" || task.status==="waiting") ? task.at+day : Infinity;
}
export function ruleReminderAt(draft) {
  return draft?.stage==="edit" && draft.checking ? railDeadline({status:"waiting",at:draft.at}) : Infinity;
}
const payroll = ["资料整理","算前核对","薪资核算","结果复核","确认归档"];
const setup = ["资料建档","制定规则","整版核对","审批发布"];
const change = ["提取变更","整版核对","审批发布"];
export function officeTasks(rows, projects, now = Date.now()) {
  const tasks=[];
  function add(row,type,steps,index,role,stage,detail,status,at,period=row.month,project) {
    if(status==="done" && !at) return;
    if(now>=railDeadline({status,at})) return;
    // Rule reviews follow a company version, independent of the payroll month selected in the header.
    const edition=type==="月度算薪" ? null : (row.versions?.length||0)+(status==="done"?0:1);
    const id=[row.code,type,edition ? "V"+edition : period].join("/");
    tasks.push({id,row,code:row.code,type,steps,index,role,stage,detail,status,at:at||0,period,project,edition});
  }
  for(const row of rows) {
    const draft=row.ruleDraft;
    const version=row.versions?.at(-1);
    const initial=!!row.setup && !version;
    const fresh=!!row.setup && !row.configured;
    if(draft || fresh) {
      const review=draft?.stage==="review";
      const returned=draft?.stage==="returned";
      const steps=initial?setup:change;
      const index=review ? steps.length-1 : draft?.checking ? steps.length-2 : initial ? 1 : 0;
      const stage=returned?"规则已退回":review ? draft.validation?.ok===false ? "计算校验未通过" :
        draft.returns?.length ? "已重新提交" : "规则待审核" : steps[index];
      const detail=returned ? draft.reason : review ? [draft.submittedBy,draft.changeReason || draft.source].filter(Boolean).join(" · ") :
        draft?.checking ? (draft.items?.filter(item=>item.status==="confirmed").length||0)+" / "+(draft.items?.length||0) : row.rule;
      add(row,initial?"新建公司":"修改规则",steps,index,1,stage,detail,
        review||returned||draft?.checking ? "waiting":"working",draft ? ruleHandoffAt(draft) : row.setup?.updatedAt);
    } else if(version?.at && version.operator) {
      const created=row.setup && row.versions.length===1;
      const steps=created?setup:change;
      add(row,created?"新建公司":"修改规则",steps,steps.length-1,1,"已发布",version.effectiveDate ? version.effectiveDate+" 起" : version.source,"done",version.at);
    }
    const f=row.first;
    if(f && f.stage!=="idle") {
      const i={check:0,audit:1,trial:2,review:4,archived:4}[f.stage]??0;
      add(row,"月度算薪",payroll,i,[0,3,2,3,3][i],f.status,f.issue||f.owner,
        f.archivedAt?"done":f.assignee?"waiting":"working",f.archivedAt||f.at);
    }
    for(const p of projects.filter(x=>x?.code===row.code && x.started)) {
      const hold=p.held||p.intakePaused||p.workPaused;
      const waiting=p.waiting||p.awaitingInput||p.done||p.awaitingSource;
      const status=p.archived?"done":hold?"paused":waiting?"waiting":"working";
      const idx=p.done?4:p.prechecking||p.awaitingInput?1:p.role===1?1:p.role;
      const label=p.archived?"已归档":p.takenBy&&p.done?"待交还业务员":p.done?"待确认归档":
        p.awaitingSource?"待选择资料":p.awaitingInput?"待核实资料":p.dispatching?"阿岚派单":p.role===1?"核对适用规则":payroll[idx];
      const requested=p.done ? p.reviewSubmittedAt || p.journal?.findLast(e=>e.type==="汇报")?.at :
        (p.waiting || p.awaitingInput) && !p.takenBy ? p.journal?.findLast(e=>e.type==="请示")?.at : null;
      add(row,"月度算薪",payroll,idx,p.role,label,p.finding?.heading||p.summary,status,
          p.archivedAt||requested||p.journal?.at(-1)?.at,p.period,p);
    }
  }
  // Intermediate log writes must not reshuffle running jobs between rotations.
  const priority={working:0,waiting:1,paused:2,done:3};
  return tasks.sort((a,b)=>priority[a.status]-priority[b.status] || (a.status==="working"?0:b.at-a.at));
}

export function orderTasks(tasks,focus) {
  const selected=tasks.find(item=>item.id===focus && item.status!=="done");
  return selected ? [selected,...tasks.filter(item=>item!==selected)] : tasks;
}

// A visible task can be waiting on someone else. Identify each handoff once,
// independently of the six checklist updates, rotation order and UI language.
export function officeNotice(task, accountId) {
  if (task?.status !== "waiting") return;
  if (task.edition) {
    const draft = task.row.ruleDraft;
    if (draft?.stage === "review" && accountId === "manager")
      return draft.submittedAt || draft.at || "review";
    if (draft?.stage === "returned" && accountId === "sales")
      return draft.at || "returned";
    return;
  }
  const owner = task.project ? (task.project.takenBy ? "manager" : "sales") : task.row.first?.assignee;
  if (!owner || owner === accountId) return task.at || task.stage;
}

// Keep the queue stable. Only mount the three nearest layers on either side.
export function wheelSlots(tasks, current) {
  const count = tasks.length;
  const center = Math.max(0, tasks.findIndex(task => task.id === current));
  const before = Math.min(3, Math.floor((count - 1) / 2));
  return tasks.slice(0, 7).map((_, index) => {
    const offset = index - before;
    return {task:tasks[(center + offset + count) % count], offset};
  });
}
