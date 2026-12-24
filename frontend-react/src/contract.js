// Both exports and the preview use the same unsigned, anonymised draft.
// Official blank forms and the differences between the two signatory pairs are linked in README.md.
const signatureDate = "　　 年　　月　　日";
const representative = "法定代表人或委托代理人签字";
const section = (heading, ...lines) => ({heading,lines});

function dateLabel(value) {
  const [year,month,day] = value.split("-").map(Number);
  return year+" 年 "+month+" 月 "+day+" 日";
}

function agreement({agency,client,term,job,location,hours,pay,payday}) {
  return [
    {title:"劳务派遣协议", fields:[
      ["甲方（用工单位）",client], ["乙方（劳务派遣单位）",agency], ["签订日期",signatureDate]
    ]},
    {sections:[
      section("一、协议双方",
        "甲方　"+client+"　　统一社会信用代码　__________________",
        "乙方　"+agency+"　　派遣经营许可证号　__________________",
        "双方依据《中华人民共和国劳动合同法》《劳务派遣暂行规定》等规定，经协商一致，订立本协议。"),
      section("二、派遣安排",
        "第一条　乙方应向甲方出示有效的经营许可证，与被派遣劳动者签订书面劳动合同，并告知劳动者本协议中与其权益有关的事项。",
        "第二条　协议有效期及本次派遣期限均自 "+term+"。",
        "第三条　派遣岗位为"+job+"，人数为一人。岗位性质由双方核实后勾选并留存依据（□ 临时性　□ 辅助性　□ 替代性）。",
        "第四条　工作地点为"+location+"。双方书面确认上岗名单及职责。甲方不得将劳动者再派遣至其他单位。"),
      section("三、工时与休假",
        "第五条　本岗位实行"+hours+"。特殊工时须依法获批后执行。甲方负责记录出勤、落实休息休假，依法安排加班并核算相应报酬。")
    ]},
    {sections:[
      section("四、报酬与费用结算",
        "第六条　双方按同工同酬原则确定月基本工资为人民币 "+pay+" 元。甲方按月核对出勤、绩效及加班费，提供岗位相关福利。",
        "第七条　乙方每月 "+payday+" 日通过银行转账向劳动者支付上月工资并提供明细。双方结算争议不得导致拖欠工资。",
        "第八条　社会保险单位缴费暂按每人每月 ______ 元计，按经办机构核定金额据实结算。甲方按月转账给乙方，双方依法办理参保缴费。",
        "第九条　派遣服务费为每人每月 ______ 元。甲方每月 ____ 日前核对结算单，将应付费用转入乙方对公账户。双方不得向劳动者收费。"),
      section("五、安全保障与人员管理",
        "第十条　乙方负责上岗教育。甲方应告知职业危害，开展岗位培训，提供安全的工作条件及必要的防护用品。",
        "第十一条　发生事故时甲方及时救助并通知乙方，协助乙方申请工伤认定。乙方依法承担工伤保险责任，落实患病、医疗期及生育待遇。"),
      section("六、退回与补偿",
        "第十二条　甲方依法退回人员时，应书面说明理由并交接资料。乙方依法安置人员并支付应付的经济补偿。双方按责任及相关凭证结算费用。")
    ]},
    {sections:[
      section("七、违约责任与争议处理",
        "第十三条　一方违约应及时补救并赔偿由此造成的损失。双方对劳动者应承担的法定责任不因本协议而减免。",
        "第十四条　双方因本协议发生争议的，可先协商解决。协商不成的，可向有管辖权的人民法院起诉。"),
      section("八、协议生效",
        "第十五条　变更或提前终止本协议，双方应书面确认并妥善办理人员安置及费用清算。本协议一式两份，双方各执一份，经双方签字盖章后生效。")
    ],signatures:[["甲方（盖章）",representative,signatureDate],["乙方（盖章）",representative,signatureDate]]}
  ];
}

