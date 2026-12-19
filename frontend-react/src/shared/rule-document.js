import { activeA } from "../aPayroll.js";
import { readerZoom } from "./form-zoom.js";
import { Office } from "./office.js";
import { PayrollRecords } from "./records.js";
import { ProjectFlow } from "./flow.js";

// The issued document describes the masked August demonstration, never user uploads.
// Each numbered section keeps its source clause beside the corresponding evidence.
export const RuleDocument =  (() => {
  const types={A:"考勤与薪资核算规则",B:"薪资与最低保障规则",C:"考勤折算与费用结算规则"};
  const title=code=>code+" 公司 "+(code==="A"?activeA().period:"8 月")+types[code];
  const mounts=new WeakMap();
  const positions=new WeakMap();
  const money=value=>Number(value).toLocaleString("zh-CN",{maximumFractionDigits:2});
  const glyph=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
  const external=glyph("M6 18 18 6M7 6h11v11");
  const enlarge=glyph("M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5");
  const reduce=glyph("M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5");
  const number=i=>String(i).padStart(2,"0");

  function documentFor(code){
    const {B,C}=PayrollRecords;
    const decisions=Office?.projects?.[code]?.decisions||{};
    const groups=[];
    // link = [caption, key, focus]. Focus is either an issue or a precise Docs cell.
    function part(name,ref,body,link){
      groups.push({name,ref,body,link});
    }
    const paragraph=text=>"<p>"+text+"</p>";
    const math=text=>'<p class="rd-formula">'+text+'</p>';
    const note=(label,text)=>'<p class="rd-note'+(label.includes("待核")?" rd-unsettled":"")+'"><b>'+label+'</b>'+text+'</p>';
    let scope,formula,source;
    if(code==="A"){
      const run=activeA(), A=run.data, nights=run.nights;
      const cost=A.deductions.reduce((n,row)=>n+row[2],0);
      const current=A.meals.find(r=>r[0]===12)[6];
      const prior=A.meals.find(r=>r[0]===13)[6];
      scope="小文整理的 4 份资料覆盖 "+A.time.length+" 人。V"+run.version+" · "+run.note;
      formula="本月应发 ＝ 基本工资 ＋ 三项考核 ＋ 夜餐补助 − 质量扣款 − 休假考核 ＋ 年休核增";
      source="《A 单位算薪规则及薪资标准》、配置导入答案、优化版说明。原始班次由标注为 9 月的参考费用表推算，实际所属月份仍待核实。";
      part("岗位工资与三项考核","第 10、11、13、15 条",
        paragraph("门卫巡守员每月 3,000 元。宾馆服务员、综合服务岗和综合维修工每月 2,500 元。试用期人员只计基本工资。")+
        paragraph("三项考核满额共 1,750 元，含绩效 650 元、工作质量 600 元和安全考核 500 元。")+
        note("本期试算","11 人暂按正常在职试算，任职状态待核实。质量扣款按笔汇总，"+A.deductions.length+" 笔共 "+cost+" 元。"),
        ["扣款明细","deductions"]);
      part("客房指标与绩效","第 8 条",
        paragraph("散客用房 1 至 5 间按 10% 发放绩效，6 至 10 间按 33%，11 至 20 间按 66%，21 间及以上按 100%。")+
        math("本月 "+A.rooms+" 间，绩效按 650 × 100% ＝ 650 元／人计入。")+
        note("试算依据","本次暂按全员适用试算。没有散客用房时绩效为零，金额保留到分。"),
        ["月度指标 B2","rooms",{key:"rooms",rowIndex:0,column:1}]);
      part("班次与夜餐补助","第 1、2、7 条",
        paragraph("逐日考勤标注“夜”的日期计为夜班。轮班制的缺勤天数参照同期间日班的工作日。")+
        math(nights+" 个夜班 · 按适用单价 "+run.rate+" 元核算，共 "+money(run.allowance)+" 元夜餐补助")+
        note("试算依据","逐日班次由参考结果推算，夜班以更正后的汇总数为准。工作日暂按周一至周五。"),
        ["月度考勤","attendance"]);
      part("年休考核与同岗分摊","第 3 条",
        math("休假考核 ＝ 600 ÷ 21.75 × 年休天数 ＋ 500 ÷ 21.75 × 年休天数")+
        paragraph("质量和安全两项分别扣减。再把扣减额平分给同岗位的其他员工，计入年休核增。综合服务岗不参加分摊。")+
        note("试算依据","两项各自取到分再合计，按编号顺序分摊，尾差归同岗最后一人。10 天扣 505.75 元，13 天扣 657.47 元。"),
        ["年休折算","attendance",{key:"attendance",rowIndex:A.time.findIndex(r=>r[4]>0),column:4}]);
      part("病事假与入离职折算","第 4 至 6、15 条",
        math("病假少于 5 天，扣款 ＝（基本工资 ＋ 三项考核合计 × 80%）÷ 21.75 × 病假天数")+
        paragraph("事假少于 5 天，按基本工资与三项考核合计除以 21.75，再乘事假天数。")+
        paragraph("超过 5 天，三项考核全扣，基本工资按缺勤天数折算扣除。试用期入职首月未满勤只折算基本工资。离职未满勤按基本工资与三项考核合计折算。")+
        note("边界待核","原文同时使用“5 天以上”和“5 天以下”，恰好 5 天的扣款方式须另行确认。"));
      part("法定节假日加班","第 12 条",
        paragraph("门卫巡守员按基本工资，宾馆服务员和综合维修工按最低工资标准。适用基数除以 21.75，再乘法定加班天数，结果取整。")+
        note("试算依据","最低工资参数为 2,660 元，倍率为 1。本期法定加班均为 0 天。"),
        ["法定加班天数","attendance",{key:"attendance",rowIndex:0,column:5}]);
      part("个人餐费与季度餐补","第 9、14、16 条",
        paragraph("按用餐表 G 列核对个人缴纳金额，H 列单独记录餐补。餐补每季度结算一次，早餐每次 4.4 元、中餐 12.3 元、晚餐 7.3 元。")+
        paragraph("第 9 条写明用餐费用合并计税、支付第三方。本轮仅标记费用属性，不执行计税或付款。")+
        math("同一人 G12 当期 "+current+" 元 ＋ G13 跨期 "+prior+" 元 ＝ "+money(current+prior)+" 元")+
        note(decisions.meals?"已单列":"归属待核",decisions.meals?
          "按本次决定将跨期补扣单列。实际所属期仍须原件核实。":"请小审核对 G13 跨期补扣所属月份。两笔餐费均不改变本月应发。"),
        ["用餐明细 G13","meals",{key:"meals",rowIndex:A.meals.findIndex(r=>r[0]===13),column:6}]);
    } else if(code==="B"){
      const onsite=B.filter(r=>r[2]==="驻场");
      const diffs=B.filter(r=>r[16]>0 && r[19]==null);
      const total=diffs.reduce((n,r)=>n+r[16],0);
      scope="按编号关联 "+(B.length-onsite.length)+" 名原表员工和 "+onsite.length+" 名驻场人员。两组分别核算，再与费用表比对。";
      formula="应发核对 ＝ 当月工资组成 − 缺勤应扣 ＋ 保障补差 − 延期支付";
      source="《B 单位算薪规则》、薪资规则配置、试算资料说明。参考费用表存在月份标注差异，所属期须复核。";
      part("当月工资组成","第 1、2 条及原表对应列",
        paragraph("取 BH 底薪、BP 岗位津贴、BQ 年资、BT 当月绩效，另加 BV 福利、BW 当月调整、BX 素质加分与 BY 体检。I 列用于识别岗位。")+
        note("排除项","BU 半年绩效仅供查阅。个人缴费参考 AQ 既定扣款，本次不核算社保、公积金、个税或实发。"),
        ["薪资原表","attendance"]);
      part("底薪和缺勤","第 2 条及暂用扣款比例",
        math("缺勤应扣 ＝ 底薪 ÷ 21.75 ×（病假天数 × 20% ＋ 事假天数 ＋ 旷工天数）")+
        note("试算依据","BH 已按当月在岗期间折算，BD 不在岗天数仅核查，不再扣一次。"),
        ["缺勤字段","attendance",{key:"attendance",rowIndex:0,column:12}]);
      part("最低保障与补差","第 3 至 6 条",
        paragraph("业务主任保障额为 5,000 元。普通员工按当地标准，本期参考 AV 列。月中入离职、未满一个月的人按实际工资核算，不补差。")+
        paragraph("低于保障额时先取消延期支付，再算剩余差额。病事假导致的补差列入 AW，不再追收。考勤正常、绩效未达标的补差列入 AX，留待后续补扣。"),
        ["保障与补差列","salary",{key:"salary",rowIndex:0,column:8}]);
      part("驻场按月薪核算","规则末段",
        paragraph("7 个地区中，2 人标准为 5,500 元，1 人为 6,465 元，4 人为 5,000 元。服务打包费用不作为个人工资。")+
        math("7 人固定月薪合计 "+money(onsite.reduce((n,r)=>n+r[3],0))+" 元")+
        (Office.projects.B?.onsiteSupplied ? note("补件已核对","7 人均为满月出勤，本月延付 0 元。") : note(decisions.onsite?"已按满月试算":"实际出勤待核","暂按满月、当月延付 0 元试算。实际出勤和延付金额仍须核实。")),
        ["驻场月薪标准","onsite",{key:"onsite",rowIndex:0,column:4}]);
      part("延付与参考表差异","第 7 条",
        paragraph("原表 CG 为本月延付输入，费用表 Y 为对照。参考表空白不能直接认定为已取消延付。")+
        note(decisions.deferred?"已保留差异":"复核事项",diffs.length+" 笔原表各列 500 元，合计 "+money(total)+" 元，参考表对应位置为空白。原表保持不变。"),
        ["延付核对","review",{key:"review",rowIndex:B.indexOf(diffs[0]),column:3}]);
    } else {
      scope="14 份考勤转录与 22 人的基本工资标准分开核对。原图中的遮挡对象不纳入本次核算。";
      formula="考勤调整后工资 ＝ 基本工资 ＋ 法定加班工资 − 事假扣款 − 病假扣款";
      source="《C 单位算薪规则》、薪资规则配置、试算资料说明、14 份原图核对记录。仅展示脱敏转录。";
      part("考勤归属与空白字段","第 1 条",
        paragraph("按图号、原图序号逐条核对。仅当转录明确记录汇总格为空时才按 0 试算，未转录、缺图、无法辨认的字段保留原状。")+
        note(decisions.unassigned?"已保留未归属":"归属待核","图 6 序号 6 的姓名无法辨认，单列保留，不匹配到其他员工。"),
        ["原图 6 转录","attendance",{key:"attendance",rowIndex:C.time.findIndex(r=>r[0]===6&&r[2]===6),column:1}]);
      part("法定加班和事假","第 2 条",
        math("日工资 ＝ 基本工资 ÷ 21.75")+
        paragraph("法定节假日加班按日工资的 3 倍乘加班天数。事假按日工资乘事假天数全额扣减。")+
        note("范围","普通加班、年假等原始字段保留供核查。缺少计价规则的项目不套用其他公司的标准。"),
        ["考勤汇总","attendance"]);
      part("病假扣款","第 2 条及试算依据",
        math("本次病假扣款 ＝ 日工资 × 病假天数 × 20%")+
        (Office.projects.C?.batchRuleVersion ? note("V"+Office.projects.C.batchRuleVersion+" 已生效","已按客户回函修订，病假扣款按病假天数计算。") : note("原文待核","病假条款的公式引用了事假天数。先按病假天数试算，实际扣款依据仍待单位确认。")));
      part("独立补漏与基础标准","考勤补录表及工资标准",
        paragraph("C-012 未找到可确认的考勤原图，与图 6 的未归属记录没有对应依据。")+
        note(decisions.missing?"已按补录表试算":"补录待核","独立补漏表的法定加班、病假、事假均暂列 0 天。基本工资暂列 0 元，仍须向单位核实。"),
        ["独立补漏表","missing",{key:"missing",rowIndex:0,column:2}]);
      part("费用分表与结算","第 3 条",
        paragraph("原文以 9 月为例，22 人分为后勤 6 人和形式外包 16 人。两类分别结算，合并开票。")+
        note("本期试算","本期按 8 月基础资料整理，不另设固定津补贴。分组和调整后的工资明细以单位最终确认为准。"),
        ["费用分表","review"]);
    }
    return {scope,formula,groups,source};
  }

  function mount(el,code,{showSource}={}){
    mounts.get(el)?.();
    const reader=document.createElement("section");
    reader.className="rd-reader";
    reader.setAttribute("aria-label",title(code));
    const dialog=document.createElement("dialog");
    dialog.className="rd-dialog";
    dialog.setAttribute("aria-label",title(code));
    document.body.append(dialog);
    el.replaceChildren(reader);
    const context=()=>JSON.stringify([Office?.projects?.[code]?.decisions,Office?.projects?.[code]?.batchRuleVersion]);
    let version=context(), current, paused=false, closed=false;
    reader.innerHTML='<header class="rd-toolbar"><span class="rd-label">小规核对</span>'+
      '<label class="rd-choose"><select aria-label="跳转规则章节"></select>'+glyph("m7 10 5 5 5-5")+'</label>'+
      '<button type="button" data-rd-expand></button></header>'+
      '<div class="rd-page"><nav aria-label="规则目录"></nav><article tabindex="0" aria-label="规则正文"></article></div>';
    const select=reader.querySelector("select"), nav=reader.querySelector("nav");
    const paper=reader.querySelector("article"), toggle=reader.querySelector("[data-rd-expand]");
    const progress=()=>Math.max(0,...Array.from(paper.querySelectorAll("[data-rd-part]"),(s,i)=>
      s.getBoundingClientRect().top<=paper.getBoundingClientRect().top+50 ? i+1 : 0));
    // At the foot of a long document several headings may share the same
    // maximum scroll position. Keep the user's target until they move away.
    let jump;
    function mark(){
      if(jump && Math.abs(jump.top-paper.scrollTop)>1) jump=null;
      const bottom=paper.scrollTop>0 && paper.scrollHeight-paper.scrollTop-paper.clientHeight<=2;
      select.value=String(jump?.section ?? (bottom?nav.children.length-1:progress()));
      for(const b of nav.children)b.setAttribute("aria-current",b.dataset.page===select.value?"location":"false");
    }
    function go(n){
      const dest=paper.querySelector('[data-rd-part="'+n+'"]');
      paper.scrollTop=dest ? paper.scrollTop+dest.getBoundingClientRect().top-paper.getBoundingClientRect().top-8 : 0;
      jump={section:n,top:paper.scrollTop};
      mark();
    }
    function paint(){
      const y=paper.scrollTop;
      current=documentFor(code);
      const names=["总览",...current.groups.map(g=>g.name),"编制依据"];
      select.innerHTML=names.map((name,i)=>'<option value="'+i+'">'+(i?number(i)+"　":"目录　")+name+'</option>').join("");
      nav.innerHTML=names.map((name,i)=>'<button type="button" data-page="'+i+'"><span>'+number(i)+'</span>'+name+'</button>').join("");
      paper.innerHTML='<div class="rd-inner"><header><div class="rd-meta"><span>'+code+' 公司　／　'+(code==='A'?activeA().period:'2026-08')+'</span><span>本期薪资规则</span></div>'+
        '<h2>'+types[code]+'</h2><p>'+current.scope+'</p><div class="rd-lead">'+current.formula+'</div></header>'+
        current.groups.map(({name,ref,body,link},i)=>
          '<section data-rd-part="'+(i+1)+'"><h3><span>'+number(i+1)+'</span>'+name+'</h3>'+body+
          '<footer><span>'+ref+'</span>'+(link&&showSource?'<button type="button" data-rd-source="'+i+'">查看'+link[0]+external+'</button>':'')+'</footer></section>').join("")+
        '<section data-rd-part="'+(names.length-1)+'" class="rd-basis"><h3>编制依据</h3><p>'+current.source+'</p></section></div>';
      paper.scrollTop=y;
      mark();
    }
    function refresh(){
      if(closed || version===context()) return;
      version=context();
      paint();
    }
    function controls(){
      toggle.innerHTML=dialog.open ? reduce+"收起" : enlarge+"放大阅读";
      toggle.setAttribute("aria-expanded",dialog.open);
    }
    const transition=readerZoom(reader,"nav",()=>select.value);
    function resize(opening) {
      const section=Number(select.value);
      const animate=transition(opening);
      const target=paper.querySelector('[data-rd-part="'+section+'"]');
      const offset=target ? target.getBoundingClientRect().top-paper.getBoundingClientRect().top : -paper.scrollTop;
      return () => {
        controls();
        paper.scrollTop=target ? paper.scrollTop+target.getBoundingClientRect().top-paper.getBoundingClientRect().top-offset : -offset;
        jump={section,top:paper.scrollTop};
        mark();
        toggle.focus({preventScroll:true});
        animate();
      };
    }
    function expand(){
      if(dialog.open || closed) return;
      const done=resize(true);
      paused=!!ProjectFlow?.readRules?.(code,true);
      dialog.append(reader);
      dialog.showModal();
      done();
    }
    function collapse(){
      if(!dialog.open && !paused) return;
      const done=resize(false);
      if(dialog.open)dialog.close();
      if(!closed){
        el.replaceChildren(reader);
        done();
      }
      if(paused){paused=false;ProjectFlow?.readRules?.(code,false);}
    }
    function progressEvent(event){ if(event.detail?.code===code) refresh(); }
    function dispose(){
      if(closed)return;
      closed=true;
      window.removeEventListener("office:progress",progressEvent);
      collapse();
      dialog.remove();
      reader.remove();
      mounts.delete(el);
    }
    dialog.oncancel=e=>{e.preventDefault();collapse();};
    dialog.onclick=e=>{if(e.target===dialog) collapse();};
    toggle.onclick=()=>dialog.open?collapse():expand();
    select.onchange=()=>go(Number(select.value));
    nav.onclick=e=>{
      const button=e.target.closest("button");
      if(button)go(Number(button.dataset.page));
    };
    paper.onscroll=mark;
    paper.onclick=e=>{
      const button=e.target.closest("[data-rd-source]");
      if(!button || !showSource)return;
      const i=Number(button.dataset.rdSource);
      const [,key,focus]=current.groups[i].link;
      positions.set(el,{code,section:i+1});
      collapse();
      showSource(key,focus);
    };
    paint();controls();
    const previous=positions.get(el);
    positions.delete(el);
    if(previous?.code===code)go(previous.section);
    window.addEventListener("office:progress",progressEvent);
    Object.assign(dispose,{expand,collapse,refresh,go});
    mounts.set(el,dispose);
    return dispose;
  }
  return {title,mount,expand:el=>mounts.get(el)?.expand()};
})();
