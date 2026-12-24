import {createContext,useContext,useLayoutEffect,useState} from 'react'
import Icon from './Icon.jsx'
import {english} from './english.js'
import {localizeWidgets} from './widgetLanguage.js'

const palettes={mist:'雾粉灰青',cobalt:'钴蓝',sage:'原版绿'}
const languages={'zh-CN':'简体中文',en:'English'}
const storage='nexus.personal.appearance'
const Settings=createContext(null)

function load(){
  let saved
  try{saved=JSON.parse(localStorage.getItem(storage))}catch{}
  return {
    theme:Object.hasOwn(palettes,saved?.theme)?saved.theme:'mist',
    language:Object.hasOwn(languages,saved?.language)?saved.language:'zh-CN'
  }
}

export function Appearance({children}){
  const [prefs,setPrefs]=useState(load)
  const {theme,language}=prefs
  useLayoutEffect(()=>{
    document.documentElement.dataset.palette=theme
    document.documentElement.lang=language
    document.title=language==='en'?'Nexus-AI · Personal':'Nexus-AI · 个人版'
    try{localStorage.setItem(storage,JSON.stringify(prefs))}catch{}
  },[prefs,theme,language])
  useLayoutEffect(()=>{
    if(language==='en')return localizeWidgets({
      hosts:'#root,.rp-preview',
      skip:'script,style,[contenteditable=true],[translate=no],.rb-name b,.rb-inner h2,.rb-latest b,.wd-owner,.wb-decision strong,.mp-project strong,.rx-title strong,.rb-inner td,.nc-mine',
      text:translate
    })
  },[language])
  return <Settings.Provider value={{prefs,setPrefs}}>{children}</Settings.Provider>
}

export function useInterfaceLanguage(){
  return useContext(Settings).prefs.language
}

export function Preferences(){
  const {prefs,setPrefs}=useContext(Settings)
  const choices=(key,options,label)=><section>
    <h3 id={'pref-'+key}><Icon name={key} size={16}/>{label}</h3>
    <div role="group" aria-labelledby={'pref-'+key}>
      {Object.entries(options).map(([id,name])=>
        <button key={id} data-choice={id} aria-pressed={prefs[key]===id}
          onClick={()=>setPrefs(prev=>({...prev,[key]:id}))}>
          {key==='theme'?<><i/>{name}</>:<span translate="no" lang={id}>{name}</span>}
        </button>)}
    </div>
  </section>
  return <>
    <strong>设置</strong>
    {choices('theme',palettes,'主题颜色')}
    {choices('language',languages,'界面语言')}
  </>
}