function employment({agency,client,employee,workerName,term,job,location,hours,pay,payday}) {
  return [
    {title:"劳动合同",subtitle:"（劳务派遣）",fields:[
      ["甲方（劳务派遣单位）",agency], ["乙方（劳动者）",(workerName||"姓名已脱敏")+"　"+employee], ["签订日期",signatureDate]
    ]},
    {sections:[
      section("一、合同双方",
        "甲方　"+agency+"　　统一社会信用代码　__________________",
        "法定代表人　____________　　派遣经营许可证号　____________",
        "住所及联系电话　________________________________________",
        "乙方姓名　"+(workerName||"____________")+"　　员工编号　"+employee,
        "身份证件号码　__________________　　电话　____________",
        "通讯地址　________________________________________________",
        "根据《中华人民共和国劳动法》《中华人民共和国劳动合同法》等规定，甲乙双方自愿订立本合同。"),
      section("二、劳动合同期限",
        "第一条　本合同为固定期限劳动合同，自 "+term+"。双方不约定试用期。"),
      section("三、派遣安排与工作内容",
        "第二条　甲方派遣乙方至"+client+"，派遣期限自 "+term+"。甲方应向乙方说明有关派遣协议内容。",
        "第三条　乙方在"+location+"从事"+job+"工作，按岗位职责完成任务并遵守安全操作规程。")
    ]},
    {sections:[
      section("四、工作时间与休息休假",
        "第四条　乙方实行"+hours+"。适用特殊工时须依法履行审批手续。甲方督促用工单位据实记录工时，保障乙方休息及休假权利。",
        "第五条　确需延长工作时间的，用工单位应履行法定程序。加班工资和补休按国家有关规定执行。"),
      section("五、劳动报酬与福利",
        "第六条　乙方月基本工资为人民币 "+pay+" 元。甲方每月 "+payday+" 日通过银行转账支付上月工资，并向乙方提供工资明细。",
        "第七条　乙方享有与用工单位同类岗位劳动者同工同酬的权利，并按规定享受岗位福利、绩效奖金和加班工资。",
        "第八条　乙方被退回且暂无工作期间，甲方按月支付不低于所在地人民政府规定的最低工资标准的报酬。"),
      section("六、社会保险、培训与劳动保护",
        "第九条　甲方依法为乙方办理社会保险并按时缴费，个人承担部分依法代扣代缴。发生工伤时，甲方及时申请工伤认定并落实相应待遇。",
        "第十条　甲方安排上岗教育并督促用工单位提供岗位培训、防护用品及职业危害告知。乙方有权拒绝违章指挥和强令冒险作业。")
    ]},
    {sections:[
      section("七、变更、解除与终止",
        "第十一条　变更本合同应由双方协商一致并书面确认。解除或终止合同时，甲方依法出具证明，办理档案及社保关系转移，支付应付的经济补偿。"),
      section("八、争议处理与文本留存",
        "第十二条　发生劳动争议时，双方可协商、申请调解或依法申请劳动仲裁。对仲裁裁决不服的，可依法提起诉讼。",
        "第十三条　本合同经双方签字或盖章后生效。一式两份，双方各执一份，乙方本人留存一份。")
    ],signatures:[["甲方（盖章）",representative,signatureDate],["乙方（本人签字）","",signatureDate]]}
  ];
}

export function contractPages(data) {
  const template = data.kind === "company" ? agreement : employment;
  return template({...data, term:data.sample?"【起止日期待核实】":dateLabel(data.start)+"至 "+dateLabel(data.end),
    pay:data.salary==null?"【待核实】":Number(data.salary).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2})});
}

export async function downloadContract(data,format) {
  const {wordBlob,pdfBlob} = await import("./contract-export.js");
  const pages=contractPages(data);
  const blob=await (format==="pdf" ? pdfBlob : wordBlob)(data,pages);
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;
  const type=data.kind === "company" ? "劳务派遣协议" : "派遣劳动合同";
  a.download=(data.sample?"劳动合同样稿_":data.code+"公司_")+data.employee+"_"+type+"_草稿_v"+data.version+"."+format;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
