import { activeA } from "../aPayroll.js";
import { icon } from "./ui.js";
import { Office } from "./office.js";
import { PayrollRecords } from "./records.js";
import { IntakeData } from "./intake-data.js";

// Read-only, de-identified source views. Row and column references refer to
// the source files, not the page or sort order of the current view.
export const Docs =  (() => {
  const { A, B, C } = PayrollRecords;
  // The browser supplies its own reader. Server-side document checks can
  // still load the sheet definitions without mounting React or a dialog.
  let preview;
  const setPreview = reader => { preview = reader; };
  const days = Array.from({ length: 31 }, (_, i) => (i + 1) + "日");
  const alias = "脱敏编号";
  const catalogs = { A: [], B: [], C: [] };
  function add(code, role, key, title, summary, source, note, columns, rows, options = {}) {
    catalogs[code].push({code, role, key, title, summary, source, note, columns, rows, ...options});
  }
  function rules(code, title, source, rows) {
    add(code, 1, "rules", title, "本期薪资规则", source,
      "以下为本期适用条款。试算依据和待核事项请与单位确认。",
      ["依据", "项目", "本期处理"], rows, { text: true });
  }
  const aPath = "A单位优化数据 / 当期业务数据 / 2026-08 / ";
  const aSource = sheet => aPath + "A单位_2026-08_" + sheet + ".xlsx · " + sheet;
  add("A", 0, "attendance", "月度考勤表", "11 人 · 61 个夜班", aSource("考勤"),
    "逐日班次根据参考结果推算，请与原始考勤核对。F 至 AJ 为 1 至 31 日，年休按周一到周五折算。",
    ["行", alias, "D 班制", "夜班", "年休折算", "E 法定加班", ...days], A.time,
    { filters: { "有夜班": r => r[3] > 0, "有年休": r => r[4] > 0 }, dayAt: 6 });
  add("A", 0, "meals", "用餐明细", "12 笔 · 1 笔跨期", aSource("用餐"),
    "第 12 行个人餐费 84 元，第 13 行暂列跨期补扣 104 元，请核实所属月份。G 列为个人缴纳，H 列为独立餐补，均与应发分开。",
    ["行", alias, "归属", "D 早餐", "E 中餐", "F 晚餐", "G 个人餐费", "H 补贴", "I 合计"],
    A.meals, { filters: {"跨期人员": r => r[1] === "A-011"}, flag: r => r[2] === "跨期待核", amount: [6,7,8] });
  add("A", 0, "deductions", "质量扣款", "3 笔 · 共 60 元", aSource("扣款"),
    "按员工汇总原始扣款行。第 2、3 行为两笔独立扣款，各扣 20 元。",
    ["行", alias, "D 扣款金额", "E 事由"], A.deductions, {amount:[2]});
  add("A", 0, "rooms", "月度指标", "散客用房 797 间", aSource("月度指标"),
    "规则第 8 条，21 间及以上发放 100% 绩效。本次暂按全员适用试算。",
    ["行", "A 指标", "B 数值", "C 单位", "D 所属期", "E 范围"], [[2, "散客房间数", A.rooms, "间", "2026-08", "公司"]]);
  rules("A", "薪资标准与折算", "A单位优化数据 / 公司基础资料 / A单位算薪规则及薪资标准.docx · A单位_配置导入答案.json", [
    ["第 11 条", "基本工资", "门卫巡守 3,000 元，其余岗位 2,500 元。"],
    ["第 8、10、13 条", "考核工资", "绩效 650 元，工作质量 600 元，安全 500 元。按本月指标全额计绩效。"],
    ["第 7 条", "夜餐补助", "夜班数 × 15 元。"],
    ["第 3 条", "年休考核", "工作质量和安全工资分别除以 21.75，再乘折算天数，扣减后平分给同岗其他人员，综合岗不分摊。"],
    ["试算依据", "分位处理", "分项到分，按编号顺序分配，余分归同岗末人。班制和任职状态待核。"],
    ["第 14、16 条", "用餐", "个人餐费看 G 列，季度餐补按月另列。跨期 104 元尚待确认。"]
  ]);
  add("A", 2, "salary", "应发工资试算", "预计应发 ¥50,105", "考勤表、员工档案及扣款明细",
    "基本工资＋三项考核＋夜餐－质量扣款－休假考核＋同岗核增。《A单位导入阻断问题答案表》逐人对账 G6:H16 已核对。参考费用表标为 9 月，8 月班次据此推算，所属月份仍待核实。",
    ["考勤行", alias, "岗位", "预计应发", "基本工资", "绩效", "工作质量", "安全", "夜餐", "质量扣款", "休假扣减", "年休核增", "主数据行", "对账行", "G 原表应发"],
    A.salary, {amount:[3,4,5,6,7,8,9,10,11,14], filters: {"有扣款": r => r[9] > 0, "有休假扣减": r => r[10] > 0}, total:3});
  add("A", 3, "review", "跨期餐费核对", "84 ＋ 104 元 · 待核", aSource("用餐"),
    "A-011 的个人餐费若纳入跨期补扣合计 188 元，8 月应发仍为 50,105 元。归属待核，跨期金额不并入当期餐次。",
    ["行", alias, "归属", "G 个人缴纳", "H 餐补", "I 合计"], A.meals.filter(r => r[1] === "A-011").map(r => [...r.slice(0,3),...r.slice(6)]),
    {amount:[3,4,5], flag:r=>r[0]===13, total:3});

  const bSource = "B单位发来薪资表.xlsx · 领航";
  const bRef = "B单位费用表（领航制表）.xlsx · 202608费用表";
  const bSim = "B单位_202608_模拟基础输入.xlsx";
  const bCols = ["原表行", alias, "I 岗位", "BH 底薪", "BP 岗位津贴", "BQ 年资", "BT 当月绩效", "BU 半年绩效", "BV 福利", "BW 调整", "BX 素质", "BY 体检", "BD 不在岗", "BE 病假", "BF 事假", "BG 旷工", "CG 本月延付"];
  const onsite = B.slice(252);
  const changed = r => r[16] !== (r[19] || 0);
  add("B", 0, "attendance", "单位薪资原表", "252 人 · 91 人延付", bSource + " · 第 18–269 行",
    "按工号匹配，员工编号已脱敏。BD 与假别为天数。底薪已折算，半年绩效仅展示，CG 延付合计 45,500 元。",
    bCols, B.slice(0,252).map(r => r.slice(0,17)), {amount:[3,4,5,6,7,8,9,10,11,16],filters:{
      "有延付": r=>r[16]>0, "不在岗":r=>r[12]>0, "有缺勤":r=>r[13]+r[14]+r[15]>0, "业务主任":r=>r[2]==="业务主任"}});
  rules("B","工资项目与保障标准","B单位算薪规则.docx · B单位可执行算薪配置.json",[
    ["原表", "底薪与绩效", "BH 底薪已折算。按 BP 岗位津贴、BQ 年资、BT 当月绩效及 BV 至 BY 累加，BU 半年绩效另列。"],
    ["试算依据", "缺勤", "按 21.75 折算，病假扣 20%，事假、旷工扣 100%。不按 BD 再次扣减。"],
    ["试算依据", "延付与保障", "以 CG 延付为输入，需补差时先取消延付。按 AV 参考保障，主任 5,000 元，中途入离职不补差。"],
    ["规则末段", "驻场月薪", "按城市工资标准核算，暂按满月出勤、本月延付 0 元试算。"],
    ["参考费用表", "既定扣款", "AQ 沿用参考费用表金额，未重新核算个税与实发。"]
  ]);
  add("B", 2, "salary", "全员薪资对照", "259 人 · 参考应发 ¥2,785,709.77", bSource + " × " + bRef,
    "前 252 人来自原表，后 7 人来自驻场月工资基础，均按工号对应费用表 X。驻场底薪列显示固定月薪，延付暂按 0 元试算。X 为参考应发。",
    ["来源行", alias, "岗位", "X 参考应发", "CG 延付", "Y 参考延付", "费用表行", "AQ 既定扣款", "AV 保障", "AW 补差", "AX 待补扣", "O 缺勤应扣", "缴费基础行", ...bCols.slice(3,16)],
    B.map(r=>[...r.slice(0,3),r[18],r[16],r[19],r[17],...r.slice(20),...r.slice(3,16)]),
    {amount:[3,4,5,7,8,9,10,11,13,14,15,16,17,18,19,20,21],total:3,filters:{
      "原表延付":r=>r[4]>0,"参考延付":r=>r[5]>0,"延付差异":r=>r[4] !== (r[5]||0),"驻场":r=>r[2]==="驻场","补差":r=>r[9]>0||r[10]>0}});
  add("B", 2, "onsite", "驻场月薪标准", "7 人 · 月薪合计 ¥37,465", bSim + " · 驻场月工资基础",
    "工资标准按 7 个城市分别匹配，驻场员工暂按满月出勤、延付 0 元试算，请补充考勤和延付记录。城市名以序号代替，未采用打包费用。",
    ["行",alias,"D 城市","F 月工资","G 本月延付","出勤","费用表行","X 参考应发"],
    onsite.map((r,i)=>[r[0],r[1],"城市 "+(i+1),r[3],r[16],"暂按满月",r[17],r[18]]),{amount:[3,4,7],total:3});
  add("B", 3, "review", "延付差异核对", "91 人与 85 人 · 6 笔差异", bSource + " × " + bRef,
    "原表 CG 共 45,500 元，参考 Y 共 42,500 元。6 行 CG 各 500 元而 Y 未填，空白不代表已取消。本表仅标出差异。费用表表头另有 7 月日期，待核。",
    ["来源行",alias,"CG 原延付","Y 参考延付","核对","费用表行","X 参考应发","AW 补差","AX 待补扣"],
    B.map(r=>[r[0],r[1],r[16],r[19],changed(r)?"待核":r[2]==="驻场"?"驻场试算":"一致",r[17],r[18],r[22],r[23]]),
    {amount:[2,3,6,7,8],filters:{"仅差异":r=>r[2]>0&&r[3]==null,"有延付":r=>r[2]>0,"驻场":r=>r[4]==="驻场试算"},flag:r=>r[4]==="待核"});

  add("C", 0, "attendance", "考勤纸质转录", "14 张图 · 21 人与 1 条待归属", "原图核对资料 · 01–14 考勤原图核对.json",
    "已校验 14 张图的文件摘要。图 6 序号 6 不归入任何员工。空白为明确标空，— 表示未转录。只还原已记录的逐日格，不显示原图、姓名或签名。",
    ["图号",alias,"序号","法定加班","病假","事假","出勤","年假","年假时长","日常加班","补假","调休","大夜",...days],
    C.time, {paper:true,dayAt:13,flag:r=>r[1]==="待归属",filters:{"待归属":r=>r[1]==="待归属","有逐日记录":r=>r.slice(13).some(Boolean),
      ...Object.fromEntries(Array.from({length:14},(_,i)=>["原图 "+(i+1),r=>r[0]===i+1]))}});
  add("C",0,"missing","独立补漏表","1 人 · 仅供试算","C单位_202608_模拟缺漏考勤.csv",
    "C-012 没有可确认的原图，3 项暂按 0 天试算。该行和图 6 待归属行没有对应关系。",
    ["行",alias,"法定加班","病假","事假","依据"],[[...C.missing,"单独补录"]],{flag:()=>true});
  rules("C","考勤工资规则","C单位算薪规则.docx · C单位可执行算薪配置.json",[
    ["第 1 条","本单位范围","马赛克人员不纳入，图 6 序号 6 独立保留。"],
    ["第 2 条","法定加班与事假","基本工资除以 21.75，法定加班按 3 倍增加，事假按 1 倍扣减。"],
    ["试算依据","病假扣款","原文写成事假天数。本轮暂按病假天数 × 日工资 × 20% 扣减，待确认。"],
    ["试算依据","空白处理","仅明确标为空白的汇总项按 0 试算。缺图、遮挡和无法辨认的内容不补零。"],
    ["第 3 条","费用分表","后勤和形式外包分别结算、合并开票，工资明细待单位定稿。"]
  ]);
  add("C",2,"salary","基础工资核对","22 人 · 基本工资暂计 ¥91,320","C单位_202608_模拟基础输入.xlsx × 工资基础数据.xlsx · 工资基础标准",
    "19 人有基础表，另 3 人暂按登记金额试算。H 为 9 月汇总参考列，C-006 借用 H8。C-012 缺少考勤记录，基本工资暂列 0 元。合计为基础标准，尚未确定应发。",
    ["试算行",alias,"C 暂用标准","原图依据","基础行","B 基础标准","参考费用表"],
    C.salary,{amount:[2,5],total:2,filters:{"无基础表":r=>!r[4],"零标准":r=>r[2]===0,"可核原图":r=>r[3]!=="缺原图"},flag:r=>!r[4]||r[1]==="C-006"});
  add("C",3,"review","分表与未决事项","后勤 6 人 · 形式外包 16 人","费用表模板 / 2026年09月.xls · 9 月汇总、后勤、形式外包、工资明细",
    "工资所属期为 8 月，费用表为 9 月。同名费用分行保留原样，不能按 23 人计发。多轮应发调整须保留前后版本。",
    ["来源","项目","核对结果"],[
      ["9月汇总","B5:B27","23 个姓名行，22 个唯一姓名。B10 与 B11 同名。"],
      ["后勤","费用明细","7 行、6 个唯一姓名，B11 与 B12 同名。"],
      ["形式外包","费用明细","16 行、16 个唯一姓名。"],
      ["工资明细","应发核对","22 人，等待单位确定数据后再制表。"],
      ["图 6","序号 6","姓名不清。该行与缺图员工的补录资料分开保留。"],
      ["补漏表","C-012","基本工资暂为零，仍需本人标准和原始考勤依据。"]
    ],{text:true});

  // A pending finding and a recorded decision point to the same immutable cells.
  const findings = {
    meals: {code:"A",key:"meals",label:"用餐表 G13 · 跨期餐费", resolved:"已单列"},
    onsite: {code:"B",key:"onsite",label:"驻场月工资基础 F2:G8", resolved:"已按满月试算"},
    deferred: {code:"B",key:"review",label:"延付差异 · 6 笔",resolved:"已保留差异"},
    unassigned: {code:"C",key:"attendance",label:"图 6 · 序号 6 · 姓名",resolved:"已保留未归属"},
    missing: {code:"C",key:"missing",label:"补漏表 C2:E2 · C-012",resolved:"已按补录表试算"},
  };
  function evidence(issue) {
    const meta=findings[issue];
    return meta ? {key:meta.key, focus:issue, label:meta.label} : null;
  }
  function pending(code) {
    const project=Office?.projects?.[code];
    if(code==="B" && project?.awaitingInput && !project.onsiteSupplied) return "onsite";
    if(code==="C" && project?.awaitingInput && !project.batchRuleVersion) return "sick";
    if(!project?.waiting) return null;
    return Object.keys(findings).find(key=>findings[key].code===code && !project.decisions?.[key]);
  }
  function known(code,issue) {
    return pending(code)===issue || !!Office?.projects?.[code]?.decisions?.[issue];
  }
  // Project approved monthly adjustments into the same grid and CSV export.
  // Source coordinates continue to point at the unedited August documents.
  function aView(doc,run=activeA()) {
    const {data,period,version,batch,meal}=run;
    const latest=run.changes.at(-1);
    const d={...doc, period, source:period+" · V"+version+" · 第 "+batch+" 批　"+doc.source};
    const note=(run.blocker ? run.blocker+"，下表仅供预览。" : "")+run.note+(latest?" 最近更正 "+latest.edits.map(e=>e.id).join("、")+"，详见交接记录。":"");
    if(d.key==="attendance") {
      const overrides=run.employees.filter(e=>e.updated).map(e=>e.id+" "+e.originalNights+" → "+e.nights+" 班");
      const columns=period==="2026-09" ? d.columns.map((label,i)=>i>=d.dayAt?"8/"+(i-d.dayAt+1):label) : d.columns;
      return {...d,columns,rows:data.time,summary:"11 人 · "+run.nights+" 个夜班",
        note:note+" 逐日列为 8 月推算班次，核算以夜班汇总列为准。"+overrides.join("，")};
    }
    if(d.key==="meals" || d.key==="review") {
      const rows=d.key==="meals"?data.meals:data.meals.filter(r=>r[1]==="A-011").map(r=>[...r.slice(0,3),...r.slice(6)]);
      return {...d,rows,summary:d.key==="meals"?d.summary:"84 ＋ "+meal+" 元 · 待核",
        note:"8 月原件 G13 为 104 元。本期 G12 为 84 元，G13 为 "+meal+" 元。跨期单列后个人餐费共 "+decimal.format(84+meal)+" 元，应发不变。"};
    }
    if(d.key==="rooms") return {...d,rows:[[2,"散客房间数",data.rooms,"间",period,"公司"]],note:note+" "+d.note};
    if(d.key==="salary") return {...d,rows:data.salary,summary:"预计应发 ¥"+decimal.format(run.total),
      note:note+" 夜餐合计 "+decimal.format(run.allowance)+" 元。G 列保留 8 月原表应发作对照。"};
    if(d.key==="rules") return {...d,summary:"V"+version+(run.blocker?" · 待核对":" · 适用规则"),note,
      rows:d.rows.map(r=>r[1]==="夜餐补助"?[r[0],r[1],"夜班数 × "+run.rate+" 元。"]:r[1]==="用餐"?[r[0],r[1],"个人餐费看 G 列，季度餐补按月另列。跨期 "+meal+" 元尚待确认。"]:r)};
    return d;
  }
  function currentDocument(d,run) {
    if(d.code==="A") d=aView(d,run);
    const confirmed=Office?.projects?.[d.code]?.decisions || {};
    const id=d.code+"/"+d.key;
    const project = Office?.projects?.[d.code];
    if (id==="C/rules" && project?.batchRuleVersion) return {
      ...d, summary:"V"+project.batchRuleVersion+" · 8 月已生效",
      note:"第 2 条已按客户回函修订，按病假天数扣减。",
      rows:d.rows.map(r=>r[1]==="病假扣款"?["第 2 条",r[1],"病假天数 × 日工资 × 20%。"]:r),
    };
    if (id==="B/onsite" && project?.awaitingInput && !project.onsiteSupplied) return {
      ...d, summary:"7 人 · 考勤待补", note:"月薪标准已匹配。请补齐 7 人的驻场考勤，并核实当月延付后再计算。",
      rows:d.rows.map(r=>r.map((v,i)=>i===5?"缺出勤记录":v)),
    };
    if (project?.onsiteSupplied) {
      if (id==="B/onsite") return {...d, summary:"7 人 · 已补齐考勤 ¥37,465",note:"补交的 7 人考勤均为满月出勤，本月延付 0 元。",
        rows:d.rows.map(r=>r.map((v,i)=>i===5?"满月已核":v))};
      if (id==="B/salary") return {...d,note:"原表 252 人，另 7 人按补件满月出勤和延付 0 元核对。X 为费用表参考应发。"};
      if (id==="B/rules") return {...d,rows:d.rows.map(r=>r[1]==="驻场月薪"?[r[0],r[1],"按城市工资标准核算。考勤已补齐，满月出勤，本月延付 0 元。"]:r)};
    }
    if (id==="B/review") {
      const state=confirmed.deferred ? "已保留" : known("B","deferred") ? "待核" : "空白";
      return {...d,summary:known("B","deferred") ?
        (confirmed.deferred ? "保留 6 笔差异" : "91 人与 85 人 · 6 笔差异") : "原表 CG 与费用表 Y",
        rows:d.rows.map(row=>row[4]==="待核" ? row.map((v,j)=>j===4?state:v) : row)};
    }
    if (!pending(d.code) && !Object.keys(confirmed).length) {
      const summary = {
        "A/meals":"12 笔 · 当期及跨期",
        "A/review":"第 12、13 行 · 个人餐费",
        "C/attendance":"14 张图 · 22 条转录",
        "C/review":"分表与工资明细",
      }[id] || d.summary;
      return {...d, summary, title:id==="C/review" ? "费用分表" : d.title};
    }
    if (confirmed.meals && id==="A/rules")
      return {...d, rows:d.rows.map(r=>r[1]==="用餐" ?
        [r[0],r[1],"个人餐费看 G 列，季度餐补按月另列。跨期 "+activeA().meal+" 元已单列，实际所属月份仍待核实。"] : r)};
    if (confirmed.meals && (id==="A/meals" || id==="A/review")) {
      // Only the display projection carries the decision. The extracted record
      // remains immutable and still identifies the original unresolved entry.
      const rows=d.rows.map(r=>r[0]===13 ? [r[0],r[1],"跨期单列",...r.slice(3)] : r);
      return {...d, rows, summary:id==="A/meals" ? "12 笔 · 跨期已单列" : "84 ＋ "+activeA().meal+" 元 · 跨期单列",
        note:d.note+" 已单列跨期补扣，实际所属月份仍待核实。"};
    }
    if (d.key === "attendance" && confirmed.unassigned)
      return {...d, summary:"14 张图 · 保留 1 条未归属"};
    if (d.key === "missing" && confirmed.missing)
      return {...d, summary:"1 人 · 已按补录表试算"};
    if (d.key === "onsite" && confirmed.onsite)
      return {...d, summary:"7 人 · 按满月试算 ¥37,465"};
    return d;
  }
  function list(code) {
    const run=code==="A"?activeA():null;
    return (Object.hasOwn(catalogs,code)?catalogs[code]:[]).map(doc=>{
      const {key,title,summary,role}=currentDocument(doc,run);
      return {key,title,summary,role};
    });
  }
  const find = (code,role,key) => catalogs[code].find(d=>d.key===key) ||
    catalogs[code].find(d=>d.role===role) || catalogs[code][0];
  const data = (code,key) => currentDocument(find(code,0,key));
  const esc = x => String(x).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const decimal = new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const storeKey = d => "docs:positions:v3:"+d.code+":"+d.key+(d.period==="2026-09"?":09":"");
  const save = (d,state) => {
    try {sessionStorage.setItem(storeKey(d),JSON.stringify(state));} catch {}
  };

  function markers(d) {
    const marks=[];
    const addMark=(issue,index,columns,label,description)=>{
      const resolved=!!Office?.projects?.[d.code]?.decisions?.[issue];
      if(!resolved && pending(d.code)!==issue) return;
      marks.push({issue,index,columns,label,description,resolved,
        status:resolved ? (issue==="onsite" && Office.projects.B.onsiteSupplied ? "考勤已补齐" : findings[issue].resolved) : "待判断"});
    };
    d.rows.forEach((r,i)=>{
      const id=d.code+"/"+d.key;
      if((id==="A/meals" || id==="A/review") && r[0]===13) {
        const column=d.key==="meals"?6:3;
        addMark("meals",i,[column],"跨期",
          "用餐 · G13 ¥"+decimal.format(r[column])+"　同人 G12 ¥"+decimal.format(A.meals.find(m=>m[0]===12)[6]));
      }
      if(id==="B/onsite") {
        const missing=Office?.projects?.B?.awaitingInput && !Office.projects.B.onsiteSupplied;
        addMark("onsite",i,missing?[5]:[4,5],missing?"":"暂计",
          "驻场月工资基础 · F"+r[0]+" ¥"+decimal.format(r[3])+" · G"+r[0]+" 延付 0 元"+(Office?.projects?.B?.onsiteSupplied ? "（已补齐考勤）" : Office?.projects?.B?.decisions?.onsite ? "（暂计）" : "，满月待核"));
      }
      if(d.code==="B" && ["attendance","salary","review"].includes(d.key)) {
        const ref=B.find(item=>item[1]===r[1]);
        if(ref && changed(ref)) {
          const cols={attendance:[16],salary:[5,4],review:[3,2]};
          addMark("deferred",i,cols[d.key],"差异",
            "领航 CG"+ref[0]+" ¥"+decimal.format(ref[16])+"　费用表 Y"+ref[17]+" 空白");
        }
      }
      if(id==="C/rules" && r[1]==="病假扣款" && pending("C")==="sick")
        marks.push({issue:"sick",index:i,columns:[2],label:"",resolved:false,status:"待核对",
          description:"第 2 条 · 病假扣款引用了事假天数，核对回函并发布后再算薪。"});
      if(id==="C/attendance" && r[0]===6 && r[2]===6)
        addMark("unassigned",i,[1],"","原图 6 · 序号 6 · 姓名无法辨认，未并入名册");
      if(id==="C/missing")
        addMark("missing",i,[2,3,4],"暂计","C-012 · 补漏表 C2:E2 · 加班、病假、事假各 0 天");
      if(id==="C/salary" && r[1]===C.missing[1])
        addMark("missing",i,[3],"缺图","C-012 · 缺少原图，试算表 C"+r[0]+" 为 0 元");
    });
    return marks;
  }

  function cellInfo(d,row,column) {
    const field=d.columns[column];
    const letter=field.match(/^([A-Z]+) /)?.[1];
    const ref=d.key==="review" ? row[5] : row[6];
    let sourceRow=row[0], source=d.source, coordinate="";
    if(d.code==="B"){
      const templateColumn = d.key==="onsite" ? column===7 :
        ["review","salary"].includes(d.key) && ["X","Y","AQ","AV","AW","AX","O"].includes(letter);
      if(templateColumn) {sourceRow=ref;source=bRef;}
      else source=(row[2]==="驻场" || d.key==="onsite" || (d.key==="review" && row[4]==="驻场试算"))
        ? bSim+" · 驻场月工资基础" : bSource;
      if(!templateColumn && d.key==="salary" && row[2]==="驻场") coordinate=({4:"G",13:"F"}[column]||"")+sourceRow;
    }
    if (d.code==="A" && d.key==="salary" && column===14){
      sourceRow=row[13];
      source="A单位导入阻断问题答案表.xlsx · 逐人对账";
    }
    if(d.code==="C" && d.key==="salary"){
      if(column===5){sourceRow=row[4];source="C单位_202608_工资基础数据.xlsx · 工资基础标准";}
      else source="C单位_202608_模拟基础输入.xlsx · 工资基础标准";
    }
    coordinate ||= (letter ? letter+sourceRow : "第 "+sourceRow+" 行");
    return {code:d.code,key:d.key,id:row[1],row,column,field,value:row[column],sourceRow,source,coordinate};
  }
  function download(d,rows=d.rows) {
    const period=d.period || "2026-08";
    const data = [[period,d.code+" 公司",d.title,d.summary,"脱敏试算"],[d.source],[d.note],d.columns,...rows];
    const csv = data.map(row=>row.map(v=>'"'+String(v??"").replaceAll('"','""')+'"').join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}));
    link.download=d.code+"公司_"+period.replace("-","")+"_"+d.title+"_脱敏试算.csv";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1500);
  }
  const pageSize=25;
  function announce(el,d){
    el.dispatchEvent(new CustomEvent("docs:change",{bubbles:true,
      detail:{code:d.code,role:d.role,key:d.key}}));
  }
  function focus(el,code,target) {
    const ref=typeof target==="string" ? evidence(target) : target;
    if(!ref) return false;
    const doc=catalogs[code]?.find(d=>d.key===ref.key);
    if(!doc || (ref.focus && findings[ref.focus]?.code!==code)) return false;
    const ok=mount(el,code,doc.role,doc.key,ref);
    if(ok) announce(el,doc);
    return ok;
  }
  // Update only the currently displayed sheet when a decision changes while a
  // viewer is open. Never replace the reader's sheet with the next role's file.
  const refreshers=new WeakMap();
  function stamp(code) {
    const run=code==="A"?activeA():null;
    return JSON.stringify([pending(code),Office?.projects?.[code]?.batchRuleVersion,Office?.projects?.[code]?.decisions,run?.period,run?.version,run?.batch]);
  }
  window.addEventListener("office:progress",e=>{
    const code=e.detail?.code;
    if(!Object.hasOwn(catalogs,code)) return;
    queueMicrotask(()=>{
      document.querySelectorAll('.pay-doc[data-code="'+code+'"]').forEach(panel=>refreshers.get(panel)?.());
    });
  });
  function mount(el,code,role=0,key,ref=null) {
    const d=currentDocument(find(code,role,key));
    const marks=markers(d);
    const state={filter:"",page:0,scale:100,basis:null,x:0,y:0,selected:null,issue:null};
    try {Object.assign(state,JSON.parse(sessionStorage.getItem(storeKey(d))));} catch {}
    if(!Object.hasOwn(d.filters||{},state.filter)) state.filter="";
    const panel=document.createElement("section");
    panel.className="pay-doc"+(d.paper?" pay-paper":"");
    panel.dataset.key=d.key;
    panel.dataset.code=code;
    const revision=stamp(code);
    refreshers.set(panel,()=>{
      if(stamp(code)!==revision){
        remember();
        mount(el,code,role,d.key);
      }
    });
    panel.setAttribute("aria-label",code+" 公司 · "+d.title);
    const chevron=next=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(next?"m9 5 7 7-7 7":"m15 5-7 7 7 7")+'"/></svg>';
    panel.innerHTML=`
      <div class="pd-bar">
        <select aria-label="切换文档" class="pd-file">${list(code).map(v=>`<option value="${v.key}">${v.title}</option>`).join("")}</select>
        ${d.filters?`<select aria-label="筛选行" class="pd-filter"><option value="">全部行</option>${Object.keys(d.filters).map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join("")}</select>`:""}
        <button class="pd-basis" type="button" title="查看文件与核算依据" aria-label="依据">${icon("list")}<span>依据</span></button>
        <button class="pd-export" type="button" title="导出筛选后的全部行" aria-label="导出 CSV">${icon("download")}<span>导出 CSV</span></button>
      </div>
      <div class="pd-origin" hidden><strong>${esc(d.source)}</strong>${esc(d.note)}</div>
      <div class="pd-jumps" hidden>
        <button type="button" class="pd-location" title="定位到对应单元格"><b></b><span aria-live="polite"></span></button>
        <div><button type="button" aria-label="上一条异常">${chevron(false)}</button><span></span><button type="button" aria-label="下一条异常">${chevron(true)}</button></div>
      </div>
      <div class="pd-scroll" tabindex="0"></div>
      <div class="pd-footer">
        <span class="pd-count" aria-live="polite"></span>
        <select aria-label="表格缩放" class="pd-scale">${[80,90,100,115,130,150].map(s=>`<option value="${s}">${s}%</option>`).join("")}</select>
        <button type="button" aria-label="上一页">${chevron(false)}</button><span class="pd-page"></span><button type="button" aria-label="下一页">${chevron(true)}</button>
      </div>`;
    el.replaceChildren(panel);
    const $=s=>panel.querySelector(".pd-"+s);
    if (preview) {
      const sample = IntakeData.sample(code);
      const index = sample.sheets.findIndex(sheet => sheet.key === d.key);
      if (index !== -1) {
        const sheet = sample.sheets[index];
        const source = $("origin").querySelector("strong");
        const link = document.createElement("button");
        link.type = "button";
        link.className = "pd-preview";
        const name = sheet.photocopy ? "查看考勤转录表" : sheet.source;
        link.textContent = name;
        link.insertAdjacentHTML("beforeend",icon("arrow"));
        link.title = "预览 · " + sheet.name;
        link.onclick = () => preview(code,sample,index);
        // If this document has several sources, link only the input that
        // exists in the sample. Images in C are available as a transcript.
        const pos = d.source.indexOf(name);
        if (pos >= 0) source.replaceChildren(d.source.slice(0,pos), link, d.source.slice(pos+name.length));
        else source.append("　", link);
      }
    }
    const [prev,next]=$("footer").querySelectorAll("button");
    const file=$("file"),filter=$("filter"),scale=$("scale"),box=$("scroll");
    const jumps=$("jumps"),location=$("location");
    const [earlier,later]=jumps.querySelectorAll(":scope > div > button");
    const byRow=new Map(marks.map(mark=>[mark.index,mark]));
    const rows=()=>d.rows.filter(d.filters?.[state.filter] || (()=>true));
    const marked=(index,column)=>byRow.get(index)?.columns.includes(column);
    const rowNumber=r=>d.rows.indexOf(r);
    let position=Math.max(0,marks.findIndex(mark=>mark.index===state.issue));

    file.value=d.key;
    file.onchange=()=>{
      const choice=find(code,role,file.value);
      mount(el,code,role,choice.key);
      announce(el,choice);
    };
    if(filter){
      filter.value=state.filter;
      filter.onchange=()=>{state.page=0;state.filter=filter.value;resetScroll();render();};
    }
    scale.value=state.scale;
    scale.onchange=()=>{state.scale=Number(scale.value);render(!!state.selected);};
    $("basis").onclick=()=>{state.basis=$("origin").hidden;renderBasis();};
    function renderBasis(){
      const show=state.basis ?? (panel.classList.contains("pd-short") && !marks.length);
      $("origin").hidden=!show;
      $("basis").setAttribute("aria-pressed",show);
      save(d,state);
    }
    function resetScroll(){
      state.x=state.y=0;
      state.selected=null;
    }
    function remember(){
      if(!panel.isConnected) return;
      state.x=box.scrollLeft;state.y=box.scrollTop;
      save(d,state);
    }
    box.addEventListener("scroll",remember,{passive:true});
    prev.onclick=()=>{state.page--;resetScroll();render();};
    next.onclick=()=>{state.page++;resetScroll();render();};

    function updateJumps(){
      if(!marks.length) return;
      const mark=marks[position];
      jumps.hidden=false;
      jumps.classList.toggle("pd-resolved",mark.resolved);
      location.querySelector("b").textContent=mark.status;
      location.querySelector("span").textContent=mark.description;
      location.setAttribute("aria-label","定位 "+mark.description);
      jumps.querySelector("div").hidden=marks.length<2;
      jumps.querySelector(":scope > div > span").textContent=(position+1)+" / "+marks.length;
    }
    function selectRow(index,column){
      const row=d.rows[index];
      if(!row || column<0 || column>=row.length) return false;
      let n=rows().indexOf(row);
      if(n<0){
        state.filter="";
        if(filter) filter.value="";
        n=index;
      }
      state.page=Math.floor(n/pageSize);
      state.selected={index,column};
      render(true);
      return true;
    }
    function choose(n){
      position=(n+marks.length)%marks.length;
      const mark=marks[position];
      state.issue=mark.index;
      return selectRow(mark.index,mark.columns[0]);
    }
    location.onclick=()=>choose(position);
    earlier.onclick=()=>choose(position-1);
    later.onclick=()=>choose(position+1);

    // Keep the row identifier and the anonymized employee visible. Only scroll
    // the table, never the entire workroom or its surrounding conversation.
    function locate(){
      const target=box.querySelector(".pd-selected");
      if(!target) return;
      const head=box.querySelector("thead");
      const rect=box.getBoundingClientRect();
      const cell=target.getBoundingClientRect();
      const frozen=d.text ? 1 : 2;
      const left=[...head.rows[0].cells].slice(0,frozen).reduce((x,c)=>x+c.offsetWidth,0);
      const gap=Math.max(0,box.clientWidth-left-cell.width);
      const compare=d.code==="B" && d.columns[target.cellIndex].startsWith("Y ");
      const margin=target.cellIndex<frozen ? 0 : compare ?
        Math.min(gap,target.previousElementSibling.offsetWidth) : gap/2;
      box.scrollLeft=target.cellIndex<frozen ? 0 : box.scrollLeft+cell.left-rect.left-left-margin;
      const top=head.offsetHeight;
      box.scrollTop+=cell.top-rect.top-top-Math.max(0,(box.clientHeight-top-cell.height)/2);
      remember();
    }
    function showCell(cell){
      const index=Number(cell.parentElement.dataset.index);
      const row=d.rows[index],column=cell.cellIndex;
      box.querySelector(".pd-selected")?.classList.remove("pd-selected");
      cell.classList.add("pd-selected");
      state.selected={index,column};
      if(byRow.has(index)){
        state.issue=index;
        position=marks.indexOf(byRow.get(index));
        updateJumps();
      }
      remember();
      el.dispatchEvent(new CustomEvent("docs:cell",{bubbles:true,detail:cellInfo(d,row,column)}));
    }
    box.onclick=e=>{
      const cell=e.target.closest("td[data-amount]");
      if(cell && !window.getSelection()?.toString()) showCell(cell);
    };
    box.onkeydown=e=>{
      if(!["Enter"," "].includes(e.key) || !e.target.matches("td[data-amount]")) return;
      e.preventDefault();
      showCell(e.target);
    };
    const shifts = new Map([["日","day"],["夜","night"],["休","rest"],["年","leave"],["AL","leave"]]);
    function cell(v,j,r,i){
      const amount=typeof v==="number" && d.amount?.includes(j);
      const mark=marked(i,j) && byRow.get(i);
      const classes=[];
      const shift = j>=d.dayAt && shifts.get(v);
      if(v===null) classes.push("pd-null");
      if(mark) classes.push(mark.resolved?"pd-decided":"pd-issue");
      if(i===state.selected?.index && j===state.selected.column) classes.push("pd-selected");
      const missingY=code==="B" && d.columns[j].startsWith("Y ");
      const display=v==null ? (mark || missingY ? "空白" : "—") : amount ? decimal.format(v) : esc(v);
      const badge=mark && mark.label && j===mark.columns[0] ?
        `<small>${mark.resolved?"已处理":mark.label}</small>` : "";
      let attrs="";
      if(amount){
        const info=cellInfo(d,r,j);
        attrs=` data-amount role="button" tabindex="0" title="${esc(info.coordinate+" · "+info.field)}" aria-label="${esc(r[1]+" "+info.field+" "+display+" 元，查看依据")}"`;
      }
      const content=shift && !mark ? `<span class="pd-shift" data-shift="${shift}">${display}</span>` : display;
      return `<td class="${classes.join(" ")}"${attrs}>${content}${badge}</td>`;
    }
    function render(move=false){
      const filtered=rows();
      const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
      state.page=Math.max(0,Math.min(state.page,pages-1));
      const visible=filtered.slice(state.page*pageSize,(state.page+1)*pageSize);
      const short=visible.length<=8;
      panel.classList.toggle("pd-short",short);
      if(short) panel.append($("origin"));
      else jumps.before($("origin"));
      renderBasis();updateJumps();
      const total=d.total!==undefined?"¥"+decimal.format(filtered.reduce((s,r)=>s+r[d.total],0)):"";
      $("export").onclick=()=>download(d,filtered);
      const label=d.total===undefined?"":d.columns[d.total].replace(/^[A-Z]+ /,"");
      $("count").textContent=filtered.length+" 行"+(label?" · "+label+" "+total:"");
      $("page").textContent=(state.page+1)+" / "+pages;
      prev.disabled=!state.page;
      next.disabled=state.page+1>=pages;
      box.style.fontSize=state.scale*0.13+"px";
      box.innerHTML=`<table class="${d.text?"pd-text":"pd-sheet"}"><caption>${code} 公司　${d.period?.replace("-",".") || "2026.08"}　/　${d.title}　·　${d.summary}${code==="A" && d.dayAt!=null ?
         '<span class="pd-key"><span data-shift="day">日班</span><span data-shift="night">夜班</span><span data-shift="rest">休息</span><span data-shift="leave">年假</span></span>' : ""}</caption>
       <thead><tr>${d.columns.map((c,j)=>`<th scope="col" class="${j>=d.dayAt?"pd-day":""}">${esc(c)}</th>`).join("")}</tr></thead>
       <tbody>${visible.map(r=>{
         const i=rowNumber(r);
         return `<tr data-index="${i}">${r.map((v,j)=>cell(v,j,r,i)).join("")}</tr>`;
       }).join("")}</tbody></table>`;
      box.style.setProperty("--pd-first",box.querySelector("th").offsetWidth+"px");
      if(move) locate();
      else {box.scrollLeft=state.x;box.scrollTop=state.y;}
      save(d,state);
    }
    if(ref?.focus && marks.length){
      const index=marks.findIndex(m=>m.issue===ref.focus);
      if(index>=0) return choose(index);
    }
    if(ref && !ref.focus){
      const index=ref.rowIndex ?? d.rows.findIndex(r=>r[1]===ref.id && (!ref.sourceRow || r[0]===ref.sourceRow));
      const col=ref.column ?? d.columns.findIndex(c=>c===ref.field||c.startsWith(ref.field+" "));
      if(selectRow(index,col<0?1:col)) return true;
    }
    if(!ref && marks.length && state.issue===null && !state.selected && !state.filter && !state.page && !state.y)
      return choose(0);
    render();
    return !ref;
  }
  return {list,mount,data,ruleSource:code=>find(code,1,"rules"),evidence,focus,setPreview,export:(code,key)=>download(data(code,key))};
})();