// Only translate presentation strings. Keep form values, prompt actions and API data unchanged.
const labels={
  '基于':'Based on','版本管理':'Version history','规则版本管理':'Rule versions','公司规则版本':'Company rule versions',
  '历史版本':'Past version','尚未生效':'Scheduled','变更对比':'Changes','计薪项目':'Pay item','对比':'Compare',
  '读取生效规则':'Reading current rules','比对新旧规则':'Comparing versions','送审前核对':'Checking submission',
  '核对条款、依据和生效月':'Checking terms, sources and dates','选择对比版本':'Compare versions',
  '选择版本':'Select version','两版计薪标准一致':'No pay differences','未发现差异':'No changes',
  '按逐日考勤统计夜班次数 · 试用期仅计底薪':'Daily night shifts count. Probation pays base salary only.',
  '暂时无法显示本次核算明细。':'Unable to display this payroll run.','重试':'Retry',
  '员工管理':'Team','负责公司':'Clients','算薪进度':'Payroll progress','送审记录':'Submissions','已归档单数':'Archived runs',
  '待核实项目':'Items to check','搜索员工或公司':'Search team or clients','全部月份':'All months','本月生效':'Selected month',
  '档案月份':'Period','审核时间':'Review time','提交时间':'Submitted','审核结果':'Decision','查看待审':'Review',
  '当前经办':'Handled by','归档人':'Archived by','规则送审':'Rule submissions','规则生效月':'Effective month',
  '未发起':'Not started','待处理':'Open','规则待发布':'Unpublished','薪资核算中':'In progress','尚无送审记录':'No submissions',
  '为什么不能继续':'What is blocking this?','现在还缺什么':'What is missing?','已确认了什么':'What has been confirmed?',
  '打开薪资核算选月':'Choose a payroll period','参考当月标准':'Use this month’s standard','各地标准不同':'Rates vary by city',
  '稍后处理':'Leave for later','规则已生效':'Rules active',
  '未发起算薪':'Payroll not started','草稿待核对':'Draft to review','待建规则':'Rules needed','待经理审批':'With manager','退回修改':'Returned',
  '列表':'List','卡片':'Cards','跟踪日志':'Activity log','按操作人筛选':'Filter by operator',
  '搜索日志':'Search activity','全部操作人':'All operators','暂无匹配的记录':'No matching activity',
  '搜索操作、数字员工或编号':'Action, agent or ID','· 在线预览':'· Preview',
  '选择章节':'Select section','搜索全文':'Search document','关闭预览':'Close preview','核实记录':'Verification history',
  '上一段':'Previous','下一段':'Next','未找到匹配内容':'No matching text','计薪标准':'Pay standards',
  '查看计薪标准草稿及依据':'Review draft and sources','查看现行规则与依据':'Current policy and sources',
  '预览制度文档':'Previewed policy','下载制度文档':'Downloaded policy','保存规则草稿':'Saved policy draft',
  '接收制度资料':'Received policy documents','建立客户档案':'Created client','批准并发布规则':'Approved and published rules',
  '用户':'User','关闭':'Close','发送':'Send','公司全称':'Company name','建议提问':'Suggestions',
  '规则与依据':'Rules and sources','月度资料与核算':'Monthly payroll','制度原件':'Original policy',
  '尚未整理薪资规则':'No payroll rules yet','尚无核算批次':'No payroll runs yet','尚未生成工资表':'No pay sheet yet',
  '等待导入':'Waiting for import','退回原因':'Reason for return','取消':'Cancel',
  '请说明需要业务员补充或修改的内容':'Describe what the clerk needs to add or change.',
  '拟生效月':'Proposed start','生效月':'Effective from','提交':'submitted','处理时间':'Reviewed','最近更新':'Updated',
  '正在读取…':'Loading…','返回上页':'Go back','切换到业务员':'Switch to clerk','切换到业务经理':'Switch to manager',
  '姓名':'Name','客户已建档':'Client added','规则草稿已保存':'Draft saved',
  '草稿已提交':'Draft submitted','规则待审批':'Rules awaiting review','规则已退回':'Rules returned',
  '规则已发布':'Rules published','复核完成，待归档':'Reviewed, ready to archive','资料待核实':'Files to verify',
  '我会对照花名册，逐人核对考勤。遇到姓名不清或对不上人的记录，我会标出原图和行号。':'I check attendance against the roster and flag unclear or unmatched names with their source and row number.',
  '我把工资标准、假期折算和补贴写进计薪规则。有不明确的条款，我会请阿岚跟您确认。':'I draft rules for pay, leave and allowances. Lan will check any unclear terms with you.',
  '我按岗位逐人核算工资，区分当期支付和延付，核对驻场人员有没有漏算。':'I calculate pay by role, separate current and deferred pay, and check for missing on-site staff.',
  '我核对休假扣减、同岗分摊和跨期餐费，逐笔检查差额，再交付结果。':'I verify leave deductions, shared allocations and meal expenses across periods before releasing results.',
  '您告诉我先算哪家公司的工资，我来安排。需要您决定时，我会把差异和依据一起报给您。':'Tell me which company to start with. I coordinate the team and bring you the figures and sources for any decisions.',
  '智能看板':'Dashboard','工作台':'Workspace','薪酬事务所':'Payroll Office','客户中心':'Clients',
  '薪资核算':'Payroll','待办中心':'Tasks','设置':'Settings','切换身份':'Switch role','切换到':'Switch to',
  '原版绿':'Sage','雾粉灰青':'Rose Mist','钴蓝':'Cobalt','主题颜色':'Theme','界面语言':'Language',
  '消息通知':'Notifications','暂无业务通知':'No notifications','打开工作台':'Open workspace',
  '员工工牌与流程指南':'Employee badges and workflow guide','员工工牌':'Staff badges','流程指南':'Workflow guide',
  '员工工牌与算薪流程指南':'Employee badges and payroll guide','返回事务所':'Back to office',
  '返回办公室':'Back to office','返回工位':'Back to chat','返回工作台':'Back to workspace',
  '进入工位':'Open workspace','左右拖动':'Drag to browse','上一张工牌':'Previous badge','下一张工牌':'Next badge',
  '审核中心':'Review center','待审核':'Pending review','规则待审核':'Rules awaiting review','已交给业务经理':'Sent to manager','审批中心':'Approvals','业务经理':'Manager','业务员':'Clerk','业务经理审批':'Manager sign-in','业务员登录':'Clerk sign-in',
  '进入审批中心':'Open approvals','进入数字员工办公室':'Open office','授权码':'Access code','输入本机算薪服务的授权码':'Enter your local payroll access code',
  '工资所属月':'Pay period','当月无生效规则':'No active rules','未开始':'Not started','在用客户':'Active clients',
  '全部客户':'All clients','进行中':'In progress','已归档':'Archived','搜索公司':'Search clients',
  '待我处理':'My tasks','待我审批':'Pending review','我已审批':'Reviewed','我的规则申请':'My requests',
  '未找到匹配的公司':'No matching clients','暂无审批记录':'No past reviews','暂无待审批规则':'No pending reviews',
  '暂无待办事项':'No pending tasks','暂无对应批次':'No matching runs','暂无客户':'No clients',
  '客户公司':'Clients','客户概览':'Client overview','本月算薪人数':'Payroll headcount','处理中':'In progress',
  '待补资料':'Files needed','本月算薪进度':'Payroll progress','暂无当期项目':'No projects this month',
  '待上传客户照片':'Images needed','待导入月表':'Sheets needed','待核实资料':'To verify','待核实':'To verify',
  '待算薪':'Ready to run','待归档':'To archive','已暂停':'Paused','待审批':'Pending','已退回':'Returned',
  '数字员工成果':'Agent activity','统筹项目':'Coordinated','已导入资料':'Imported','规则生效':'Rules active',
  '已核算':'Calculated','本月动态':'Latest activity','需要我处理':'My tasks','当期项目':'Current projects',
  '暂无进行中的项目':'No active projects','家':'','人':'people','查看全部':'View all','经办人':'Owner','涉及范围':'Scope',
  '与阿岚对话':'Chat with Lan','项目进度':'Projects','待确认':'Pending','最近完成':'Completed',
  '检索公司':'Find a client','未找到匹配项目':'No matching projects','暂无此类项目':'No matching projects',
  '暂无近期项目':'No recent projects','开始第一项委托':'Start your first task','查看全部待办':'View all tasks',
  '打开客户中心':'Open clients','请阿岚新建公司':'Add a client with Lan','空闲':'Idle','工作中':'Working','对话中':'Chatting',
  '今天要办什么？可以告诉我公司名称、月份和具体要求。':'What can I help with? Tell me the company, month and what you need.',
  '新建公司':'Add client','月度算薪':'Run payroll','变更规则':'Change rules','告诉阿岚你的要求…':'Tell Lan what you need…',
  '邀请小文和小规加入':'Inviting Wen and Gui','查看邀请记录':'View invitation',
  '处理过程':'Activity',
  '已整理':'Prepared','读取资料':'Reading files','整理原文':'Cleaned text','提取岗位与底薪':'Roles and base pay',
  '核对底薪':'Checking rates','同岗底薪有差异':'Conflicting rates','需补充标准':'Rates needed',
  '未找到对应的岗位和底薪':'No paired roles and rates found','保存整理稿':'Saving document',
  '薪酬制度整理稿':'Pay policy notes','下载整理稿':'Download','未找到可配对的岗位与底薪列':'No matching role and base pay columns',
  '核对同一岗位的底薪标准':'Compare base pay by role','保存原件和整理稿':'Save originals and notes',
  '已就位':'Ready','待接手':'Standing by','继续添加文件':'Add more files','，或拖到这里':', or drop them here',
  '已选择':'Selected','确定':'Confirm',
  '制度 DOCX 或规则参数 JSON · 单份不超过 12 MB':'Policy DOCX or rules JSON · One file up to 12 MB',
  '点击发送后，小文才会接收文件。':'Wen receives the file only when you send it.',
  '每次请选择一份制度文件。':'Choose one policy file at a time.',
  '请使用 DOCX 制度文件或 JSON 规则参数。':'Choose a DOCX policy or a JSON rules file.',
  '文件是空的，请重新选择。':'This file is empty. Choose another file.',
  '文件超过 12 MB，请重新选择。':'File exceeds 12 MB. Choose another file.',
  '选择或拖入资料':'Add or drop files','本轮授权在线分析':'Allow online analysis','已授权本轮脱敏内容外发':'Analysis allowed this turn',
  '仅授权本轮在线模型分析，请先确认本轮内容已经脱敏':'Only allow online analysis for this turn. Remove personal data first.',
  '发送即确认本轮内容已脱敏，允许在线模型分析。请勿提供姓名、身份证号等个人信息。':'Sending permits online analysis of this turn. Remove names, ID numbers and other personal data first.',
  '公司全称和计薪要求':'Company name and pay rules','选择通用规则':'Choose a template',
  '通用规则模板':'Pay rule templates','月薪＋夜餐补助':'Monthly pay + night meal allowance','基础月薪':'Base monthly pay',
  '岗位名称':'Job title','岗位底薪（元/月）':'Monthly base (CNY)','最低工资（元/月）':'Monthly minimum (CNY)',
  '月折算天数':'Monthly divisor (days)','夜餐补助（元/班）':'Night meal (CNY/shift)',
  '移除岗位':'Remove position','添加岗位':'Add position','返回上传':'Back to upload','放入对话':'Attach to chat',
  '请上传制度、表格、图片或压缩包，我会按来源整理。没有现成资料也可以选通用规则。':'Upload policies, spreadsheets, images or a ZIP. You can also choose a template.',
  '岗位和底薪来自刚才的表格，请核对。':'Review the jobs and pay imported from your sheets.',
  '同一岗位有多个底薪标准，已留空，请对照原表确认。':'Conflicting rates are blank. Check them against the source.',
  'Word（DOCX）、Excel、PDF、图片、ZIP、CSV、TXT、JSON 等':'DOCX, Excel, PDF, images, ZIP, CSV, TXT, JSON and more',
  '支持多选 · 单份 12 MB 以内，合计不超过 30 MB':'Multiple files · 12 MB each, 30 MB total',
  '每次最多选择 20 份资料。':'Choose up to 20 files.',
  '资料合计超过 30 MB，请分批上传。':'Keep the total below 30 MB.',
  '按最低工资折算法定加班，试用期只发底薪。绩效、质量、安全考核和三餐费用暂不计入。':'Holiday overtime uses the minimum wage. Probation uses base pay only. Performance, quality, safety and meals are excluded.',
  '岗位名称重复，请合并或更名。':'Combine or rename duplicate job titles.',
  '请填写岗位名称。':'Enter a job title.','金额必须大于零，最多保留两位小数。':'Enter positive amounts with at most two decimal places.',
  '请填写有效的月折算天数，最多 31 天。':'Enter a valid monthly divisor up to 31 days.',
  '查看核算进度':'Check progress','已有整理好的月表':'I have the prepared sheets','客户发来的资料还没整理':'I have unsorted client files',
  '发起算薪':'Start payroll','继续算薪':'Resume payroll','上传月度资料':'Upload monthly files','使用演示资料':'Use sample files',
  '确认任务':'Confirm task','核对生效规则':'Check policy','扫描月表':'Scan sheets','核对资料':'Check records',
  '计算工资':'Calculate pay','比对明细与汇总':'Compare totals','整理报表':'Collect reports','定位待核记录':'Locate issues',
  '已收进薪资核算':'Saved in payroll','月度工资表':'Monthly payroll',
  '查看当前规则':'Show current rules','继续核对规则':'Continue review','查看审核进度':'Check approval',
  '每月算薪需要哪些资料？':'Which files do I need?','夜餐补助改为每班 18 元':'Change meal allowance to ¥18 per shift',
  '请告诉我公司全称。小文会接收制度资料，小规负责起草首版薪酬规则。':'Tell me the full company name. Wen will collect the policies and Gui will draft the first set of rules.',
  '我先核对公司、月份和已有资料。需要补充的地方，小文会告诉您。资料确认后，小财算薪，小审复核。':'I’ll check the company, month and current records. Wen will flag missing items. Once you confirm the records, Cai will calculate pay and Shen will review it.',
  '经办 / 归档人':'Handler / Archived by','审核人 / 意见':'Reviewer / Comments','算薪已归档':'Archived','算薪中':'In progress',
  '客户照片已识别':'Client photos processed','规则状态':'Rule status','未找到匹配的员工':'No matching employees',
  '暂未分配公司':'No clients assigned','暂无员工记录':'No employee records','正在准备月表…':'Preparing files…','员工主数据、考勤、扣款、用餐、月度指标（.xlsx）':'Roster, attendance, deductions, meals and metrics (.xlsx)',
  '可附客户发来的照片、截图（JPG、PNG）':'Optional client photos and screenshots (JPG, PNG)',
  '告诉我哪项标准需要调整，也可以上传制度通知。我会请小规对照已发布的版本整理变化。':'Tell me which rule to adjust or upload a policy notice. Gui will compare it with the published rules.',
  '提交依据':'Supporting documents','审批操作':'Review actions','批准并发布':'Approve and publish','首版规则':'Initial rules',
  '输入资料':'Inputs','核算结果':'Results','员工名册':'Roster','月度指标':'Monthly metrics','当月适用':'Effective this month',
  '正在读取月度进度…':'Loading monthly progress…','正在验证身份…':'Verifying account…','正在处理':' is working',
}
function translate(value){
  const key=value.trim()
  if(Object.hasOwn(labels,key))return value.replace(key,labels[key])
  if(/^进入(阿岚|小文|小规|小财|小审)的工位$/.test(key))return 'Open '+english(key.slice(2,4))+'’s workspace'
  const countStep=key.match(/^(清理文字，按来源整理 |提取 |)(\d+)( 段原文| 个岗位的底薪记录| 个岗位的底薪有差异，留待核实)$/)
  if(countStep)return countStep[1]==='提取 '?'Extract base pay for '+countStep[2]+' roles':countStep[1]?'Clean and group '+countStep[2]+' sections by source':'Check '+countStep[2]+' conflicting rates'
  const steps=key.match(/^查看处理过程 · (\d+) 步$/)
  if(steps)return 'View activity · '+steps[1]+(steps[1]==='1'?' step':' steps')
  const count=key.match(/^(.+) ([0-9,]+|—) (家|人)$/)
  if(count && Object.hasOwn(labels,count[1]))return labels[count[1]]+' '+count[2]
  if(/^经办人　/.test(key))return value.replace('经办人','Owner')
  if(/^(薪资规则|规则) [A-Z0-9]+$/.test(key))return value.replace(/薪资规则|规则/,'Rules')
  return english(value)
}
