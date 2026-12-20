import test from "node:test";
import assert from "node:assert/strict";
import { setAccount } from "../src/accounts.js";
import { continueFirst,firstErrors,firstNotices,firstPlan,firstSample,firstStatus,firstTrial,parseFirstSheet,readFirst,stepFirst } from "../src/firstPayroll.js";

const storage = new Map();
Object.defineProperty(globalThis,"localStorage",{value:{
  getItem:k => storage.get(k) ?? null,
  setItem:(k,v) => storage.set(k,v),
  key:i => Array.from(storage.keys())[i],
  get length() {return storage.size;},
}});
test.beforeEach(() => { storage.clear();setAccount("sales"); });

const version = {
  version:1,revision:1,scope:"劳务派遣全体员工",effectiveDate:"2026-08-01",
  summary:[
    "服务范围　劳务派遣，登记 2 人，按月薪计薪。","工资标准　按员工表内岗位基本工资","考勤标准　每日 8 小时",
    "出勤折算　月薪标准 × 实际出勤天数 ÷ 应出勤天数。","补贴与扣减　每次夜班补贴 35 元",
    "异常处理　缺少工资标准或考勤依据时暂停，交由经办人核对。",
  ].join("\n"),
};
const row = {month:"2026-08",code:"X1",versions:[version],
  setup:{service:"劳务派遣",revision:1,count:2,period:"月薪",base:"按员工表内岗位基本工资",attendance:"每日 8 小时"}};
const plan = firstPlan(row);
const send = (action,input) => stepFirst(row,readFirst(row)?.at,action,input);
const start = () => send("import",{rows:firstSample(row,plan),file:"工资记录.xlsx"});
const confirm = () => send("audit",{rows:readFirst(row).rows.map(r=>({...r,confirmed:true}))});

test("新公司按生效日选版，拦截月中切换、范围不匹配及未支持的补贴",()=>{
  const next = {...version,version:2,effectiveDate:"2026-09-01",summary:version.summary.replace("35 元","18 元")};
  const company = {...row,versions:[version,next]};
  assert.equal(firstPlan(company).rate,35);
  assert.equal(firstPlan({...company,month:"2026-09"}).rate,18);
  assert.equal(firstStatus({...company,month:"2026-07"}),null);
  for (const patch of [{revision:2},{effectiveDate:"2026-08-09"},{scope:"A组"},{summary:version.summary+"\n全勤奖 80 元"}])
    assert.ok(firstPlan({...row,versions:[{...version,...patch}]}).error);
});

test("建档员工优先，上传按表头映射，月份、工号和出勤错误逐行阻断",()=>{
  const roster = [{id:"D-01",job:"前台",base:"3500"},{id:"D-02",job:"主管",base:"6500"}];
  const sample = firstSample({...row,roster},plan);
  assert.equal(sample[0].base,"3500");
  const fields = [...plan.fields].reverse();
  const sheet = [fields.map(([,label])=>label),...sample.map(r=>fields.map(([k])=>r[k]))];
  const rows = parseFirstSheet(sheet,plan);
  assert.equal(firstTrial(rows,plan)[0].amount,3640);
  assert.throws(()=>parseFirstSheet(sheet.slice(1),plan));
  Object.assign(rows[1],{id:"D-01",month:"2026-09",due:"0",actual:"3",nights:"4"});
  const [a,b] = firstErrors(rows,plan);
  assert.ok(a.id && b.id && b.month && b.due && b.nights);
  assert.throws(()=>firstTrial(rows,plan));
});

test("业务员退回、更正重算、归档防改；跨月可查通知且数据独立",()=>{
  start();
  assert.throws(()=>send("audit",{rows:readFirst(row).rows}));
  confirm();
  send("trial");
  assert.equal(readFirst(row).results[0].amount,4640);
  send("submit");
  setAccount("manager");
  assert.throws(()=>send("archive"));
  setAccount("sales");
  assert.throws(()=>send("return",{reason:" "}));
  send("return",{reason:"请核对第一人夜班次数"});
  assert.throws(()=>send("submit"),/退回/);
  assert.equal(firstStatus(row).assignee,"sales");
  setAccount("sales");
  send("correct");
  const rows = readFirst(row).rows;
  rows[0].nights = "3";
  send("save",{rows});
  confirm();send("trial");send("submit");
  const september = {...row,month:"2026-09"};
  assert.equal(firstStatus(september).stage,"idle");
  assert.equal(firstNotices(september)[0].assignee,"sales");
  assert.equal(firstNotices({...row,code:"X2"}).length,0);
  setAccount("sales");send("archive");
  assert.equal(firstStatus(row).state,"done");
  assert.equal(readFirst(row).results[0].amount,4605);
  assert.ok(readFirst(row).events.some(e=>e.result.includes("夜班数 4 → 3")));
  assert.throws(()=>send("return",{reason:"修改"}));
  setAccount("sales");
  assert.throws(start);
});

test("新规则发布后清理旧的待审结果，过期操作被阻断",()=>{
  start();
  const old = firstStatus(row);
  confirm();
  assert.throws(()=>stepFirst(row,old.at,"trial"));
  send("trial");send("submit");
  const updated = {...row,versions:[version,{...version,version:2}]};
  assert.equal(firstStatus(updated).assignee,"sales");
  setAccount("manager");
  assert.throws(()=>stepFirst(updated,firstStatus(updated).at,"archive"));
});

test("固定标准和应出勤天数以发布规则为准，不以示例金额替代",()=>{
  const setup = {...row.setup,base:"固定月薪 5200 元",attendance:"每日 8 小时，月计薪 21.75 天"};
  const company = {...row,setup,versions:[{...version,summary:version.summary.replace(row.setup.base,setup.base).replace(row.setup.attendance,setup.attendance)}]};
  const active = firstPlan(company);
  const rows = firstSample(company,active);
  assert.equal(rows[1].base,"5200");
  assert.equal(rows[0].due,"21.75");
  assert.equal(firstTrial(rows,active)[0].amount,5340);
  rows[1].due = "22";
  assert.throws(()=>firstTrial(rows,active));
});

test("自动交接只跑已授权的版本，退回或规则变化时不会推进到归档",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  storage.set("nexus:client-profiles:v1", JSON.stringify([{code:row.code,name:"客户"}]));
  storage.set("nexus:setup:v1:X1",JSON.stringify(row.setup));
  storage.set("nexus:rules:v1:X1",JSON.stringify(row.versions));
  start();confirm();
  assert.equal(firstStatus(row).state,"waiting");
  continueFirst(row,readFirst(row).at);
  assert.equal(firstNotices(row).length,0);
  t.mock.timers.tick(2600);
  assert.equal(firstStatus(row).owner,"小财");
  t.mock.timers.tick(2600);
  assert.equal(firstStatus(row).owner,"小审");
  t.mock.timers.tick(2500);
  assert.equal(firstStatus(row).stage,"review");
  send("return",{reason:"重新核对"});
  assert.throws(()=>continueFirst(row,readFirst(row).at));
  send("correct");confirm();continueFirst(row,readFirst(row).at);
  storage.set("nexus:rules:v1:X1",JSON.stringify([{...version,version:2}]));
  t.mock.timers.tick(2600);
  assert.equal(readFirst(row).stage,"audit");
  assert.equal(firstStatus(row).state,"waiting");
});
