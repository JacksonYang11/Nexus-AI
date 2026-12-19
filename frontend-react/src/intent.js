export function intent(raw = "") {
  const text = raw.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
  const codes = [...new Set(text.replace(/[A-Z]+/g, word =>
    /^[ABC]+$/.test(word) ? word : "").match(/[ABC]/g) || [])];
  const denied = /不|别|无需|无须|暂缓|暂停|停止|取消|撤销|放弃|禁止|先等|等会|稍后|拒绝|勿|还没|没让|未要求|算了吧/.test(text);
  const request = codes.length > 1 ? text.replace(/[,，]?缺什么一起告诉我[。.！!]?$/, "") : text;
  const inquiry = /[?？]|吗|么|没|哪|谁|为何|为什么|怎样|多少|什么|如何|能否|可否|是否|帮我查|我想知道|查询|进度|状态|情况|到哪|完成了|了吗|费用表|原图|原件|查看|查一下|只看|看看|给我看|资料|文件|示例|演示|假如|如果|假设|比如|例如|规则|公式|明细|核对|预览|算过|算好没|算完|了没|已算|什么意思|流程/.test(request);
  const month = /([0-9]{1,2}|[一二三四五六七八九十]{1,3})月/g;
  const months = [...text.matchAll(month)].map(m => +m[1].replace("八","8").replace("九","9"));
  const dates = [...text.matchAll(/(20[0-9]{2})[-./]([0-9]{1,2})/g)];
  months.push(...dates.map(m => +m[2]));
  const period = months.length ? "2026-" + String(months[0]).padStart(2,"0") : "";
  const dateMismatch = /(?:上|下)(?:个)?月|去年|明年/.test(text) ||
    months.some(m => m !== months[0] || (m !== 8 && !(m === 9 && codes.every(c => c === "A")))) ||
    [...text.matchAll(/([0-9零〇一二三四五六七八九]{4})年/g)].some(m =>
      !["2026","二零二六","二〇二六"].includes(m[1])) ||
    dates.some(m => m[1] !== "2026");
  const payrollAction = /算薪|计薪|跑薪|(?:核算|计算|算|结算|试算|重算|算算).{0,24}(?:工资|薪资|薪酬|工钱)|(?:工资|薪资|薪酬|工钱).{0,8}(?:算一下|算一算|算一遍|算出来|算算|重新算|开始核算|开始计算|开始结算)/.test(text);
  return {codes, denied, dateMismatch, period, payroll: !!text && payrollAction && !denied && !inquiry && !dateMismatch};
}
