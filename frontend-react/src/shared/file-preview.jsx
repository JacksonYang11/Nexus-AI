import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Icon from "../Icon.jsx";
import { IntakeData } from "./intake-data.js";
import "../styles/file-preview.css";

let closeActive;

// Own a separate top-layer dialog. The calling workflow owns the document,
// including its blob URL and the underlying worksheet / timer state.
export function openPreview(doc, sheetIndex = 0, onClose) {
  closeActive?.();
  const host = document.createElement("dialog");
  host.className = "file-preview";
  host.setAttribute("aria-labelledby", "fp-title");
  document.body.append(host);
  const root = createRoot(host);
  function close() {
    if (closeActive !== close) return;
    closeActive = null;
    window.removeEventListener("popstate", close, true);
    host.close();
    root.unmount();
    host.remove();
    onClose?.();
  }
  closeActive = close;
  window.addEventListener("popstate", close, true);
  host.oncancel = e => { e.preventDefault(); close(); };
  host.onclose = close;
  host.onclick = e => { if (e.target === host) close(); };
  host.onkeydown = e => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      close();
    }
  };
  host.showModal();
  root.render(<div className="fp-shell">
    <header>
      <span className="fp-logo"><Icon name={doc.kind === "text" ? <pre className="cf-text">{doc.text}</pre> : doc.kind === "sheet" ? "list" : "folder"}/></span>
      <div><h2 id="fp-title" title={doc.name}>{doc.name}</h2>
        <small>{doc.sample ? "已脱敏 · 只读" : "本地预览 · 只读"}</small>
      </div>
      <button type="button" autoFocus aria-label="关闭文件预览" title="关闭预览 (Esc)" onClick={close}><Icon name="close"/></button>
    </header>
    <PreviewBoundary>
      {doc.kind === "sheet" ? <Workbook doc={doc} start={sheetIndex}/> : <Viewer doc={doc}/>}
    </PreviewBoundary>
  </div>);
  return close;
}

function ErrorMessage({ children }) {
  return <div className="fp-message" role="alert">{children || "文件无法显示，请检查文件格式和内容。"}</div>;
}

class PreviewBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <ErrorMessage/> : this.props.children; }
}

function useSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function Workbook({ doc, start }) {
  const [index, select] = useState(doc.sheets[start] ? start : 0);
  const sheet = doc.sheets[index];
  if (!sheet) return <ErrorMessage>没有可以预览的工作表。</ErrorMessage>;
  return <div className="fp-book">
    <Sheet key={index} sheet={sheet}/>
    <footer>
      <select aria-label="切换工作表" value={index} onChange={e => select(Number(e.target.value))}>
        {doc.sheets.map((item, i) => <option key={i} value={i}>{item.name}</option>)}
      </select>
      <small>{Number(index) + 1} / {doc.sheets.length} 张表</small>
      <span title={sheet.source}>{sheet.source}</span>
    </footer>
  </div>;
}

function letters(index) {
  let result = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    result = String.fromCharCode(65 + (n - 1) % 26) + result;
  return result;
}

function worksheet(sheet) {
  const raw = IntakeData.previewRows?.(sheet);
  const rows = raw || [sheet.headers, ...sheet.rows];
  const header = raw ? sheet.headerRow - 1 : 0;
  const number = i => raw ? i + 1 : i === 0 ? sheet.headerRow : sheet.lineNumbers[i - 1];
  const value = (r, c) => String(rows[r]?.[c] ?? "");
  return { rows, header, number, value, cols: rows.reduce((n, r) => Math.max(n, r?.length || 0), 0) };
}

const ROW = 36, COL = 144, GUTTER = 66;
const range = (start, end) => Array.from({ length: end - start }, (_, i) => start + i);

