// The local dispatcher only handles first-time payroll onboarding.
export function onboardingTeam(intent) {
  return /(?:新建|创建|新增|登记|添加|建立).{0,30}(?:公司|客户|企业)|(?:公司|客户|企业)建档/.test(intent)
    ? [0, 1] : null;
}

// A new intake message can carry the name and the terms together. Once the
// company is known, further messages are notes, never implicit renames.
export function intakeMessage(text, knownName="") {
  const message=text.trim();
  if (knownName) return {name:knownName,note:message};
  const body=message
    .replace(/^(?:阿岚[，, ]*)?(?:请|帮我|我要|我想|帮忙|给我|麻烦|想)*(?:新建|创建|新增|登记|添加|建立)\s*(?:一家|一个)?(?:新?(?:公司|客户|企业)(?:档案)?)?[\s，,：:]*/,"")
    .replace(/^(?:公司|客户|企业)建档[\s，,：:]*/,"")
    .replace(/^(?:(?:公司名称|公司名|公司全称|名称|名字|这家公司|公司)\s*(?:是|为|叫做?|名为|[：:])|叫做?|名为)\s*/,"");
  const first=body.split(/[\n，,。；;]/,1)[0];
  const name=first.trim().replace(/^[《“「"]|[》”」"]$/g,"");
  if(!name || /[?？]|^(?:计薪|适用范围|生效日期|考勤标准|发薪日|工资标准|按月薪|怎么|如何|不要|取消|先别)/.test(name))
    return {name:"",note:body};
  const note=body.slice(first.length+1).trim().replace(/[，,。；;]\s*(?=(?:生效日期|适用范围|考勤标准|工资标准|计薪周期|发薪日)[：:])/g,"\n");
  return {name,note};
}

const clean = value => String(value ?? "").trim();
const identifier = /^(员工编号|工号|员工工号|人员编号|员工编码|员工号|员工ID|staff.?id|employee.?id)$/i;
const job = /^(岗位|职务|职位|岗位名称|工种)$/;
const wage = /^(基本工资|基本薪资|月薪标准|工资标准|标准工资|底薪|月薪|日薪|时薪|计薪基数|岗位工资)([（(]元[）)])?$/;

export async function readBundle(files, intake) {
  const staff = new Map(), rates = new Map(), lines = [];
  const field = (row, re) => row.findIndex(v=>re.test(clean(v).replace(/\s/g,"")));
  const merge = (old, value, label) => {
    if(old && value && old!==value) throw Error(label+"不一致，请核实后重新上传。");
    return old || value;
  };
  for (const file of files) {
    if (/\.(txt|md|docx)$/i.test(file.name)) {
      const text=await intake.readRuleText(file);
      if (!text.trim() || text.includes("\0")) throw Error(file.name+" 没有可读的条款。");
      lines.push(...text.split(/\r?\n/).map(clean).filter(Boolean));
      continue;
    }
    const doc=await intake.read(file);
    for (const sheet of doc.sheets) {
      const matrix=intake.previewRows(sheet);
      const head=matrix.findIndex(row=>field(row,identifier)>=0 || (field(row,job)>=0 && field(row,wage)>=0));
      if(head<0) {
        for(const row of matrix) {
          const cells=row.map(clean).filter(Boolean);
          if(/^(计薪|薪资|生效|适用|发薪|考勤|标准工|出勤|工资|补贴|津贴|扣减|第.+条)/.test(cells[0])) lines.push(cells.join("："));
        }
        continue;
      }
      const row=matrix[head], id=field(row,identifier), title=field(row,job), base=field(row,wage);
      const seen=new Set();
      for(const r of matrix.slice(head+1)) {
        if (!r.some(v=>clean(v))) continue;
        const key=clean(r[id]), position=clean(r[title]), amount=clean(r[base]);
        if(id<0) {
          if(position && amount) rates.set(position,merge(rates.get(position),amount,"同一岗位的工资标准"));
          continue;
        }
        if(!key || /未缓存公式|未归属|待归属/.test(key) || seen.has(key))
          throw Error(file.name+" 的员工编号缺失或重复，请核实后替换文件。");
        seen.add(key);
        const old=staff.get(key);
        staff.set(key,{id:key,job:merge(old?.job,position,"同一员工的岗位"),base:merge(old?.base,amount,"同一员工的工资")});
      }
      if(base>=0 && /月薪|日薪|时薪/.test(row[base])) lines.push("计薪周期："+row[base].slice(0,2));
    }
  }
  if (!staff.size) throw Error("还缺少员工表。请上传含「员工编号」或「工号」的表格。");
  const roster=[...staff.values()];
  for(const entry of roster) {
    entry.base=merge(entry.base,rates.get(entry.job),"员工表与岗位表的工资标准") || "";
    if(entry.base && (!Number.isFinite(Number(entry.base)) || Number(entry.base)<0))
      throw Error("工资标准中含无效金额，请检查后重新上传。");
  }
  return {roster,lines,attachments:files.map(f=>f.name)};
}

