import { test } from "node:test";
import assert from "node:assert/strict";
import { readBundle, prepareCompany, onboardingTeam, reviseRules, intakeMessage } from "../src/pages/company-intake.js";

const staff=[["员工编号","岗位"],["Y001","设计师"],["Y002","版师"]];
const salaries=[["岗位","月薪标准（元）"],["设计师",8600],["版师",7800]];
const terms=[["计薪周期","月薪"],["考勤标准","按应出勤天数折算"],["适用范围","全体员工"],["生效日期","2026-08-01"]];
const read=(...sheets)=>readBundle([{name:"上传测试.xlsx"}],{read:async()=>({sheets}),previewRows:sheet=>sheet});

test("新建公司分配两名员工，已有客户的常规任务独立处理",()=>{
  assert.deepEqual(onboardingTeam("帮我新建一家公司"),[0,1]);
  assert.equal(onboardingTeam("给 A 公司算薪"),null);
});
test("按员工编号统计人数，跨表关联岗位工资",async()=>{
  const data=await read(terms,staff,salaries);
  assert.deepEqual(data.roster.map(v=>v.base),["8600","7800"]);
  const result=prepareCompany(data,"");
  assert.equal(result.setup.count,2);
  assert.equal(result.effectiveDate,"2026-08-01");
  assert.equal(result.setup.period,"月薪");
});
test("重复编号、缺失员工表、岗位工资冲突不能自动建档",async()=>{
  await assert.rejects(read([...staff,staff[1]]),/重复/);
  await assert.rejects(read(terms),/员工表/);
  await assert.rejects(read(staff,salaries,[["岗位","工资标准"],["版师",8000]]),/不一致/);
});
test("缺失考勤标准可通过对话补充",async()=>{
  const data=await read(staff,salaries);
  assert.throws(()=>prepareCompany(data,""),/考勤标准/);
  assert.equal(prepareCompany(data,"考勤标准：按应出勤天数折算").setup.attendance,"按应出勤天数折算");
});

const sampleDraft={summary:"工资标准　按员工表计薪\n发薪日：次月 10 日",scope:"全体员工",effectiveDate:"2026-08-01",materials:["考勤表"]};
test("小规连续修订保留上一轮结果，问题不改动条款",()=>{
  const first=reviseRules("发薪日改为次月 15 日",sampleDraft);
  assert.match(first.summary,/次月 15 日/);
  const next=reviseRules("适用范围改为全体正式员工",{...sampleDraft,summary:first.summary});
  assert.equal(next.update.scope,"全体正式员工");
  assert.equal(next.summary,first.summary);
  assert.equal(reviseRules("每月需要哪些资料？",sampleDraft).answer,"考勤表");
  assert.equal(reviseRules("发薪日能否改到 15 日？",sampleDraft).summary,undefined);
});
test("无效日期和含糊要求不覆盖规则草稿",()=>{
  for (const text of ["生效日改为2026-02-30","发薪日改为次月32日","帮我想想怎么改","不要修改发薪日"]) {
    assert.equal(reviseRules(text,sampleDraft).summary,undefined);
  }
});

test("阿岚转交建档意图，只把明确提供的公司名带入待发消息",()=>{
  for(const text of ["新建公司 云杉设计有限公司","请帮我新建一家公司，叫云杉设计有限公司","公司名称：云杉设计有限公司","云杉设计有限公司"]) {
    assert.deepEqual(intakeMessage(text),{name:"云杉设计有限公司",note:""});
  }
  for(const text of ["","帮我新建一家公司","新建公司","公司建档","计薪周期：月薪","如何新建公司？"])
    assert.equal(intakeMessage(text).name,"");
});
test("公司名、补充说明可合并发送，已有公司只将消息作为补充说明",()=>{
  assert.deepEqual(intakeMessage("为民设计公司\n按月发放，假期顺延。"),{name:"为民设计公司",note:"按月发放，假期顺延。"});
  const note="适用范围：全员\n生效日期：2026-09-01";
  assert.deepEqual(intakeMessage("新建公司 云杉设计有限公司，适用范围：全员，生效日期：2026-09-01"),{name:"云杉设计有限公司",note});
  assert.deepEqual(intakeMessage("云杉设计有限公司\n"+note),{name:"云杉设计有限公司",note});
  assert.deepEqual(intakeMessage(note,"公司 A"),{name:"公司 A",note});
});
