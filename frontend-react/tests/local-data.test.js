import test from "node:test";
import assert from "node:assert/strict";
import { dataset, loadDataset } from "../src/localData.js";
import { resetTestData, isBusinessKey, listenForReset, sharedStore } from "../src/dataStore.js";

test("the local async dataset supplies the full directory, rule books and both input paths", async () => {
  const data=await loadDataset();
  assert.equal(data.directory.length+data.clients.length,32);
  assert.deepEqual(data.clients.map(c=>c.count),[11,259,22]);
  assert.equal(data.rawA.proofs.length,6);
  assert.equal(data.records.A.salary.length,dataset.clients[0].count);
  assert.ok(data.rules.A.some(line=>line.includes("夜餐补助")));
});

function storage(values) {
  const entries=new Map(Object.entries(values));
  return {
    get length(){return entries.size}, key:i=>[...entries.keys()][i],
    getItem:key=>entries.get(key)??null, setItem:(key,value)=>entries.set(key,value),
    removeItem:key=>entries.delete(key)
  };
}
test("reset removes only demo business data and keeps account and other apps across tabs",async t=>{
  const keys=["nexus:rule-draft:v1:A","nexus:rules:v1:A","nexus:office:2026-08:dispatch-v2",
    "nexus:office:2026-09:dispatch-v2","nexus:notice-read:v1:manager","nexus:payroll:A:v1:2026-08",
    "nexus:first:v1:X1:2026-09","nexus:client-profiles:v1","nexus:client-sequence:v1","nexus:inactive:v1:X2",
    "nexus:report-templates:v1:A","nexus:delivery:v1:B:2026-08","nexus:setup:v1:X1"];
  const keep=["unrelated","nexus:preferences:v1:sales","nexus:demo-code:v1:manager","nexus:other"];
  const local=storage(Object.fromEntries([...keys,...keep].map(k=>[k,"data"])));
  const tab=storage({"nexus:account:v1":"manager","docs:positions:v3:A:meals":"1","nexus:conversation:v1:A":"1","nexus:board:month":"2026-09"});
  for (const [name,value] of Object.entries({window:new EventTarget(),localStorage:local,sessionStorage:tab})) {
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]});
  }
  let restarted=0;
  const off=listenForReset(()=>restarted++);
  await resetTestData();
  keys.forEach(k=>assert.equal(local.getItem(k),null,k));
  keep.forEach(k=>assert.equal(local.getItem(k),"data",k));
  assert.equal(tab.length,1);
  assert.equal(tab.getItem("nexus:account:v1"),"manager");
  sharedStore.setItem(keys[2],"stale");
  assert.equal(local.getItem(keys[2]),null);
  tab.setItem("nexus:setup:draft:X1","stale");
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(tab.length,1);
  assert.equal(restarted,1);
  assert.equal(isBusinessKey("nexus:account:v1"),false);
  off();
});
