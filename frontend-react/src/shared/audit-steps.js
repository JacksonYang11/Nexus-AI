import { activeA } from "../aPayroll.js";
import { readerZoom } from "./form-zoom.js";
import { Office } from "./office.js";
import { PayrollRecords } from "./records.js";
import { Docs } from "./documents.js";
import { ProjectFlow } from "./flow.js";
import { PayrollSteps } from "./payroll-steps.js";

// Small-audit workbench. Keep outputs from PayrollSteps apart from the source
// values, including absent values. All arithmetic comparisons are in cents.
export const AuditSteps =  (() => {
  const amount = new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmt = n => Number.isFinite(n) ? amount.format(n) : "空白";
  const cash = n => Number.isFinite(n) ? "¥"+fmt(n) : "未确定";
  const cents = n => Math.round((n+Number.EPSILON)*100);
  const sum = (rows,fn) => rows.reduce((v,r)=>v+cents(fn(r)),0)/100;
  const diff = (a,b) => Number.isFinite(a)&&Number.isFinite(b) ? (cents(a)-cents(b))/100 : null;
  const total = (rows,key) => sum(rows,r=>r[key]);
  const wrong = rows => rows.filter(r=>r.flag).length;
  const source = (key,id,column) => ({key,id,column});
  const position = (key,rowIndex,column) => ({key,rowIndex,column});
  const entry = (values,ref,text,flag=false,cell=-1,resolved=false) => ({values,ref,text,flag,cell,resolved});
  const check = (title,summary,detail,key,chapter,columns,items,initial=0) =>
    ({title,summary,detail,key,chapter,columns,items,initial});
  const finding=(title,text,step,ref,status="")=>({title,text,step,ref,status});

  function aChecks({rows,gross},decisions){
    const run=activeA();
    const {salary,time,deductions,meals,rooms}=run.data;
    const staff=new Map(run.employees.map(person=>[person.id,person]));
    const payroll=new Map(rows.map(p=>[p.id,p]));
    const counts=new Map();
    rows.forEach(p=>counts.set(p.id,(counts.get(p.id)||0)+1));
    const detail=salary.map(r=>{
      const p=payroll.get(r[1]);
      const delta=diff(p?.gross,r[14]), duplicate=counts.get(r[1])>1;
      const fixture=PayrollRecords.A.salary.find(line=>line[1]===r[1]);
      const changes = [
        diff(staff.get(r[1]).amount,fixture[8]),
        diff(fixture[10],r[10]),
        diff(r[11],fixture[11]),
        p?.holiday || 0
      ];
      const allowed=sum(changes,n=>n);
      const reason=["夜餐补助","年休扣减","年休核增","法定加班"].flatMap((name,i)=>changes[i]?[name+" "+cash(changes[i])]:[]);
      const issue=duplicate||delta!==allowed;
      return entry([r[1],fmt(p?.gross),fmt(r[14]),duplicate?"编号重复":delta==null?"缺值":fmt(delta),"G"+r[13]],
        source("salary",r[1],14),r[2]+" · 对账 G"+r[13]+"，试算减原表。"+(reason.length ? "V"+run.version+" · "+reason.join("，")+"。" : ""),issue,3);
    });
    const expected=sum(salary,r=>r[14]);
    const unknown=rows.filter(r=>!salary.some(a=>a[1]===r.id));
    for(const p of unknown) detail.push(entry([p.id,fmt(p.gross),"无对应行","待核","—"],null,"对照表中未找到该编号。",true,3));
    const matched=detail.length-wrong(detail);
    const discrepancy=wrong(detail)||diff(gross,run.total)!==0||diff(total(rows,"gross"),gross)!==0;
    const grossResult=matched+" / "+salary.length+(run.total!==expected ? " 人核对通过" : " 人逐分一致");
    const checks=[check("逐人对账",grossResult,
      "小财试算 "+cash(gross)+"，对照表 "+cash(expected)+"，合计差额 "+cash(diff(gross,expected))+(gross!==expected?"。按适用规则与核实后的考勤复算。":"。"),
      "salary",1,["编号","试算应发","原表应发","差额","对照格"],detail)];
    const nightCount=t=>staff.get(t[1]).updated?t[3]:t.slice(6).filter(v=>v==="夜").length;
    const rate=rooms>=21 ? 1 : rooms>=11 ? .66 : rooms>=6 ? .33 : rooms>=1 ? .1 : 0;
    const verify=(label,field,expected,ref,note)=>{
      const target=sum(time,expected);
      const actual=total(rows,field);
      const errors=time.filter(t=>diff(payroll.get(t[1])?.[field],expected(t))!==0);
      return entry([label,fmt(actual),fmt(target),fmt(diff(actual,target)),errors.length+" 人"],ref,
        errors.length?"差异编号 "+errors.map(t=>t[1]).join("、")+"。"+note:note,!!errors.length||diff(actual,target)!==0,3);
    };
    const parts=[
      verify("基本工资","base",t=>salary.find(r=>r[1]===t[1])[2]==="门卫巡守员"?3000:2500,
        position("salary",0,4),"第 11 条 · 门卫巡守员 3,000 元，其他岗位 2,500 元。"),
      verify("绩效","performance",()=>650*rate,position("rooms",0,1),"第 8 条 · "+rooms+" 间散客用房，适用 "+(100*rate)+"% 档。"),
      verify("质量标准","quality",()=>600,position("salary",0,6),"第 10 条 · 每人 600 元，质量扣款另列。"),
      verify("安全考核","safety",()=>500,position("salary",0,7),"第 13 条 · 每人 500 元。"),
      verify("夜餐补助","night",t=>Math.round(nightCount(t)*cents(staff.get(t[1]).rate))/100,position("attendance",time.findIndex(nightCount),3),
        "第 7 条 · 按原表及已登记的更正核对，共 "+time.reduce((n,t)=>n+nightCount(t),0)+" 次，按 V"+run.version+" 对应单价核对。"),
      verify("质量扣款","qualityDeduction",t=>sum(deductions.filter(d=>d[1]===t[1]),d=>d[2]),
        position("deductions",0,2),deductions.length+" 笔按编号汇总，保留同人多笔扣款。"),
      verify("法定加班","holiday",t=>Math.round((salary.find(r=>r[1]===t[1])[2]==="门卫巡守员"?3000:2660)*(t[5]||0)/21.75),
        position("attendance",0,5),"第 12 条 · 按考勤 E 列的加班天数和岗位基数逐人取整。")
    ];
    checks.push(check("核算组成",parts.length-wrong(parts)+" / "+parts.length+" 项逐人相符",
      "按岗位、客房、考勤和扣款原表逐项复算。扣款列按正数展示。","deductions",3,
      ["项目","小财合计","重算合计","差额","差异人数"],parts,4));
    // Re-derive vacation days from daily attendance, then reconcile within
    // each role rather than just checking an overall zero balance.
    const ledger=new Map(time.map(t=>[t[1],{days:0,absence:0,shared:0}]));
    for(const t of time){
      const account=ledger.get(t[1]);
      account.days=t.slice(6).filter((v,i)=>v==="年"&&![0,6].includes(new Date(2026,7,i+1).getDay())).length;
      if(!account.days) continue;
      account.absence=(cents(600*account.days/21.75)+cents(500*account.days/21.75))/100;
      const role=salary.find(r=>r[1]===t[1])[2];
      const peers=salary.filter(r=>r[2]===role && !role.includes("综合）") && r[1]!==t[1]);
      const equal=Math.round(cents(account.absence)/peers.length);
      peers.forEach((r,i)=>{
        ledger.get(r[1]).shared+=(i===peers.length-1?cents(account.absence)-equal*i:equal)/100;
      });
    }
    const allocation=salary.map(r=>{
      const p=payroll.get(r[1]), a=ledger.get(r[1]);
      const issue=diff(p?.absence,a.absence)!==0 || diff(p?.shared,a.shared)!==0;
      return entry([r[1],a.days,fmt(p?.absence),fmt(p?.shared),fmt(a.shared),issue?"有差异":"相符"],
        source("salary",r[1],a.days?10:11),r[2]+" · 工作日年休 "+a.days+" 天，重算扣减 "+cash(a.absence)+"，应分得 "+cash(a.shared)+"。",issue,5);
    });
    const deducted=total(rows,"absence"), distributed=total(rows,"shared");
    checks.push(check("同岗分摊","核增与扣减相差 "+cash(diff(distributed,deducted)),
      "年休扣减 "+cash(deducted)+"，同岗核增 "+cash(distributed)+"。逐笔核对尾差，综合岗不参与。",
      "salary",4,["编号","折算天","扣减","核增","应核增","结论"],allocation,1));
    const prior=meals.find(r=>r[2]==="跨期待核");
    const same=meals.filter(r=>r[1]===prior[1]);
    const mealAmount=sum(same,r=>r[6]), recorded=!!decisions.meals;
    const label=recorded?"已单列":"跨期待核";
    const expenses=same.map(r=>{
      const cross=r===prior;
      return entry([r[1],"G"+r[0],fmt(r[6]),fmt(r[7]),cross?label:"当期"],
        position("meals",meals.indexOf(r),6),cross?"G"+r[0]+" 是跨期补扣，请核实费用所属月份。":"当期个人缴纳金额取 G 列，H 列餐补另计。",cross,2,cross&&recorded);
    });
    const cell="G"+prior[0];
    const matching=payroll.get(prior[1]);
    const submitted=matching ? matching.meal + matching.mealPrior : null;
    const mealOK=diff(submitted,mealAmount)===0 && diff(matching?.mealPrior,prior[6])===0;
    const note="同一员工两笔餐费合计 "+cash(mealAmount)+"。"+(mealOK?"餐费单列，不改变预计应发。":"与小财列示的餐费不符，须检查金额。");
    checks.push(check("核对餐费",cell+" 跨期补扣 "+cash(prior[6]),note,"meals",7,
      ["编号","用餐表","个人缴纳","餐补","归属"],expenses,same.indexOf(prior)));
    const unbalanced = rows.filter(p => diff(sum([p.base,p.performance,p.quality,p.safety,p.night,-p.qualityDeduction,-p.absence,p.shared,p.holiday],n=>n),p.gross)!==0);
    const zeroPay = rows.filter(p=>p.gross===0);
    const troubled=discrepancy||wrong(parts)||wrong(allocation)||!mealOK||unbalanced.length||zeroPay.length;
    const report=[
      finding(prior[1]+"　"+cell+" 跨期补扣 "+cash(prior[6]),note,3,expenses[same.indexOf(prior)].ref,label),
      finding(grossResult,"对照表合计 "+cash(expected)+"，试算差额 "+cash(diff(gross,expected))+"。",0,null,discrepancy?"有差异":""),
      finding("分项与应发合计", unbalanced.length?"分项不平 "+unbalanced.map(p=>p.id).join("、") : "已逐人核对工资分项，明细汇总 "+cash(total(rows,"gross"))+"，与本批次相差 "+cash(diff(total(rows,"gross"),run.total))+"。",1,null,unbalanced.length||discrepancy?"待核实":"已核对"),
      ...(zeroPay.length ? [finding("零工资人员",zeroPay.map(p=>p.id).join("、"),0,source("salary",zeroPay[0].id,3),"请核实")] : []),
      finding("核算组成与年休分摊","组成差异 "+wrong(parts)+" 项，分摊差异 "+wrong(allocation)+" 人。年休扣减 "+cash(deducted)+"。",2,null,wrong(parts)||wrong(allocation)?"有差异":""),
    ];
    return {checks,report,mealAmount,submitted,amount:gross,label:"预计应发",summary:troubled?"试算存在差异，需逐项核实":label+" · "+grossResult,
      caveat:run.note+" 参照 8 月原始金额检查差异，未计算实发。"};
  }

  function bChecks(p,decisions){
    const roster=PayrollRecords.B,lookup=new Map(roster.map(r=>[r[1],r]));
    const IDs=new Set(p.rows.map(r=>r.id));
    const refTotal=sum(roster,r=>r[18]);
    const linked=p.rows.map(row=>{
      const r=lookup.get(row.id);
      const matched=r && r[17]===row.referenceRow&&diff(r[18],row.reference)===0;
      return entry([row.id,row.onsite?"驻场":"原表",row.attendanceRow,"X"+row.referenceRow,fmt(row.reference),matched?"已关联":"待核"],
        source("salary",row.id,3),"按编号关联来源行和费用表 X，仅核对引用关系。",!matched,5);
    });
    const affected=p.rows.filter(r=>!r.onsite&&(r.absence||r.referenceAbsence));
    const absence=affected.map(r=>{
      const delta=diff(r.absence,Math.abs(r.referenceAbsence));
      return entry([r.id,fmt(r.absence),fmt(r.referenceAbsence),fmt(delta),"O"+r.referenceRow],
        source("salary",r.id,11),"病假 "+r.sick+" 天，事假 "+r.personal+" 天，旷工 "+r.absent+" 天。O 列为负数扣款，按绝对值对比。",delta!==0,3);
    });
    const differences=roster.filter(r=>r[16]!==0&&r[16]!==r[19]);
    const retained=!!decisions.deferred;
    const discrepancies=differences.map(r=>entry([r[1],"CG"+r[0],fmt(r[16]),"Y"+r[17],fmt(r[19])],
      source("review",r[1],3),"费用表 Y 为空白，无法据此认定已取消延付。"+(r[22]>0?"AW 补差 "+cash(r[22])+"。":r[23]>0?"AX 待补扣 "+cash(r[23])+"。":""),true,4,retained));
    const delta=diff(p.deferred,p.referenceDeferred);
    const outcome=retained?"已保留差异":"延付待核";
    const checks=[
      check("名册关联",IDs.size+" 个不同编号 · "+wrong(linked)+" 行关联异常",
        "逐行核对费用表 X 的来源编号、行号与引用金额，未独立重算全员应发。","salary",1,
        ["编号","来源","来源行","费用表","参考应发","关联"],linked),
      check("核对缺勤",absence.length+" 笔缺勤 · "+wrong(absence)+" 笔差异",
        "试扣合计 "+cash(total(affected,"absence"))+"，与费用表 O 列按绝对值核对。","salary",2,
        ["编号","试扣","参考扣款","差额","费用表"],absence),
      check("核对延付",discrepancies.length+" 笔差异 · "+cash(delta),
        "原表 CG "+cash(p.deferred)+"，参考表 Y "+cash(p.referenceDeferred)+"。保留原值，不将空白改写成零。","review",5,
        ["编号","原表格","原表延付","参考格","参考延付"],discrepancies)
    ];
    const report=[
      finding(discrepancies.length+" 笔延付差异　"+cash(delta),"原表每笔 500 元，参考 Y 列为空白。差异不直接增减 X 列参考应发。",2,discrepancies[0]?.ref,outcome),
      finding("7 名驻场月薪　"+cash(p.onsite),Office.projects.B?.onsiteSupplied?"已补齐 7 人考勤，均满月出勤，延付 0 元。":"暂按满月出勤、延付 0 元试算。请核对实际出勤和延付金额。",0,position("onsite",0,4),Office.projects.B?.onsiteSupplied?"考勤已补齐":decisions.onsite?"已按满月试算":"出勤待核"),
      finding("缺勤与保障","缺勤试扣差异 "+wrong(absence)+" 笔。补差以 AW、AX 两列参考值为准，仍需核对补差原因。",1,null,wrong(absence)?"有差异":"")
    ];
    return {checks,report,amount:refTotal,label:"X 列参考应发",summary:IDs.size+" 个编号 · "+outcome,
      caveat:"费用表月份标注存在差异。参考应发仅作对照，未独立核定全员工资、社保、个税或实发。"};
  }

  function cChecks(p,decisions){
    const {time,missing}=PayrollRecords.C;
    const standard=p.rows.map(r=>{
      const delta=diff(r.base,r.sourceBase);
      return entry([r.id,fmt(r.base),fmt(r.sourceBase),r.sourceBase==null?"缺基础表":fmt(delta)],
        source("salary",r.id,2),r.sourceBase==null?"暂按登记标准试算，请向单位补取工资基础表。":"对应工资基础表 B"+r.baseRow+"。",delta!==0,3);
    });
    const noBase=p.rows.filter(r=>r.sourceBase==null);
    const photoRow=time.findIndex(r=>r[1]==="待归属"),photo=time[photoRow];
    const hold=!!decisions.unassigned, fill=!!decisions.missing;
    const orphan=position("attendance",photoRow,1),extra=position("missing",0,2);
    const pictures=[
      entry(["待归属","图 "+photo[0]+" 序 "+photo[2],"姓名不清",hold?"已单列":"待核"],orphan,"无法辨认姓名，不能用缺勤人员补配。",true,0,hold),
      entry([missing[1],"独立补漏","缺原图",fill?"按补录表试算":"待核"],extra,"法定加班、病假和事假暂按 0 天。工资标准仍需核实。",true,2,fill),
      ...time.filter(r=>r!==photo).map(r=>entry([r[1],"图 "+r[0]+" 序 "+r[2],"已转录","有来源"],
        source("attendance",r[1],1),"原图 "+r[0]+" 序号 "+r[2]+"。仅明确标为空白的汇总项按 0 试算。"))
    ];
    const split=Docs.data("C","review").rows.slice(0,4).map((r,i)=>entry([r[0],r[1],r[2]],position("review",i,2),
      i===3?"工资明细须待单位最终确认。":"费用分行保留。同名不能直接算作多名员工。",i===0||i===1,2));
    const checks=[
      check("核对标准",standard.length-wrong(standard)+" 人与基础表相符",
        "试算采用的基本工资合计 "+cash(p.base)+"。"+noBase.length+" 人缺工资基础表，含 "+p.rows.filter(r=>r.base===0).length+" 人标准暂为零。","salary",4,
        ["编号","暂用标准","基础表","差额或缺项"],standard,standard.findIndex(r=>r.flag)),
      check("考勤追溯","图 6 疑行与 "+missing[1]+" 缺图分开保留",
        "14 份转录仅 "+(time.length-1)+" 人有归属依据。补漏表不能用于证明原图身份。","attendance",1,
        ["编号","来源","原件","处理"],pictures),
      check("分表核查","23 个费用行 · 22 个唯一姓名",
        "9 月汇总与 8 月试算期间不同。复核同名分行，不重复计发。","review",5,
        ["分表","位置","原始记录"],split)
    ];
    const report=[
      finding(missing[1]+" 缺原图，标准暂列为零","补录表仅供考勤试算，不能据此认定工资为零。图 6 姓名不清的记录已单独保留。",1,extra,fill?"已按补录表试算":"补漏待核"),
      finding(noBase.length+" 人缺基础表",noBase.map(r=>r.id).join("、")+" 仍需补齐工资标准依据。",0,source("salary",missing[1],2),"依据不足"),
      finding("费用表按 22 人复核","后勤 6 人、形式外包 16 人。9 月汇总存在同名分行，8 月明细须单位定稿。",2,position("review",0,2),"月份待核")
    ];
    return {checks,report,amount:p.base,label:"基本工资合计",summary:p.rows.length+" 人 · 应发尚未确定",
      caveat:Office.projects.C?.batchRuleVersion ? "病假条款已修订。缺图、零标准和分表期间未核实前，基础合计不能作为应发或实发。" : "病假暂按病假天数的 20% 折算，有别于原文写法。缺图、零标准和分表期间未核实前，不能将基础合计当作应发或实发。"};
  }

  function model(code){
    const payroll=PayrollSteps.calculate(code);
    const result=({A:aChecks,B:bChecks,C:cChecks})[code](payroll,Office?.projects?.[code]?.decisions||{});
    result.checks.push({title:"核算报告",summary:result.summary,detail:result.label+" "+cash(result.amount)+"。"+result.report[0].text,key:"review"});
    return result;
  }
  const steps=code=>model(code).checks.map(({title,summary,detail,key})=>({title,summary,detail,key}));
  const resumeAt=code=>steps(code).length-1;
  const mounts=new WeakMap(),memory=new WeakMap();
  const svg=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" aria-hidden="true"><path d="'+path+'"/></svg>';
  const redact=s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");

  function mount(el,code,callbacks={}){
    mounts.get(el)?.();
    const read=()=>ProjectFlow.work(code,3);
    const box=document.createElement("div");
    box.className="au-sheet";
    const dialog=document.createElement("dialog");
    dialog.className="au-dialog";
    dialog.setAttribute("aria-label",code+" 公司核算报告");
    document.body.append(dialog);
    el.replaceChildren(box);
    let state=read(), data=model(code), last=data.checks.length-1;
    const prior=memory.get(el);
    let index=state.ready?last:state.step, selected, filter=false, pausedByDialog=false, disposed=false;
    if(prior?.code===code && prior.live===state.step && prior.dispatched===state.dispatched){
      index=prior.index; selected=prior.selected; filter=prior.filter;
    }
    const work=()=>data.checks[index];
    const issueCell=(value,marked,resolved)=>marked?'<strong class="'+(resolved?"au-kept":"au-alert")+'">'+redact(value)+'</strong>':redact(value);
    const button=(action,text,classes="")=>'<button type="button" data-au="'+action+'" class="'+classes+'">'+text+'</button>';
    const arrow=svg("M5 18 18 5M7 5h11v11");
    const expandIcon=svg("M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5");
    const collapseIcon=svg("M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4");
    const visible=()=>!state.dispatched||state.ready||state.active;
    function report(){
      const reviewed=!!(Office.projects[code]?.decisions?.[code==="A"?"meals":code==="B"?"deferred":"missing"]);
      const findings=data.report.map((q,i)=>{
        const decisionResolved=reviewed && i===0 || q.status.startsWith("已");
        return '<section class="au-finding"><header><h4>'+redact(q.title)+'</h4>'+
          (q.status?'<b class="'+(decisionResolved?'au-resolved':'au-issue')+'">'+redact(q.status)+'</b>':'')+'</header>'+
          '<p>'+q.text+'</p><div>'+button("check:"+q.step,"核查过程")+
          (q.ref?button("source:"+i,"查看原表"+arrow):"")+'</div></section>';
      }).join("");
      return '<article class="au-report" tabindex="0"><header><small>'+data.label+'</small><h2>'+cash(data.amount)+'</h2><p>'+data.summary+'</p></header>'+
        findings+'<p class="au-limit">'+data.caveat+'</p></article>';
    }
    function trace(selection){
      const payroll=PayrollSteps.calculate(code);
      const id=selection.values[0];
      const p=payroll.rows.find(r=>r.id===id);
      let label="复算依据",equation="";
      if(code==="A"){
        const parts=[
          "各岗位人数 × 对应基本工资",
          PayrollRecords.A.time.length+" 人 × 650 元 × 100%",
          PayrollRecords.A.time.length+" 人 × 600 元",
          PayrollRecords.A.time.length+" 人 × 500 元",
          activeA().nights+" 个夜班 · V"+activeA().version+" · 按员工适用单价合计",
          activeA().data.deductions.map(d=>"第 "+d[0]+" 行 "+d[2]+" 元").join(" ＋ "),
          "逐人按岗位基数 ÷ 21.75 × 法定加班天数取整"
        ];
        if(index===0&&p){
          label="预计应发";
          equation=[p.base,p.assessment,p.night,p.holiday].map(fmt).join(" ＋ ")+" − "+fmt(p.qualityDeduction)+" − "+fmt(p.absence)+" ＋ "+fmt(p.shared)+" ＝ "+fmt(p.gross);
        }
        if(index===1)equation=parts[selected]+" ＝ "+selection.values[2]+" 元";
        if(index===2&&p){
          label="年休核对";
          equation=p.absence ? fmt(p.qualityLeave)+" 元质量扣减 ＋ "+fmt(p.safetyLeave)+" 元安全扣减 ＝ "+fmt(p.absence)+" 元" :
            (p.received.map(r=>r.id+" 分入 "+fmt(r.amount)+" 元").join("，") || "本月没有扣减和核增。");
        }
        if(index===3){
          label="个人餐费";
          equation=activeA().data.meals.filter(r=>r[1]===id).map(r=>"G"+r[0]+"　"+fmt(r[6])).join(" ＋ ")+" ＝ "+fmt(data.mealAmount)+" 元";
        }
      } else if(code==="B"&&p){
        if(index===0){label="关联路径";equation=(p.onsite?"月薪基础":"原表")+"第 "+p.attendanceRow+" 行 → "+p.id+" → 费用表 X"+p.referenceRow+"　"+cash(p.reference);}
        if(index===1)equation=fmt(p.base)+" ÷ 21.75 ×（"+p.sick+" × 20% ＋ "+p.personal+" ＋ "+p.absent+"）＝ "+fmt(p.absence)+" 元";
        if(index===2){label="原始延付";equation="原表 CG"+p.attendanceRow+"　"+cash(p.deferred)+"　／　费用表 Y"+p.referenceRow+"　"+fmt(p.referenceDeferred);}
      } else if(code==="C"){
        if(index===0&&p){label="标准来源";equation="工资基础表 C"+p.sourceRow+"　"+cash(p.base)+"　／　"+(p.baseRow?"原表 B"+p.baseRow+"　"+cash(p.sourceBase):"无对应基础行");}
        if(index===2){label="分表人数";equation="后勤 6 人 ＋ 形式外包 16 人 ＝ 22 人";}
      }
      return equation?'<div class="au-proof"><small>'+label+'</small><p>'+redact(equation)+'</p></div>':"";
    }
    function table(){
      const item=work();
      const rows=item.items;
      const selection=rows[selected];
      const count=wrong(rows);
      const body=rows.map((r,i)=>filter&&!r.flag?"":'<tr data-row="'+i+'" aria-selected="'+(selected===i)+'">'+
        r.values.map((v,j)=>{
          const value=issueCell(v,r.flag&&j===r.cell,r.resolved);
          return '<td>'+(j===0?'<button type="button" data-au="row:'+i+'">'+value+'</button>':value)+'</td>';
        }).join("")+'</tr>').join("");
      return '<div class="au-check'+((filter?count:rows.length)<=6?" au-brief":"")+'"><header><div><h3>'+item.summary+'</h3><p>'+item.detail+'</p></div>'+
        (count&&count!==rows.length?button("filter",filter?"全部记录":"仅看问题 "+count):"")+'</header>'+
        '<div class="au-scroll" tabindex="0"><table><thead><tr>'+item.columns.map(c=>'<th>'+c+'</th>').join("")+'</tr></thead>'+
        '<tbody>'+body+'</tbody></table></div>'+
        '<div class="au-evidence">'+(selection?trace(selection)+'<div class="au-line"><p><b>'+redact(selection.values[0])+'</b>　'+redact(selection.text)+'</p>'+
          (selection.ref?button("source","查看原表"+arrow):"")+'</div>':"无可核对记录")+'</div></div>';
    }
    function actionBar(){
      if(state.waiting)return button("decision","回复阿岚","au-primary");
      if(state.active)return button("pause",state.paused?"继续核查":"暂停核查","au-primary");
      if(index<last)return button("next",index===last-1?"查看报告":"下一步","au-primary");
      return button("check:0","从头回看","au-primary");
    }
    function paint({keep=false}={}){
      if(disposed)return;
      const old=box.querySelector(".au-scroll,.au-report"), y=old?.scrollTop||0, x=old?.scrollLeft||0;
      if(!visible()){
        box.innerHTML='<div class="au-idle"><p>等待小财交接工资明细</p></div>';
        return;
      }
      const step=work();
      if(selected==null||!step.items?.[selected])selected=step.initial??0;
      const progress=data.checks.map((item,i)=>
        '<button type="button" data-au="check:'+i+'" '+(state.active&&i>state.step?'disabled':'')+
        ' aria-current="'+(i===index?"step":"false")+'"><span>'+("0"+(i+1)).slice(-2)+'</span>'+item.title+'</button>').join("");
      const mode=!state.dispatched?"复核预览":state.waiting?"待您确认":state.done?"已汇报":
        state.active?(state.paused?"已暂停":dialog.open?"阅读中":"核查中"):"回看";
      box.innerHTML='<div class="au-top"><span>'+code+' 公司　/　'+(code==='A'?activeA().period:'2026-08')+'</span><span>'+mode+'</span>'+
        button("expand",dialog.open?collapseIcon+"收起":expandIcon+"放大")+'</div>'+
        '<nav aria-label="核查步骤">'+progress+'</nav>'+
        (index===last?report():table())+
        '<footer>'+button("payroll","小财试算")+button("rules","小规规则")+actionBar()+'</footer>';
      const nav=box.querySelector("nav"), tab=nav.querySelector('[aria-current="step"]');
      nav.scrollLeft=tab.offsetLeft-(nav.clientWidth-tab.clientWidth)/2;
      const scroller=box.querySelector(".au-scroll,.au-report");
      if(keep){
        scroller.scrollTop=y;
        scroller.scrollLeft=x;
      } else if(index!==last){
        const row=box.querySelector('[aria-selected="true"]');
        if(row){
          scroller.scrollTop=row.offsetTop-(scroller.clientHeight-row.offsetHeight)/2;
          const mark=row.querySelector(".au-alert,.au-kept")?.parentElement;
          if(mark)scroller.scrollLeft=mark.offsetLeft+mark.offsetWidth-scroller.clientWidth+8;
        }
      }
    }
    function go(n){
      if(!Number.isInteger(n)||n<0||n>last||!visible()||(state.active&&n>state.step))return;
      if(state.active&&n!==state.step&&!state.paused)ProjectFlow.pauseWork(code,3,true);
      index=n;selected=null;filter=false;paint();
    }
    function refresh(){
      const old=state;
      state=read();
      data=model(code);
      const advance=state.step!==old.step||state.ready!==old.ready||state.waiting!==old.waiting||
        state.dispatched!==old.dispatched||state.active!==old.active||old.paused&&!state.paused;
      if(advance){
        index=state.ready?last:Math.min(last,state.step);
        selected=null;filter=false;
      }
      paint({keep:!advance});
    }
    const resize=readerZoom(box,"nav,.au-scroll,.au-report",()=>[index,selected,filter].join(":"));
    function expand(){
      if(dialog.open||disposed)return;
      const animate=resize(true);
      pausedByDialog=ProjectFlow.readWork(code,3,true);
      dialog.append(box);dialog.showModal();paint({keep:true});
      animate();
      box.querySelector('[data-au="expand"]')?.focus({preventScroll:true});
    }
    function collapse(){
      if(!dialog.open&&!pausedByDialog)return;
      const animate=resize(false);
      dialog.close();
      if(!disposed){
        el.replaceChildren(box);paint({keep:true});
        animate();
        box.querySelector('[data-au="expand"]')?.focus({preventScroll:true});
      }
      if(pausedByDialog){pausedByDialog=false;ProjectFlow.readWork(code,3,false);}
    }
    function leave(fn,...args){
      memory.set(el,{code,index,selected,filter,dispatched:state.dispatched,live:state.step});
      collapse();
      fn?.(...args);
    }
    box.onclick=e=>{
      const button=e.target.closest("[data-au]");
      const row=e.target.closest("[data-row]");
      if(!button&&!row)return;
      const [action,arg]=button?button.dataset.au.split(":"):["row",row.dataset.row];
      const k=Number(arg);
      if(action==="check")go(k);
      if(action==="next")go(index+1);
      if(action==="expand")dialog.open?collapse():expand();
      if(action==="decision"){collapse();callbacks.showDecision?.();}
      if(action==="pause"){
        ProjectFlow.pauseWork(code,3,!state.paused);
        refresh();
      }
      if(action==="filter"){
        filter=!filter;
        selected=filter?work().items.findIndex(r=>r.flag):work().initial;
        paint();
      }
      if(action==="row"){
        if(state.active&&!state.paused&&!dialog.open)ProjectFlow.pauseWork(code,3,true);
        selected=k;
        paint({keep:true});
        if(e.detail===0)box.querySelector('[data-au="row:'+k+'"]')?.focus({preventScroll:true});
      }
      if(action==="source"){
        const ref=arg==null?work().items[selected].ref:data.report[k].ref;
        leave(callbacks.showSource,ref.key,ref);
      }
      if(action==="rules"){
        const part=code==="A"&&index===1?[1,2,1,1,3,1][selected]:work().chapter;
        leave(callbacks.showRules,part||({A:7,B:5,C:4})[code]);
      }
      if(action==="payroll"){
        const step=code==="A"&&index===1?[0,1,1,1,2,3][selected]:
          ({A:[6,2,5,6,6],B:[0,2,4,4],C:[0,3,3,3]})[code][index];
        leave(callbacks.showPayroll,Math.min(step,PayrollSteps.steps(code).length-1));
      }
    };
    dialog.oncancel=e=>{e.preventDefault();collapse();};
    dialog.onclick=e=>{if(e.target===dialog)collapse();};
    function dispose(){
      disposed=true;collapse();dialog.remove();box.remove();mounts.delete(el);
    }
    memory.delete(el);
    paint();
    Object.assign(dispose,{go,refresh,expand,collapse});
    mounts.set(el,dispose);
    return dispose;
  }
  return {steps,resumeAt,mount};
})();
