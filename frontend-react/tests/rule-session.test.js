import test from "node:test";
import assert from "node:assert/strict";
import {transferComposer,takeComposer} from "../src/pages/rule-session.js";

test("展开或收起规则对话只传递一次未发送的消息与附件",()=>{
  const row={code:"A",month:"2026-08",versions:[{},{}]};
  const message={text:"从 9 月起调整夜餐标准",file:new Blob(["夜餐标准"]),restoreVersion:1};
  transferComposer(row,8,message);
  assert.equal(takeComposer(row,9),message);
  assert.equal(takeComposer(row,9),undefined);
  for(const other of [{code:"B"},{month:"2026-09"},{versions:[{}]},{ruleDraft:{at:12}},{setup:{revision:7}}]){
    transferComposer(row,8,message);
    assert.equal(takeComposer({...row,...other},9),undefined);
  }
  transferComposer(row,8,message);
  assert.equal(takeComposer(row,10),undefined);
});