export function prepareCompany({roster,lines,attachments},note) {
  const rules=[...new Set([...lines,...note.split(/\n/).map(clean).filter(Boolean)])];
  function value(labels) {
    const found=rules.map(line=>line.match(new RegExp("^("+labels+")[：:\\s]+(.+)$"))?.[2]?.trim()).filter(Boolean);
    if(new Set(found).size>1) throw Error("资料中的"+labels.split("|")[0]+"不一致，请核实后替换文件。");
    return found[0] || "";
  }
  const periodLabel=value("计薪周期|计薪方式");
  const periods=[...new Set((periodLabel || rules.join("\n")).match(/月薪|日薪|时薪/g)||[])];
  if(periods.length!==1) throw Error("请补充明确的计薪周期，例如「计薪周期：月薪」。");
  const period=periods[0];
  const attendance=value("考勤标准|标准工时|标准出勤天数|出勤标准|应出勤天数") ||
    rules.find(line=>/应出勤|标准工时|计薪天数/.test(line));
  if(!attendance) throw Error("请在资料或补充说明中写明考勤标准，例如「考勤标准：按当月应出勤天数折算」。");
  const base=value("计薪基数|工资标准|计薪标准|薪资标准") ||
    (roster.every(v=>v.base && Number.isFinite(Number(v.base))) ? "按员工表及岗位对应的工资标准计薪" : "");
  if(!base) throw Error("部分员工缺少工资标准，请补充岗位工资表，或在说明中填写「工资标准：…」。");
  const scope=value("适用范围|适用人员");
  const effectiveDate=value("生效日期|生效时间")?.replace(/年|月|\//g,"-").replace(/日$/,"").replace(/-(\d)(?=-|$)/g,"-0$1");
  const validDate=/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) && Number.isFinite(Date.parse(effectiveDate)) && new Date(effectiveDate).toISOString().startsWith(effectiveDate);
  const payDay=value("发薪日|发薪安排");
  const extras=rules.filter(line=>/补贴|补助|津贴|扣减/.test(line)).join("；");
  const count=roster.length;
  const setup={version:0,service:"薪资核算",count,period,attendance,base,extras,payDay,attachments,
    summary:[count+" 人",period,attendance].join(" · ")};
  const terms=rules.filter(line=>!/^(计薪周期|考勤标准|计薪基数|工资标准|薪资标准|计薪标准|适用范围|适用人员|生效日期|生效时间)[：:\s]/.test(line));
  return {setup,scope,effectiveDate:validDate?effectiveDate:"",terms};
}

