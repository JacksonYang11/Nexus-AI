// Single persistence boundary for local records. Preserve existing key names
// so upgrading the demo never discards an in-flight submission.
const epochKey = "nexus:demo-reset:v1";
const sharedKeys = [
  "nexus:client-profiles:v1", "nexus:client-sequence:v1", "nexus:office:2026-08:dispatch-v2",
  "nexus:office:2026-09:dispatch-v2"
];
const sharedPrefixes = [
  "nexus:rules:v1:", "nexus:rule-draft:v1:", "nexus:setup:v1:", "nexus:inactive:v1:",
  "nexus:first:v1:", "nexus:delivery:v1:", "nexus:payroll:A:v1:", "nexus:report-templates:v1:",
  "nexus:notice-read:v1:"
];
const tabPrefixes = ["nexus:setup:draft:", "nexus:conversation:v1:", "docs:positions:v3:",
  "nexus:workroom:v2:", "nexus:workbench:view:"];
const belongs = (key, prefixes) => prefixes.some(prefix => key?.startsWith(prefix));
export const isBusinessKey = key => sharedKeys.includes(key) || belongs(key,sharedPrefixes);
const tabKey = key => ["nexus:board:month","nexus:workbench:view","nexus:cabinet:v1",
  "nexus:raw-a:202608:reviewed"].includes(key) || belongs(key,tabPrefixes);

function clearMatching(storage, matches) {
  for (let i=storage.length-1;i>=0;i--) {
    const key=storage.key(i);
    if (matches(key)) storage.removeItem(key);
  }
}

function generation() {
  try { return globalThis.localStorage?.getItem(epochKey) ?? null; }
  catch { return null; }
}
const initial = generation();
function access(name) {
  return {
    get length() { return globalThis[name]?.length || 0; },
    key(index) { return globalThis[name]?.key(index); },
    getItem(key) { return globalThis[name]?.getItem(key) ?? null; },
    setItem(key,value) {
      // A background tab may still have a scheduled payroll tick after reset.
      if (generation() !== initial && (isBusinessKey(key) || tabKey(key))) return;
      globalThis[name].setItem(key,value);
    },
    removeItem(key) { globalThis[name]?.removeItem(key); },
  };
}
export const sharedStore = access("localStorage");
export const tabStore = access("sessionStorage");

export async function resetTestData() {
  const store = globalThis.localStorage;
  const tab = globalThis.sessionStorage;
  clearMatching(store,isBusinessKey);
  clearMatching(tab,tabKey);
  store.setItem(epochKey,String(Date.now())+"-"+Math.random());
}

export function listenForReset(restart) {
  const reset = () => {
    if (generation() === initial) return;
    clearMatching(tabStore,tabKey);
    restart();
  };
  const onStorage = event => { if (event.key === epochKey) reset(); };
  window.addEventListener("storage",onStorage);
  window.addEventListener("pageshow",reset);
  return () => {
    window.removeEventListener("storage",onStorage);
    window.removeEventListener("pageshow",reset);
  };
}
