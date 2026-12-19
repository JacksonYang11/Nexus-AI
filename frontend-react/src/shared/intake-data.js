import { PayrollRecords } from "./records.js";

// Inspect only the selected worksheet. A partial list is a correction batch,
// never a replacement for employees missing from the uploaded worksheet.
export function attendanceCorrections(sheet, run) {
  const indexOf = target => {
    const found = sheet.matches.filter(m=>m.target===target);
    return found.length===1 ? found[0].index : -1;
  };
  const employee = indexOf("员工编号"), period = indexOf("所属期"), count = indexOf("夜班次数");
  const daily = sheet.template==="attendance" && sheet.headers.length===36;
  if (employee<0 || period<0 || (!daily && count<0))
    throw new Error("仅预览。更正考勤需要员工编号、工资所属期和夜班次数。");
  const letter = n=>n<26 ? String.fromCharCode(65+n) : letter(Math.floor(n/26)-1)+letter(n%26);
  const seen = new Set(), edits = [];
  const days = run.period==="2026-09" ? 30 : 31;
  sheet.cleanRows.forEach((row,i)=>{
    const line = sheet.cleanLineNumbers[i], id = row[employee];
    const old = run.employees.find(e=>e.id===id);
    const fail = message=>{ throw new Error("第 "+line+" 行"+message+"，本表未应用。"); };
    if (!old || seen.has(id)) fail("员工编号无效或重复");
    seen.add(id);
    if (row[period]!==run.period) fail("工资所属期应为 "+run.period);
    if (daily) {
      if (row.slice(5,5+days).some(v=>!["夜","白","日","休","年"].includes(v)) ||
        (days===30 && row[35]!=null && row[35]!=="")) fail("每日班次不完整或无效");
    } else if (!/^\d{1,2}$/.test(String(row[count])) || Number(row[count])>days) fail("夜班次数无效");
    const value = daily ? row.slice(5).filter(v=>v==="夜").length : Number(row[count]);
    const cell = daily ? "F"+line+":"+letter(4+days)+line : letter(count)+line;
    if (old.nights!==value) edits.push({id,field:"nights",value,cell,from:old.nights});
  });
  if (!seen.size) throw new Error("考勤表没有有效数据。");
  return edits;
}

