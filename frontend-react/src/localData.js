// The browser and the node tests consume the same masked dataset. A remote
// bootstrap endpoint can provide the same JSON without changing any screens.
export async function loadDataset() {
  let data;
  if (import.meta.url.startsWith("file:")) {
    const path = "../public/payroll-data.json";
    data = (await import(/* @vite-ignore */ path, {with:{type:"json"}})).default;
  } else {
    const url = new URL("payroll-data.json", document.baseURI);
    const response = await fetch(url, {cache:"no-cache"});
    if (!response.ok) throw new Error("无法加载薪资资料 " + response.status);
    data = await response.json();
  }
  if (data.schema !== 1 || !data.accounts?.length || !data.clients?.length ||
      !data.clients.every(c=>data.records?.[c.code] && data.rules?.[c.code]?.length)) {
    throw new Error("薪资资料格式不正确");
  }
  return data;
}

export const dataset = await loadDataset();
