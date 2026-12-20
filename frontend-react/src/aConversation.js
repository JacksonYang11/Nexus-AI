// A local interpretation of the two editable source fields in the demo.
// It only proposes a structured action. Role and state checks live in ProjectFlow.
export function aRequest(raw, selected) {
  const text = raw.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
  const ids = [...text.matchAll(/A[-－—]?(\d{1,3})(?!\d)/g)].map(m => "A-" + m[1].padStart(3, "0"));
  const id = ids[0] || selected;
  const night = /夜班/.test(text);
  const meal = /G13|跨期(?:餐费|补扣)/.test(text);
  const field = meal ? "meal" : "nights";
  const modify = /改成|改到|改为|改回|调整为|调为|更正为|修正为|改一下|修改|补录|更改/.test(text);
  if (modify && (night || meal) && !/标准|单价|每班|每个夜班|补助|补贴|规则/.test(text)) {
    if (/不|别|勿|无须|停止|放弃|拒绝|没让|禁止|暂停|暂缓|取消|如果|假设|能否|可否|是否|吗|[?？]|要是|假如|撤销|无需|暂时|等一下|能改|想了解|想问|会怎样|会如何|举例|比如|例如/.test(text))
      return {reply:"我先保留原值。需要更正时，请告诉我工号和确认后的数值。"};
    if (new Set(ids).size > 1 || (night && meal) || /[BC][-－—]?\d|[BC]公司/.test(text))
      return {reply:"请一次告诉我一名员工的一项更正，我会逐笔核对。"};
    const before = text.split(/原因|因为/)[0];
    // “从 4 班改为 6 班” states an expected old value, not a second instruction.
    const original = before.match(/(?:由|从)(\d+(?:\.\d+)?)(?:个)?(天|次|班|晚|元)?(?=改成|改到|改为|调整为|更正为|修正为)/);
    const instruction = original ? before.replace(original[0],"") : before;
    if (original?.[2] && (original[2] === "元") !== meal)
      return {reply:"原值与更正字段的单位不同，请再核对一下。"};
    if (/还是|或|另|以及|也改|再改|改成.*改成|[,。、;]\d/.test(instruction) || (instruction.match(/\d+(?:\.\d+)?(?:个)?(?:天|次|班|晚|元)/g) || []).length > 1)
      return {reply:"我还没改动资料，请您确认最终采用哪个数值。"};
    const amount = instruction.match(/(?:改成|改到|改为|改回|调整为|调为|更正为|修正为|改|为|是)(\d+(?:\.\d+)?)(?:个)?(天|次|班|晚|元)?(?=[,。!;、]|$|原因|因为)/);
    if (!amount || (!meal && (!id || amount[2] === "元")) || (meal && ((id && ids.length && id !== "A-011") || (amount[2] && amount[2] !== "元"))))
      return {reply:meal ? "请告诉我跨期餐费的金额，比如“把 G13 改成 80 元”。" : "我需要工号和夜班总数，比如“把 A-002 的夜班改成 6 班”。"};
    return {id:meal ? "A-011" : id, field, value:Number(amount[1]), ...(original && {expectedFrom:Number(original[1])}), reason:raw.split(/(?:原因[：:]?|因为)/).at(-1).trim() || raw};
  }
  if (/^(请)?(退回(给小文|小文)?(更正|重算)?|更正重算)$/.test(text) && text !== "退回")
    return {reply:"您想更正哪一项？比如“把 A-002 的夜班改成 6 班”。更正后会交给小文复查。"};
  if (id && /怎么算|怎么计算|为什么|多少|明细|怎么来的|算的|依据|核对一下/.test(text) && /工资|应发|夜餐|夜班|补助|补贴|这笔/.test(text))
    return {query:id};
  return null;
}