// Local-only intake. Never write user files to Office, PayrollRecords or browser storage.
// Each worksheet owns a projection of the source, so changing headers is reversible.
export const IntakeData =  (() => {
  const accept = ".xlsx,.xls,.csv,.tsv,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.pdf";
  const origins = new WeakMap();
  const urls = new WeakMap();
  const fail = message => { const error=new Error(message);error.name="IntakeError";throw error; };
  const trim = value => typeof value === "string" ? value.trim() : value;
  const blank = value => value == null || trim(value) === "";
  const fieldKey = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[\s_\-]/g,"");
  const vocabulary = new Map();
  function labels(target, names = "") {
    for (const word of [target,...names.split("|")]) if(word) vocabulary.set(fieldKey(word),target);
  }
  labels("员工编号","工号|员工工号|编号|人员编号|营销员编号|职工号|员工编码|人员编码|员工号|脱敏编号|员工ID|员工代码|employeeid|staffid|employee no|id");
  labels("姓名","员工姓名|人员姓名|职工姓名|名字|name|employee name");
  labels("所属期","工资所属期|工资月份|年月|月份|薪资月份|账期|month");
  labels("岗位","职位|岗位名称|岗位与等级|职务|职级");
  labels("基本工资","底薪|底薪(未扣缺勤）|基本工资标准|固定月工资标准|月工资|基本薪资|基础工资|底薪标准|base salary");
  labels("参考应发","劳务报酬合计=应发合计|应发|应发合计|应发金额|应发工资|应发工资合计|应发总额");
  labels("延付","本月延付|延期支付");
  labels("夜班次数","夜班数|夜班天数|夜班班次");
  labels("考勤天数","出勤|出勤天数|实际出勤|实际出勤天数|出勤天");
  labels("法定加班","法定节假日加班天数|法定节假日加班");
  labels("扣款","扣款金额|员工扣款合计|缺勤应扣底薪");
  labels("个人餐费","个人餐费缴纳合计");
  labels("餐费补贴","补贴餐费标准合计");
  for (const word of ["事假","病假","年假","日常加班","补假","调休","大夜","旷工","不在岗","加班"]) labels(word,word+"天数");
  for (const word of ["班制","早餐次数","中餐次数","晚餐次数","餐费合计","事由","备注","年资","调整-当月","素质加分","入职体检","绩效-当月","绩效-半年","福利","年假时长","字段","数值","单位","范围","地区","部门","绩效","奖金","图号","序号","最低保障","公司补差","公司补差（后期需补扣回来）"]) labels(word);
  function match(value) {
    const key=fieldKey(value);
    if (/^(?:[1-9]|[12]\d|3[01])日$/.test(key)) return "逐日考勤";
    return vocabulary.get(key);
  }
  // Totals and decorative title rows often precede the true field names.
  function detect(matrix) {
    let best=-1, index=0;
    matrix.slice(0,100).forEach((row,i)=>{
      if (row.every(blank)) return;
      const fields=row.map(match).filter(Boolean);
      const score=fields.length*4 + (fields.includes("员工编号") ? 9 : 0) +
        (fields.includes("姓名") ? 4 : 0) + Math.min(3,row.filter(v=>typeof v==="string" && !blank(v)).length);
      if(score>best) {best=score;index=i;}
    });
    return index+1;
  }

  function analyze(meta, headings, rows, lineNumbers) {
    const headers=headings.map((h,i)=>blank(h) ? "未命名列 "+(i+1) : String(h).trim());
    const matches=[];
    headers.forEach((field,index)=>{
      const target=meta.targets?.[index] || match(field);
      if(target) matches.push({index,field,target});
    });
    const issues=[];
    const detailRows=["meals","deductions"].includes(meta.template);
    const identifiers=matches.filter(m=>m.target==="员工编号");
    const idIndex=identifiers[0]?.index ?? -1;
    const idField=headers[idIndex] || "员工编号";
    if (identifiers.length>1) issues.push({row:meta.headerRow,field:idField,message:"有多个编号列，仅按首个编号列核对。"});
    if (idIndex===-1 && !meta.noStaff) issues.push({row:0,field:idField,message:"未找到员工编号列，无法核对重复或缺失编号。"});
    const cleanRows=[], cleanLineNumbers=[], seen=new Map();
    let trimmed=0, missing=0, repeated=0;
    rows.forEach((raw,i)=>{
      if(raw.every(blank)) return;
      const row=raw.map(trim), number=lineNumbers[i];
      trimmed+=row.filter((v,j)=>v!==raw[j]).length;
      cleanRows.push(row);
      cleanLineNumbers.push(number);
      if(idIndex<0) return;
      const value=row[idIndex];
      if(blank(value) || value==="待归属" || value==="未归属" || value==="未缓存公式"){
        missing++;
        issues.push({row:number,field:idField,message:meta.photocopy ?
          "图 "+row[1]+" 序号 "+row[2]+" 无法辨认姓名，单独保留。" : "编号缺失，未自动分配。"});
      } else {
        const id=String(value);
        if(seen.has(id)) {
          repeated++;
          if(!detailRows) issues.push({row:number,field:idField,message:"与第 "+seen.get(id)+" 行编号相同，保留两行核对。"});
        } else seen.set(id,number);
      }
    });
    if(!cleanRows.length) issues.push({row:0,field:"数据",message:"表头下方没有有效记录，请检查表头行。"});
    const count=rows.length-cleanRows.length;
    const steps=[
      {title:"读取原件",summary:rows.length+" 行 · "+headers.length+" 列",detail:meta.source+" · "+meta.name},
      {title:"匹配表头",summary:"匹配 "+matches.length+" / "+headers.length+" 列",detail:
        (meta.photocopy ? "考勤转录字段" : "第 "+meta.headerRow+" 行表头")+" · "+
        (idIndex<0 ? (meta.noStaff?"按指标整理":"未识别编号列") : idField+" → 员工编号")},
      {title:"清理空行",summary:"保留 "+cleanRows.length+" 行",detail:
        "剔除 "+count+" 个空行，清除 "+trimmed+" 个单元格的首尾空格。空值与零分开保留。"},
      {title:meta.noStaff?"核对指标":"核对编号",summary:meta.noStaff ? cleanRows.length+" 项指标" :
        (idIndex<0?"未识别编号列":seen.size+" 个不同编号"),detail:meta.noStaff ? "按所属期单独保留月度指标。" :
        (idIndex<0 ? "未按姓名合并记录。" : detailRows ?
          "同一员工可以有多笔明细，保留 "+cleanRows.length+" 笔。缺少编号 "+missing+" 行。" :
          "缺少编号 "+missing+" 行，重复编号 "+repeated+" 行。已保留所有原始记录。")}
    ];
    return {...meta,headers,rows,lineNumbers,cleanRows,cleanLineNumbers,matches,issues,steps,idIndex};
  }

  const days=Array.from({length:31},(_,i)=>(i+1)+"日");
  const headersA={
    attendance:["员工编号","姓名","工资所属期","班制","法定节假日加班天数",...days],
    meals:["员工编号","姓名","工资所属期","早餐次数","中餐次数","晚餐次数","个人餐费缴纳合计","补贴餐费标准合计","餐费合计","备注"],
    deductions:["员工编号","姓名","工资所属期","扣款金额","事由"],
    rooms:["字段","数值","单位","工资所属期","范围"]
  };
  const letter=n=>n<26?String.fromCharCode(65+n):letter(Math.floor(n/26)-1)+letter(n%26);
  const templateFor=headers=>Object.keys(headersA).find(key=>
    headersA[key].every((title,i)=>fieldKey(headers[i])===fieldKey(title)));
  const samples=new Map();
  function sample(code) {
    if(samples.has(code)) return samples.get(code);
    const {A,B,C}=PayrollRecords;
    const sheets=[];

    function add(key,name,source,headers,records,headerRow=1,extras={}) {
      const lines=records.map(r=>r[0]);
      const data=records.map(r=>r.slice(1));
      if(code==="A") extras={...extras,template:key,letters:headers.map((_,i)=>letter(i))};
      sheets.push(analyze({name,key,source,headerRow,maxRow:Math.max(...lines),...extras},headers,data,lines));
    }
    let summary, batchSteps;
    if(code==="A"){
      const src=name=>"A单位_2026-08_"+name+".xlsx";
      const prefix=r=>[r[0],r[1],"已脱敏","2026-08"];
      add("attendance","考勤",src("考勤"),headersA.attendance,
        A.time.map(r=>[...prefix(r),r[2],...r.slice(5)]));
      add("meals","用餐",src("用餐"),headersA.meals,
        A.meals.map(r=>[...prefix(r),...r.slice(3),r[2]==="当期"?null:"跨期补扣（归属待核）"]));
      add("deductions","扣款",src("扣款"),headersA.deductions,
        A.deductions.map(r=>[...prefix(r),...r.slice(2)]));
      add("rooms","月度指标",src("月度指标"),headersA.rooms,
        [[2,"散客房间数",A.rooms,"间","2026-08","公司"]],1,{noStaff:true});
      summary="4 张表已整理，12 项薪资规则可供核对。";
      const sum=fn=>sheets.reduce((n,s)=>n+fn(s),0);
      batchSteps=[
        {title:"读取原件",summary:"8 月 · 4 份原表",detail:A.time.length+" 人考勤、"+A.meals.length+" 笔用餐、"+A.deductions.length+" 笔扣款、1 项月度指标。"},
        {title:"匹配表头",summary:"已匹配 "+sum(s=>s.matches.length)+" / "+sum(s=>s.headers.length)+" 个字段",detail:"用餐表 G 列为个人餐费，H 列为餐补。"},
        {title:"清理空行",summary:"四表保留 "+sum(s=>s.cleanRows.length)+" 行",detail:"扣款与用餐按笔保留，同一员工的多笔记录不合并。"},
        {title:"核对编号",summary:A.time.length+" 个员工编号",detail:"用餐和扣款记录都能在考勤表中找到对应员工。"},
        {title:"整理成果",summary,detail:"散客用房 "+A.rooms+" 间。另有一笔跨期餐费，请小审复核。"}
      ];
    } else if(code==="B"){
      const onsite=B.filter(r=>r[2]==="驻场");
      const staff=B.filter(r=>r[2]!=="驻场");
      add("attendance","领航","B单位发来薪资表.xlsx",["编号","岗位与等级","底薪(未扣缺勤）","岗位与等级","年资","绩效-当月","绩效-半年","福利","调整-当月","素质加分","入职体检","不在岗","病假","事假","旷工","本月延付"],
        staff.map(r=>r.slice(0,17)),17,{targets:{3:"岗位津贴"}});
      add("onsite","驻场月工资基础","B单位_202608_模拟基础输入.xlsx",["员工编号","岗位","固定月工资标准","本月延付"],
        onsite.map(r=>[r[0],r[1],r[2],r[3],r[16]]));
      add("review","202608费用表","B单位费用表（领航制表）.xlsx",["营销员编号","劳务报酬合计=应发合计","延期支付","员工扣款合计","最低保障","公司补差","公司补差（后期需补扣回来）","缺勤应扣底薪"],
        B.map(r=>[r[17],r[1],...r.slice(18,25)]).sort((a,b)=>a[0]-b[0]),2);
      summary="已分别整理 "+staff.length+" 人的工资表和 "+onsite.length+" 人驻场标准，关联 "+B.length+" 行参考费用表。";
    } else if(code==="C"){
      add("attendance","考勤纸质转录","14 份原图核对记录 · 按图号与序号追溯",["脱敏编号","图号","序号","法定节假日加班天数","病假天数","事假天数","出勤天数","年假天数","年假时长","日常加班天数","补假天数","调休天数","大夜天数",...days],
        C.time.map((r,i)=>[i+2,r[1],r[0],...r.slice(2)]),1,{photocopy:true});
      add("salary","工资基础标准","C单位_202608_模拟基础输入.xlsx",["脱敏编号","基本工资标准"],
        C.salary.map(r=>r.slice(0,3)));
      add("missing","独立补漏表","C单位_202608_模拟缺漏考勤.csv",["脱敏编号","法定节假日加班天数","病假天数","事假天数"],[C.missing]);
      summary="整理 14 份考勤转录，"+C.salary.length+" 人的工资标准与补录考勤分开列示。";
    } else fail("这家公司的月度资料还未导入。");
    const note=code==="A" ? "8 月原表已隐去姓名，保留原行列。逐日班次根据参考结果推算，备注仅列摘要。" : code==="C" ? "这里展示脱敏转录表。请按图号和序号核对原图，表内行号为整理后的序号。" :
      "仅列出算薪所需字段。员工编号已替换，保留原表行号。";
    const doc={kind:"sheet",sample:true,name:code==="A"?"A 公司 · 8 月算薪资料":code+" 公司 · 8 月算薪资料",note,summary,batchSteps,sheets};
    samples.set(code,doc);
    return doc;
  }

  function project(origin,rowNumber) {
    const {matrix,source,key,name}=origin;
    const headerRow=Number(rowNumber);
    if(!Number.isInteger(headerRow)||headerRow<1||headerRow>matrix.length)
      fail("请填写 1 至 "+matrix.length+" 的表头行号。");
    const rows=matrix.slice(headerRow), numbers=rows.map((_,i)=>i+headerRow+1);
    const headers=matrix[headerRow-1], template=templateFor(headers);
    const s=analyze({name,key,source,headerRow,maxRow:matrix.length,template,noStaff:template==="rooms"},headers,rows,numbers);
    origins.set(s,origin);
    return s;
  }
  function reheader(sheet,rowNumber) {
    const origin=origins.get(sheet);
    if(!origin) fail("资料已按原表结构整理，无需重新指定表头。");
    return project(origin,rowNumber);
  }
  // Mask before retaining the matrix. Re-selecting any header cannot uncover
  // the original personnel fields. The four A fixtures share the same suffixes.
  function protect(matrix,header) {
    const fields=matrix[header-1];
    const template=templateFor(fields);
    const payrollB=fields[3]==="编号" && fields[8]==="岗位与等级" && fields[84]==="本月延付";
    const hidden=new Set();
    fields.forEach((field,i)=>{
      if(match(field)==="姓名" || /姓名|身份证|证件号|银行卡|账号|手机号|电话|联系地址|邮箱/.test(fieldKey(field))) hidden.add(i);
    });
    if(payrollB) for(const i of [1,2,4,5,6,7,9,10,11]) hidden.add(i);
    if(template==="meals") hidden.add(9);
    const ids=fields.map((field,i)=>match(field)==="员工编号"?i:-1).filter(i=>i>=0);
    if(!hidden.size && !ids.length) return false;
    const aliases=new Map();
    for(let i=header;i<matrix.length;i++) {
      const row=matrix[i];
      for(const col of hidden) if(!blank(row[col])) row[col]="已脱敏";
      if(template==="deductions" && !blank(row[4]) && row[4]!=="工作质量考核") row[4]="已脱敏";
      for(const col of ids) {
        if(blank(row[col]) || row[col]==="未缓存公式") continue;
        const original=String(row[col]).trim();
        const fixture=template ? original.match(/^(?:INTERNAL-4342B610|A)-(00[1-9]|01[01])$/i)
          : original.match(/^A-(00[1-9]|01[01])$/i);
        if(!aliases.has(original)) aliases.set(original,(payrollB?"B-":"本表-")+String(aliases.size+1).padStart(3,"0"));
        row[col]=fixture ? "A-"+fixture[1] : aliases.get(original);
      }
    }
    return true;
  }
  const LIMIT=500000;
  function sheet(source,key,name,rows) {
    const width=rows.reduce((n,r)=>Math.max(n,r?.length||0),0);
    if(!width) return null;
    if(width*rows.length>LIMIT) fail("表格超过 50 万格，请拆分工作表后再试。");
    const matrix=Array.from({length:rows.length},(_,i)=>Array.from({length:width},(_,j)=>rows[i]?.[j]??null));
    if(matrix.every(r=>r.every(blank))) return null;
    const header=detect(matrix);
    if(protect(matrix,header)) source+=" · 已遮挡识别到的个人字段";
    return project({matrix,source,key,name},header);
  }

  function delimited(text,separator) {
    const rows=[];
    let quoted=false, field="", row=[], cells=0;
    function endCell(){
      if(++cells>LIMIT) fail("表格超过 50 万格，请拆分后再试。");
      row.push(field);
      field="";
    }
    function endRow(){endCell();rows.push(row);row=[];}
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(quoted){
        if(ch!=='"') field+=ch;
        else if(text[i+1]==='"'){field+='"';i++;}
        else quoted=false;
      } else if(ch==='"'&&!field) quoted=true;
      else if(ch===separator) endCell();
      else if(ch==="\r" || ch==="\n"){
        endRow();
        if(ch==="\r"&&text[i+1]==="\n") i++;
      } else field+=ch;
    }
    if(quoted) fail("引号没有成对闭合，请检查文本表格。");
    if(field || row.length) endRow();
    return rows;
  }
  function decode(bytes){
    const format=bytes[0]===255 && bytes[1]===254 ? "utf-16le" :
      bytes[0]===254 && bytes[1]===255 ? "utf-16be" : "utf-8";
    try { return new TextDecoder(format,{fatal:true}).decode(bytes); }
    catch {
      try { return new TextDecoder("gb18030",{fatal:true}).decode(bytes); }
      catch { fail("文字编码无法读取，请导出为 UTF-8 文本再试。"); }
    }
  }
  // Read only the XML parts needed by a spreadsheet. Never follow external
  // relationships, execute workbook formulas/macros, or extract to the disk.
  async function xmlReader(file) {
    const bytes=new Uint8Array(await file.arrayBuffer());
    const view=new DataView(bytes.buffer);
    const word=i=>view.getUint16(i,true);
    const long=i=>view.getUint32(i,true);
    const directory=new Map();
    let end=bytes.length-22;
    for(;end>=Math.max(0,bytes.length-65557);end--){
      if(long(end)===0x06054b50 && end+22+word(end+20)===bytes.length) break;
    }
    if(end<0||long(end)!==0x06054b50) fail("不是有效的 XLSX 文件，或文件已加密。");
    let pos=long(end+16);
    for(let i=0;i<word(end+10);i++){
      if(long(pos)!==0x02014b50) fail("工作簿目录损坏。");
      const len=word(pos+28);
      const name=new TextDecoder().decode(bytes.subarray(pos+46,pos+46+len));
      directory.set(name,{offset:long(pos+42),size:long(pos+24),packed:long(pos+20),method:word(pos+10)});
      pos+=46+len+word(pos+30)+word(pos+32);
    }
    let remaining=48*1024*1024;
    return async (name,optional=false)=>{
      const part=directory.get(name);
      if(!part && optional) return null;
      if(!part) fail("工作簿缺少必需的工作表或索引。");
      const {offset,size,packed,method}=part;
      if(long(offset)!==0x04034b50 || word(offset+6)&1) fail("工作簿加密或损坏。");
      if(size>remaining || size>24*1024*1024) fail("工作表解压后过大，请拆分文件。");
      remaining-=size;
      const begin=offset+30+word(offset+26)+word(offset+28);
      let stream=file.slice(begin,begin+packed).stream();
      if(method===8) {
        try{stream=stream.pipeThrough(new DecompressionStream("deflate-raw"));}
        catch{fail("浏览器不支持本地解压，请使用新版浏览器或转为 CSV。");}
      } else if(method!==0) fail("不支持这份工作簿的压缩方式。");
      const reader=stream.getReader(), data=new Uint8Array(size);
      let at=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done) break;
        if(at+value.length>size){reader.cancel();fail("工作簿解压长度异常。");}
        data.set(value,at);at+=value.length;
      }
      if(at!==size) fail("工作簿数据不完整。");
      const xml=decode(data);
      if(/<!DOCTYPE|<!ENTITY/i.test(xml)) fail("不支持包含外部声明的工作簿。");
      const document=new DOMParser().parseFromString(xml,"application/xml");
      if(document.getElementsByTagName("parsererror").length) fail("工作簿 XML 损坏。");
      return document;
    };
  }
  const nodes=(node,name)=>Array.from(node?.getElementsByTagNameNS("*",name)||[]);
  const textOf=node=>nodes(node,"t").filter(t=>t.parentElement.localName!=="rPh").map(t=>t.textContent).join("");
  function columnNumber(address){
    const letters=address?.match(/^[A-Z]+/i)?.[0].toUpperCase();
    if(!letters) return -1;
    return Array.from(letters).reduce((value,c)=>value*26+c.charCodeAt(0)-64,0)-1;
  }
  function formatNumber(raw,format,epoch){
    if(!raw || !Number.isFinite(Number(raw)) || raw.replace(/[^0-9]/g,"").length>15) return raw;
    if(/^0{2,}$/.test(format)) return raw.padStart(format.length,"0");
    if(format && /[yd]/i.test(format) && Number(raw)>0 && Number(raw)<2958466) {
      const date=new Date(epoch+Math.round(Number(raw)*86400000)).toISOString();
      return /[hs]/i.test(format) ? date.slice(0,19).replace("T"," ") : date.slice(0,10);
    }
    return Number(raw);
  }
  async function workbook(file) {
    const xml=await xmlReader(file);
    const book=await xml("xl/workbook.xml");
    const rels=await xml("xl/_rels/workbook.xml.rels");
    const parts=new Map();
    for(const rel of nodes(rels,"Relationship")){
      if(rel.getAttribute("TargetMode")==="External" || !rel.getAttribute("Type")?.endsWith("/worksheet")) continue;
      const path=rel.getAttribute("Target");
      if(!path || path.includes("..") || path.includes(":")) continue;
      parts.set(rel.getAttribute("Id"),path.startsWith("/")?path.slice(1):"xl/"+path.replace(/^\.\//,""));
    }
    const strings=nodes(await xml("xl/sharedStrings.xml",true),"si").map(textOf);
    const styles=await xml("xl/styles.xml",true);
    const formats=new Map([14,15,16,17,22,27,28,29,30,31,34,35,36,50,51,52,53,54,55,56,57,58].map(id=>[id,id===22?"ymdh":"ymd"]));
    for(const fmt of nodes(styles,"numFmt")){
      const pattern=fmt.getAttribute("formatCode")||"";
      formats.set(Number(fmt.getAttribute("numFmtId")),pattern.replace(/"[^"]*"|\[[^\]]*\]|\\./g,""));
    }
    const indexes=nodes(nodes(styles,"cellXfs")[0],"xf").map(el=>formats.get(Number(el.getAttribute("numFmtId"))));
    const uses1904=/^(1|true)$/.test(nodes(book,"workbookPr")[0]?.getAttribute("date1904"));
    const epoch=uses1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30);
    let uncached=0, cells=0;
    function valueOf(cell) {
      const type=cell.getAttribute("t");
      if(type==="inlineStr") return textOf(cell);
      const value=nodes(cell,"v")[0]?.textContent;
      if(blank(value)){
        if(nodes(cell,"f").length){ uncached++; return "未缓存公式"; }
        return null;
      }
      if(type==="s") return strings[Number(value)] ?? fail("工作表的共享文本索引无效。");
      if(type==="b") return value==="1"?"TRUE":"FALSE";
      if(type && type!=="n") return value;
      return formatNumber(value,indexes[Number(cell.getAttribute("s"))],epoch);
    }
    const sheets=[];
    for(const tab of nodes(book,"sheet")) {
      if(["hidden","veryHidden"].includes(tab.getAttribute("state"))) continue;
      const id=Array.from(tab.attributes).find(a=>a.localName==="id")?.value;
      if(!parts.has(id)) continue;
      const doc=await xml(parts.get(id)), rows=[];
      let width=0, line=0;
      for(const element of nodes(doc,"row")){
        line=Number(element.getAttribute("r"))||line+1;
        let column=0;
        const row=[];
        for(const cell of nodes(element,"c")){
          const x=columnNumber(cell.getAttribute("r"));
          if(x>=0) column=x;
          const value=valueOf(cell);
          if(value!==null){
            width=Math.max(width,column+1);
            if(!Number.isInteger(line)||line<=0||width>16384||cells+line*width>LIMIT)
              fail("工作簿超过 50 万格，请按工作表拆分。");
            row[column]=value;
          }
          column++;
        }
        if(row.length) rows[line-1]=row;
      }
      cells+=width*rows.length;
      if(cells>LIMIT) fail("工作簿超过 50 万格，请按工作表拆分。");
      const result=sheet(file.name,"sheet"+(sheets.length+1),tab.getAttribute("name"),rows);
      if(result) sheets.push(result);
    }
    const note="仅读取可见工作表中的值与公式缓存，不重算公式。"+(uncached?uncached+" 格公式无缓存，已标注。":"");
    return {sheets,note};
  }
  // Legacy Excel uses binary BIFF records. Keep this decoder off the startup
  // path and run the same size limits, field masking and header detection.
  async function legacyWorkbook(file) {
    const data=new Uint8Array(await file.arrayBuffer());
    const ole=[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((n,i)=>n===data[i]);
    const biff=data[0]===9 && [0,2,4,8].includes(data[1]);
    if(!ole && !biff) fail("请选择 Excel 97–2003 格式的 XLS 工作簿。");
    const { read, utils }=await import("xlsx");
    const book=read(data,{type:"array",cellHTML:false,cellFormula:false,bookVBA:false,cellNF:true});
    const sheets=[];
    let cells=0;
    for(const [i,name] of book.SheetNames.entries()) {
      if(book.Workbook?.Sheets?.[i]?.Hidden) continue;
      const tab=book.Sheets[name];
      if(!tab?.["!ref"] || (tab["!type"] && tab["!type"]!=="sheet")) continue;
      const {e}=utils.decode_range(tab["!ref"]);
      cells+=(e.c+1)*(e.r+1);
      if(!Number.isSafeInteger(cells)||cells>LIMIT) fail("工作簿超过 50 万格，请按工作表拆分。");
      const rows=utils.sheet_to_json(tab,{header:1,blankrows:true,defval:null,raw:true,range:{s:{r:0,c:0},e}});
      // Preserve display dates and leading zeros on identifiers, while
      // leaving ordinary numeric amounts numeric for the existing analyzer.
      for(const address of Object.keys(tab)){
        if(address.startsWith("!")) continue;
        const cell=tab[address];
        if(cell.t!=="n"||!cell.w||!cell.z) continue;
        const format=cell.z.replace(/"[^"]*"|\[[^\]]*\]|\\./g,"");
        if(!/^0{2,}$|[yd]/i.test(format)) continue;
        const {r,c}=utils.decode_cell(address);
        if(rows[r] && c<=e.c) rows[r][c]=cell.w;
      }
      const item=sheet(file.name,"sheet"+(sheets.length+1),name,rows);
      if(item) sheets.push(item);
    }
    return {sheets,note:"仅读取可见工作表的值及公式缓存，不执行宏或重新计算公式。"};
  }
  async function read(file) {
    if(!file?.size) fail("文件为空，请重新选择。");
    if(file.size>25*1024*1024) fail("文件超过 25 MB，请拆分后再试。");
    const name=file.name, ext=name.split(".").pop().toLowerCase();
    if(!accept.split(",").includes("."+ext)) fail("请选择 XLSX、XLS、CSV、TSV、常见图片或 PDF 文件。");
    let sheets, note;
    if(ext==="xlsx"){
      try { ({sheets,note}=await workbook(file)); }
      catch(error){ if(error?.name==="IntakeError") throw error; fail("无法读取该工作簿，请确认是未加密的 XLSX 文件。"); }
    } else if(ext==="xls") {
      try { ({sheets,note}=await legacyWorkbook(file)); }
      catch(error){ if(error?.name==="IntakeError") throw error; fail("无法读取该工作簿，请确认是未加密的 XLS 文件。"); }
    } else if(ext==="csv" || ext==="tsv"){
      const text=decode(new Uint8Array(await file.arrayBuffer()));
      if(text.includes("\0")) fail("该文件并非有效的文本表格。");
      const rows=delimited(text,ext==="tsv"?"\t":",");
      sheets=[sheet(name,"sheet1",ext.toUpperCase(),rows)].filter(Boolean);
      note="仅在本页核对员工编号，个人信息已遮挡，不计入本次试算。";
    } else {
      const mime={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",bmp:"image/bmp",webp:"image/webp",avif:"image/avif"}[ext];
      const pdf=ext==="pdf";
      const blob=file.slice(0,file.size,mime);
      if(pdf) {
        if(!(await blob.slice(0,1024).text()).includes("%PDF-")) fail("未识别到 PDF 文件头，请检查文件。");
      } else {
        try{const bitmap=await createImageBitmap(blob);bitmap.close();}
        catch{fail("此浏览器无法显示该图片，请换用 PNG 或 JPEG。");}
      }
      const doc={name,kind:pdf?"pdf":"image",sample:false,sheets:[],url:URL.createObjectURL(blob),
        note:"仅预览本地原件，未做文字识别。需整理时请提供表格文件。"};
      urls.set(doc,doc.url);
      return doc;
    }
    if(!sheets.length) fail("没有可读取的非空工作表。");
    return {name,kind:"sheet",sample:false,sheets,note};
  }
  function release(doc){
    if(urls.has(doc)){URL.revokeObjectURL(urls.get(doc));urls.delete(doc);}
  }
  // Read body paragraphs in document order, keeping table cells together.
  async function readDocx(file){
    try {
      const xml=await xmlReader(file);
      const doc=await xml("word/document.xml");
      const body=nodes(doc,"body")[0];
      if(!body) fail("未读到正文。");
      return Array.from(body.children).flatMap(element=>{
        if(element.localName==="tbl") {
          return nodes(element,"tr").map(row=>nodes(row,"tc").map(textOf).join("　"));
        }
        return element.localName==="p" ? [textOf(element)] : nodes(element,"p").map(textOf);
      }).join("\n");
    } catch {
      fail("无法读取规则文档，请确认是未加密的 DOCX 文件。");
    }
  }
  // Rule files can have clauses above a detected table header.
  async function readRuleText(file){
    if (/\.(txt|md)$/i.test(file.name)) return decode(new Uint8Array(await file.arrayBuffer()));
    if (/\.docx$/i.test(file.name)) return readDocx(file);
    if (!/\.(csv|tsv|xlsx)$/i.test(file.name)) fail("请选择 DOCX、TXT、MD、CSV、TSV 或 XLSX 格式的规则文件。");
    const doc=await read(file);
    return doc.sheets.flatMap(sheet=>origins.get(sheet).matrix
      .map(row=>row.filter(value=>!blank(value)).join("　"))).join("\n");
  }
  // Originals stay in this tab. Samples have no original matrix and are
  // previewed from their de-identified headings and rows instead.
  const previewRows = item => origins.get(item)?.matrix ?? null;
  return {accept,sample,read,reheader,release,readRuleText,previewRows};
})();
