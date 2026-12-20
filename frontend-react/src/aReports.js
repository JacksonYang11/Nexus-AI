import { calculateA } from "./aCalculation.js";

const common = ["序号","姓名","职名"];
export const fields = {
  salary:[...common,"基本工资","绩效考核工资","工作质量考核","安全考核","夜餐补助","休假考核","年休核增","法定加班费","应发合计"],
  meals:[...common,"早餐标准","早餐次数","午餐标准","午餐次数","晚餐标准","晚餐次数","合计"]
};
export const titles = { salary:"月度费用表", meals:"季度劳务餐补表" };
const aliases = {
  员工姓名:"姓名", 员工编号:"姓名", 岗位:"职名", 岗位名称:"职名", 底薪:"基本工资", 岗位底薪:"基本工资",
  绩效:"绩效考核工资", 绩效工资:"绩效考核工资", 工作质量:"工作质量考核", 安全:"安全考核", 夜餐:"夜餐补助",
  夜班津贴:"夜餐补助", 夜餐补贴:"夜餐补助", 年休扣减:"休假考核", 同岗分摊:"年休核增", 加班费:"法定加班费",
  合计1:"应发合计", 应发工资:"应发合计", 应发工资合计:"应发合计", 餐补合计:"合计"
};
export function quarter(period) {
  const start = Math.floor((Number(period.slice(-2))-1)/3)*3+1;
  return [0,1,2].map(i => period.slice(0,5)+String(start+i).padStart(2,"0"));
}
const cents = value => Math.round(value*100);
export function reportData(kind, run, prior = []) {
  const periods = kind === "salary" ? [run.period] : quarter(run.period);
  const report = calculateA(run);
  return periods.map(period => {
    const source = period === run.period ? run : prior.find(month => month.period === period);
    if (!source) return {period, missing:true};
    const amounts = [];
    const rows = report.rows.map((person,i) => {
      const cells = [i+1,person.id,person.role];
      if (kind === "salary") {
        cells.push(person.base,person.performance,(cents(person.quality)-cents(person.qualityDeduction))/100,
          person.safety,person.night,-person.absence,person.shared,person.holiday,person.gross);
      } else {
        const meals = source.data.meals.filter(row => row[1]===person.id && row[2]==="当期");
        const rates = source.mealRates ?? [4.4,12.3,7.3];
        if (!meals.length || ![0,1,2].every(i => Number.isFinite(rates[i]) && rates[i]>0))
          throw new Error(period+" · "+person.id+" 请补充三餐次数及标准");
        let amount=0;
        rates.forEach((rate,k) => {
          const count = meals.reduce((sum,m)=>sum+m[3+k],0);
          cells.push(rate,count);
          amount+=cents(rate)*count;
        });
        cells.push(amount/100);
      }
      cells.forEach((value,k) => {
        if (k>=3 && (kind==="salary" || k%2===0 || k===9)) amounts[k]=(amounts[k] || 0)+cents(value);
      });
      return cells;
    });
    const totals=amounts.map(v=>v/100);
    totals[0]="合计";
    return {period, rows, totals};
  });
}

export function validMapping(kind, layout) {
  return fields[kind].length===layout.columns.length &&
    new Set(layout.columns).size===layout.columns.length &&
    layout.columns.every(n=>Number.isInteger(n)&&n>=1&&n<=layout.width);
}