function Sheet({ sheet }) {
  const grid = useRef(null);
  const { width, height } = useSize(grid);
  const { rows, cols, number, value, header } = useMemo(() => worksheet(sheet), [sheet]);
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const [cell, setCell] = useState([header, 0]);
  const [message, setMessage] = useState("");
  const lastSearch = useRef("");
  const [r, c] = cell;
  const position = (row, col) => letters(col) + number(row);
  const columns = range(Math.max(0, scroll.x - 2), Math.min(cols, scroll.x + Math.ceil(width / COL) + 2));
  const visible = range(Math.max(0, scroll.y - 4), Math.min(rows.length, scroll.y + Math.ceil(height / ROW) + 4));

  function locate(row, col) {
    row = Math.max(0, Math.min(rows.length - 1, row));
    col = Math.max(0, Math.min(cols - 1, col));
    setCell([row, col]);
    setMessage("");
    const el = grid.current;
    const x = col * COL, y = row * ROW;
    if (x < el.scrollLeft || x + COL + GUTTER > el.scrollLeft + width) el.scrollLeft = x;
    if (y < el.scrollTop + ROW || y + 2 * ROW > el.scrollTop + height) el.scrollTop = Math.max(0, y - 2 * ROW);
  }
  function search(e) {
    e.preventDefault();
    const q = e.currentTarget.elements.query.value.trim().toUpperCase();
    if (!q) return;
    const address = /^([A-Z]+)([1-9]\d*)$/.exec(q);
    if (address) {
      const col = [...address[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const row = rows.findIndex((_, i) => number(i) === Number(address[2]));
      if (row >= 0 && col < cols) return locate(row, col);
    }
    const total = rows.length * cols;
    const start = q === lastSearch.current ? r * cols + c + 1 : 0;
    lastSearch.current = q;
    for (let i = 0; i < total; i++) {
      const index = (start + i) % total;
      const row = Math.floor(index / cols), col = index % cols;
      if (value(row, col).toUpperCase().includes(q)) return locate(row, col);
    }
    setMessage("没有匹配的单元格");
  }
  function keys(e) {
    const moves = { ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1], ArrowUp: [r - 1, c],
      ArrowDown: [r + 1, c], Home: [e.ctrlKey ? 0 : r, 0], End: [e.ctrlKey ? rows.length - 1 : r, cols - 1] };
    if (!moves[e.key]) return;
    e.preventDefault();
    locate(...moves[e.key]);
  }

  // Virtualize both axes. Column letters, the detected header and the
  // original row numbers remain pinned while scrolling through large files.
  function drawRow(i) {
    const labels = i < 0;
    return <div key={i} role="row" className={labels ? "fp-letters" : i === header ? "fp-head" : "fp-row"}
      style={labels || i === header ? undefined : { top: (i + 1) * ROW }}>
      <span role="rowheader">{labels ? "" : number(i)}</span>
      {columns.map(j => <span key={j} role={labels || i === header ? "columnheader" : "gridcell"}
        style={{ left: GUTTER + j * COL }} aria-selected={!labels && r === i && c === j}
        title={labels ? letters(j) : value(i, j)} onClick={labels ? undefined : () => { setCell([i, j]); setMessage(""); }}>
        {labels ? letters(j) : value(i, j)}
      </span>)}
    </div>;
  }
  return <>
    <form className="fp-tools" onSubmit={search}>
      <span>{rows.length.toLocaleString()} 行 · {cols} 列</span>
      <label><input name="query" type="search" placeholder="搜索内容或定位 G13" aria-label="查找单元格"/>
        <button title="查找下一处" aria-label="查找下一处"><Icon name="search"/></button>
      </label>
    </form>
    <div className="fp-value"><b>{position(r, c)}</b><output aria-live="polite">{message || value(r, c)}</output></div>
    <div ref={grid} className="fp-scroll" role="grid" aria-label={sheet.name} tabIndex={0} onKeyDown={keys}
      aria-rowcount={rows.length + 1} aria-colcount={cols + 1}
      onScroll={e => setScroll({ x: Math.floor(e.currentTarget.scrollLeft / COL), y: Math.floor(e.currentTarget.scrollTop / ROW) })}>
      <div style={{ width: GUTTER + cols * COL, height: (rows.length + 1) * ROW, "--fp-row": ROW + "px", "--fp-col": COL + "px", "--fp-gutter": GUTTER + "px" }}>
        {drawRow(-1)}
        <div style={{ height: header * ROW }}/>
        {drawRow(header)}
        {visible.map(i => i !== header && drawRow(i))}
      </div>
    </div>
  </>;
}

class LocalAssets {
  async fetch({ kind, filename }) {
    const { pdfAssets } = await import("./pdf-assets.js");
    const folder = { cMapUrl: "cmaps", standardFontDataUrl: "standard_fonts", wasmUrl: "wasm" }[kind];
    const url = pdfAssets["../../node_modules/pdfjs-dist/" + folder + "/" + filename];
    if (!url) throw new Error("缺少 PDF 字体或解码资源");
    const response = await fetch(url);
    if (!response.ok) throw new Error("无法读取 PDF 资源");
    return new Uint8Array(await response.arrayBuffer());
  }
}

function Viewer({ doc }) {
  const file = new URL(doc.url);
  if (file.protocol !== "blob:" || file.origin !== location.origin) return <ErrorMessage>请重新选择本地文件。</ErrorMessage>;
  return <Media url={doc.url} isPDF={doc.kind === "pdf"}/>;
}

function Media({ url, isPDF }) {
  const area = useRef(null);
  const { width, height } = useSize(area);
  const [pdf, setPdf] = useState(null);
  const [index, goTo] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [error, fail] = useState("");
  const [image, setImage] = useState(null);
  const [loading, setLoading] = useState(true);
  const turn = n => goTo(page => Math.max(1, Math.min(pdf?.numPages || 1, page + n)));
  const change = amount => setZoom(percent => Math.max(50, Math.min(400, percent + amount)));
  const available = Math.max(1, width - 36);
  const imageWidth = image && Math.min(available, Math.max(1, height - 36) * image.ratio) * zoom / 100;

  useEffect(() => {
    if (!isPDF) return;
    const controller = new AbortController();
    let task;
    async function load() {
      const [lib, worker, data] = await Promise.all([
        import("pdfjs-dist/build/pdf.mjs"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
        fetch(url, { signal: controller.signal }).then(response => response.arrayBuffer()),
      ]);
      if (controller.signal.aborted) return;
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      task = lib.getDocument({ data, useWorkerFetch: false, BinaryDataFactory: LocalAssets });
      const document = await task.promise;
      if (!controller.signal.aborted) setPdf(document);
    }
    load().catch(err => {
      if (!controller.signal.aborted) fail(err.name === "PasswordException"
        ? "无法预览加密 PDF，请选择未加密的文件。" : "PDF 读取失败，请检查文件是否完整。");
    });
    return () => { controller.abort(); task?.destroy().catch(() => {}); };
  }, [isPDF, url]);

  useEffect(() => {
    const dialog = area.current.closest("dialog");
    function keydown(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (["+", "="].includes(e.key)) change(25);
      else if (e.key === "-") change(-25);
      else if (e.key === "0") setZoom(100);
      else if (pdf && ["ArrowRight", "PageDown"].includes(e.key)) turn(1);
      else if (pdf && ["ArrowLeft", "PageUp"].includes(e.key)) turn(-1);
      else return;
      e.preventDefault();
    }
    dialog.addEventListener("keydown", keydown);
    return () => dialog.removeEventListener("keydown", keydown);
  }, [pdf]);

  useLayoutEffect(() => {
    area.current.scrollTo(0, 0);
  }, [index]);

  return <div className="fp-media">
    <div className="fp-tools">
      {isPDF ? <div>
        <button aria-label="上一页" disabled={!pdf || index === 1} onClick={() => turn(-1)}><Icon name="back"/></button>
        <span aria-live="polite">{index} / {pdf?.numPages || "—"}</span>
        <button aria-label="下一页" disabled={!pdf || index === pdf.numPages} onClick={() => turn(1)}><Icon name="back" style={{ transform:"rotate(180deg)" }}/></button>
      </div> : <span>{image && image.label}</span>}
      <div>
        <button aria-label="缩小" disabled={zoom <= 50 || !!error} onClick={() => change(-25)}>−</button>
        <button aria-label="恢复适应窗口" title="适应窗口" onClick={() => setZoom(100)}>{zoom}%</button>
        <button aria-label="放大" disabled={zoom >= 400 || !!error} onClick={() => change(25)}>＋</button>
      </div>
    </div>
    <div ref={area} className="fp-scroll" tabIndex={0}>
      {error ? <ErrorMessage>{error}</ErrorMessage> : <>
        {loading && <div className="fp-loading" role="status">正在加载…</div>}
        {isPDF ? pdf && width > 0 &&
          <PDFPage key={index} {...{pdf, index, available, height, zoom, setLoading, fail}}/> :
          <img alt="本地图片预览" src={url} style={{ width:imageWidth || 1 }}
            onLoad={e => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              setImage({ ratio: w / h, label: w + " × " + h });
              setLoading(false);
            }} onError={() => fail("无法显示图片，请重新选择文件。")}/>}
      </>}
    </div>
  </div>;
}

function PDFPage({ pdf, index, available, height, zoom, setLoading, fail }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    let cancelled = false, task;
    setLoading(true);
    async function paint() {
      const page = await pdf.getPage(index);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const fit = Math.min(available / base.width, Math.max(1, height - 36) / base.height);
      const view = page.getViewport({ scale: fit * zoom / 100 });
      const output = canvas.current;
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(16000000 / (view.width * view.height)));
      output.width = Math.ceil(view.width * ratio);
      output.height = Math.ceil(view.height * ratio);
      output.style.width = view.width + "px";
      output.style.height = view.height + "px";
      task = page.render({ canvas: output, viewport: view, transform: [ratio, 0, 0, ratio, 0, 0] });
      await task.promise;
      if (!cancelled) setLoading(false);
    }
    paint().catch(() => { if (!cancelled) fail("本页渲染失败，请检查 PDF 文件。"); });
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, index, available, height, zoom, setLoading, fail]);
  return <canvas ref={canvas} aria-label={"第 " + index + " 页"}/>;
}