// Only apply explicit, supported changes. Unknown text remains a question.
export function reviseRules(text,draft) {
  const q=text.trim().normalize("NFKC").replace(/[。！!]$/,"");
  const lines=draft.summary.split("\n");
  const update={};
  const changes=[];
  const replace=(label,value,pattern)=>{
    const index=lines.findIndex(line=>pattern.test(line));
    const line=label+"　"+value;
    if(index===-1) lines.push(line);
    else lines[index]=line;
    changes.push(label+"更新为"+value);
  };
  if(/^(?:查看|显示|有哪些|怎么|如何|为什么)|[?？]|(?:多少|几号|哪天|什么|哪些|能否|是否|可不可以|不要|取消|暂不)/.test(q)){
    if(/资料|清单/.test(q)) return {answer:draft.materials.join("\n")};
    if(/依据|来源/.test(q)) return {answer:"本版依据为"+draft.source+"。出勤折算采用建档模板，送审前可以继续核对。"};
    if(/范围|适用/.test(q)) return {answer:"当前适用范围为"+draft.scope+"。"};
    if(/生效/.test(q)) return {answer:"本版从 "+draft.effectiveDate+" 起生效。"};
    if(/发薪|发工资/.test(q)) return {answer:lines.find(v=>/发薪/.test(v)) || "还没有约定发薪日。"};
    if(/计算|折算|公式/.test(q)) return {answer:lines.find(v=>v.startsWith("出勤折算"))};
    return {answer:draft.summary};
  }
  for(const part of q.split(/[，,;；\n]/).map(v=>v.trim()).filter(Boolean)){
    const pay=part.match(/(?:次月|下月|每月|当月)?\s*(\d{1,2})\s*[号日]/g);
    const date=part.match(/(\d{4})[-年/.](\d{1,2})[-月/.](\d{1,2})日?/);
    const scope=part.match(/(?:适用范围|适用人员|仅适用|只适用)(?:改为|改成|调整为|是|为|于|:)?\s*(.+)$/);
    const night=part.match(/(?:夜餐|夜班).*?(\d+(?:\.\d{1,2})?)\s*元/);
    if(date && /生效|执行/.test(part)){
      const value=[date[1],date[2].padStart(2,"0"),date[3].padStart(2,"0")].join("-");
      if (!Number.isFinite(Date.parse(value)) || !new Date(value).toISOString().startsWith(value))
        return {answer:"这个生效日期无效，请用年、月、日重新说明。"};
      update.effectiveDate=value;
      changes.push("生效日期更新为 "+value);
    }else if(pay && /发薪|发工资|发放工资/.test(part)){
      const target=pay.at(-1);
      const day=Number(target.match(/\d+/)[0]);
      if(day<1 || day>31) return {answer:"发薪日需要在 1 到 31 日之间。"};
      const cycle=target.match(/次月|下月|当月|每月/)?.[0] || lines.find(v=>/发薪/.test(v))?.match(/次月|下月|当月|每月/)?.[0];
      if(!cycle) return {answer:"请说明发薪月份，例如「发薪日改为次月 15 日」。"};
      replace("发薪日",cycle+" "+day+" 日",/^发薪(日|安排)/);
    }else if(scope && scope[1].trim()){
      update.scope=scope[1].trim();
      changes.push("适用范围更新为"+update.scope);
    }else if(night && /每班|每个夜班|每夜班|元\/班/.test(part) && part.match(/\d+(?:\.\d+)?\s*元/g)?.length===1){
      replace("夜餐补助","每班 "+night[1]+" 元",/夜餐|夜班补助|夜班补贴/);
    }else if(/^(新增|补充|增加)(条款)?[:\s]/.test(part)){
      const line=part.replace(/^(新增|补充|增加)(条款)?[:\s]+/,"").trim();
      if(!line) return {answer:"请写明要补充的条款。"};
      lines.push(line);
      changes.push("新增条款「"+line+"」");
    }else if(/^第\s*\d+\s*条(?:改为|改成|调整为|:)/.test(part)){
      const [,number,line]=part.match(/^第\s*(\d+)\s*条(?:改为|改成|调整为|:)(.*)$/);
      if(!lines[number-1] || !line.trim()) return {answer:"请核实条款编号和替换后的完整内容。"};
      lines[number-1]=line.trim();
      changes.push("第 "+number+" 条更新为「"+line+"」");
    }else{
      return {answer:"这次没有修改草案。可以说「发薪日改成次月 15 日」「适用范围改为全体员工」，或写「第 2 条改为…」「新增条款：…」。"};
    }
  }
  return {summary:lines.join("\n"),update,answer:changes.join("，")+"。"};
}

export function setupTemplate(setup) {
  const basis = {月薪:"实际出勤天数 ÷ 应出勤天数", 日薪:"已确认的出勤天数", 时薪:"已确认的工时"}[setup.period];
  return [
    "服务范围　" + setup.service + "，登记 " + setup.count + " 人，按" + setup.period + "计薪。",
    "工资标准　" + setup.base,
    "考勤标准　" + setup.attendance,
    basis && "出勤折算　" + setup.period + "标准 × " + basis + "。",
    setup.extras && "补贴与扣减　" + setup.extras,
    setup.payDay && "发薪安排　" + setup.payDay,
    "异常处理　缺少工资标准或考勤依据时暂停，交由经办人核对。",
  ].filter(Boolean).join("\n");
}