export function detectTemplate(X, bytes, kind) {
  if (bytes.byteLength > 12000000) throw new Error("模板大小不能超过 12 MB");
  const book=X.read(bytes,{bookFiles:true,sheetRows:25,sheetStyles:true});
  if(kind==="meals" && book.SheetNames.length<3) throw new Error("季度模板请保留三张月度工作表");
  const sheet=book.Sheets[book.SheetNames[0]];
  if (!sheet?.["!ref"]) throw new Error("找不到表头");
  const {e}=X.utils.decode_range(sheet["!fullref"] || sheet["!ref"]);
  if(e.c>=150 || e.r>=10000) throw new Error("模板范围超过 150 列或 10,000 行");
  const width=e.c+1;
  const value=(r,c)=>String(sheet[X.utils.encode_cell({r,c})]?.v??"").trim();
  let header=0;
  while(header<10 && !Array.from({length:width},(_,c)=>value(header,c)).some(s=>["姓名","员工姓名","员工编号"].includes(s))) header++;
  if(header===10) throw new Error("请在前十行内设置姓名表头");
  const merges=sheet["!merges"] || [];
  const start=header+1+Number(merges.some(m=>m.s.r===header && m.e.r>header));
  const headers=Array.from({length:start},(_,r)=>Array.from({length:width},(_,c)=>value(r,c)));
  const names=Array.from({length:width},(_,c)=>headers.at(-1)[c] || headers[header][c]);
  if(kind==="meals") headers[header].forEach((v,i)=>{
    const meal=v.replace("中餐","午餐");
    if(["早餐","午餐","晚餐"].includes(meal) && start===header+2){
      names[i]=meal+"标准";
      names[i+1]=meal+"次数";
    }
  });
  const canonical=names.map(label=>{
    const clean=label.replace(/\s+/g,"").replace("中餐","午餐").replace(/[（(].*$/,"");
    return clean.endsWith("法定加班费")?"法定加班费":aliases[clean] || clean;
  });
  const columns=fields[kind].map((name,i)=> {
    if(kind==="meals" && name.endsWith("次数") && canonical[i]==="次数") return i+1;
    return canonical.indexOf(name)+1;
  });
  // Retain cell style indices, not the source rows, formulas, names or notes.
  const xml=path=>new TextDecoder().decode(book.files[path]?.content);
  const styles=xml("xl/styles.xml");
  const cellStyles={};
  for(const [,addr,index] of xml("xl/worksheets/sheet1.xml").matchAll(/<c\s+r="([A-Z]+\d+)"\s+s="(\d+)"/g)) {
    if(X.utils.decode_cell(addr).r<=start+11) cellStyles[addr]=index;
  }
  return {headers, start, width, names, columns, styles, cellStyles,
    widths:sheet["!cols"]?.map(col=>col?.wch || 15),
    merges:merges.filter(m=>m.e.r<start)};
}

export function workbookBytes(X, kind, reports, template) {
  if(template && !validMapping(kind,template)) throw new Error("请检查字段与列号");
  const defaults=fields[kind];
  const start=template?.start ?? (kind==="salary"?4:3);
  const columns=template?.columns || defaults.map((_,i)=>i+1);
  const width=template?.width || columns.length;
  const book=X.utils.book_new();
  for(const report of reports){
    const title=report.period+" "+titles[kind]+(report.missing?"（缺少当月资料）":"");
    const header=template?.headers.map(row=>row.slice()) || [...Array.from({length:start-1},()=>[]),defaults];
    if(!template || start>=(kind==="salary"?4:3)) header[kind==="salary"?1:0][0]=title;
    const rows=report.missing?[]:[...report.rows,report.totals].map(row=>{
      const out=Array(width).fill(null);
      row.forEach((v,i)=>out[columns[i]-1]=v);
      return out;
    });
    if(report.missing && !header.some(row=>row[0]===title)) rows.push([title]);
    const sheet=X.utils.aoa_to_sheet([...header,...rows]);
    sheet["!cols"]=Array.from({length:width},(_,i)=>({wch:template?.widths?.[i] || 17}));
    sheet["!merges"]=template?.merges || [];
    if(template){
      for(let r=start;r<start+rows.length;r++)for(let c=0;c<width;c++){
        const addr=X.utils.encode_cell({r,c});
        if(!sheet[addr] && template.cellStyles[addr]) sheet[addr]={t:"s",v:""};
      }
      sheet["!ref"]=X.utils.encode_range({s:{r:0,c:0},e:{r:start+rows.length-1,c:width-1}});
    }
    X.utils.book_append_sheet(book,sheet,report.period);
  }
  const bytes=X.write(book,{type:"array",bookType:"xlsx",compression:true});
  if(!template?.styles) return new Uint8Array(bytes);
  // SheetJS CE writes values but not arbitrary client styles. Put only the
  // stylesheet and cell style IDs back in the freshly generated package.
  const zip=X.CFB.read(new Uint8Array(bytes),{type:"buffer"});
  const replace=(path,xml)=>{
    const file=X.CFB.find(zip,path);
    file.content=new TextEncoder().encode(xml);
    file.size=file.content.byteLength;
  };
  replace("/xl/styles.xml",template.styles);
  reports.forEach((_,i)=>{
    const path="/xl/worksheets/sheet"+(i+1)+".xml";
    const xml=new TextDecoder().decode(X.CFB.find(zip,path).content);
    replace(path,xml.replace(/<c r="([A-Z]+\d+)"([^>]*)>(<v><\/v><\/c>)?/g,(tag,addr,attrs,empty)=>{
      const id=template.cellStyles[addr];
      if(id==null)return tag;
      const rest=attrs.replace(/ s="\d+"/g,"");
      return '<c r="'+addr+'" s="'+id+'"'+(empty?"/>":rest+">");
    }));
  });
  return X.CFB.write(zip,{fileType:"zip",type:"buffer",compression:true});
}
