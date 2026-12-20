import { RawAData } from "./raw-a-data.js";

/* Playback and reference browser for redacted source transcriptions. */
export const RawRecognition =  (() => {
  let current;
  const language = (zh,en) => document.documentElement.lang==="en" ? en : zh;
  const escape = (value) =>
    String(value ?? "").replace("仅为模拟补扣","为跨期补扣").replace("模拟补扣","跨期补扣").replace("模拟跨期补扣","跨期补扣").replace("跨期补扣模拟；","跨期补扣，").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const num = (n) => String(n).padStart(2, "0");
  const printed = (value) =>
    value == null || value === "" ? "—" : escape(value);
  const paths = {
    scan: "M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M2 12h20M7 8h10M7 16h5",
    close: "M6 6l12 12M6 18 18 6",
    pause: "M8 5v14M16 5v14",
    play: "M7 4l12 8-12 8Z",
    replay: "M3 10a9 9 0 1 1 2.4 8M3 4v6h6",
    next: "M4 12h16M14 6l6 6-6 6",
    back: "M20 12H4M10 6l-6 6 6 6",
    arrow: "M5 19 19 5M6 5h13v13",
    sheet: "M3 4h18v16H3ZM3 9h18M3 14h18M9 9v11",
    check: "m4 13 5 5L20 6",
    warning: "M12 7v6m0 3v.5M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
    image: "M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 8h.5",
  };
  const icon = (k) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
  const button = (action, label, glyph, wide = false) =>
    `<button type="button" data-rr="${action}" aria-label="${label}" title="${label}">${icon(glyph)}${wide ? "<span>" + label + "</span>" : ""}</button>`;
  const letter = (n) =>
    n < 26
      ? String.fromCharCode(65 + n)
      : letter(Math.floor(n / 26) - 1) + letter(n % 26);
  function open(options = {}) {
    const data = RawAData;
    if (!data?.proofs?.length) return false;
    current?.close();
    const { proofs, sheets, base = [], issues = [] } = data;
    const find = (key) =>
      [...sheets, ...base, ...proofs].find((source) => source.key === key);
    const tableFor = (key) => find(key)?.name || key;
    const assignments = proofs.flatMap((proof, index) =>
      (proof.comparisons || proof.fields).map((field, i) => {
        if (!proof.comparisons) return { proof, index, field, i };
        const example = proof.fields.find((f) => f.cell === field.cell);
        const item = example || {
          ...field,
          label:
            proof.rows[field.rowIndex][1] +
            " · " +
            proof.headers[field.columnIndex],
          note: "影像 " + field.position + " · 原表 " + field.cell,
        };
        return { proof, index, field: item, i: proof.fields.indexOf(example) };
      }),
    );
    const mapped = (key) =>
      assignments.filter((row) => row.proof.target === key);
    const amounts = (entry, c, value) =>
      entry.target === "meals" &&
      typeof value === "number" &&
      /餐费|缴纳/.test(entry.headers[c])
        ? value.toFixed(2)
        : printed(value);
    let scanFields, selectedExtra;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const dialog = document.createElement("dialog");
    dialog.id = "rawRecognition";
    dialog.setAttribute("aria-labelledby", "rrTitle");
    dialog.innerHTML = `<header>
      <span class="rr-brand">${icon("scan")}</span>
      <div><h2 id="rrTitle">${language("原始资料识别","Reading records")}</h2><small>${language("A 公司","A Company")} · ${escape(data.period)}　${language("影像转录 · 6 张凭证","6 transcribed records")}</small></div>
      <span class="rr-meta"></span>${button("close", language("关闭","Close"), "close")}
    </header>
    <section class="rr-stage">
      <section class="rr-source"></section>
      <aside class="rr-side"></aside>
      <svg class="rr-route" aria-hidden="true" hidden>
        <path class="rr-track"/><path class="rr-trace"/>
        <circle class="rr-dot" r="3.6"/>
      </svg><span class="rr-packet"></span>
    </section>
    <footer></footer>`;
    const $ = (s) => dialog.querySelector(s);
    const source = $(".rr-source"),
      side = $(".rr-side"),
      bar = $("footer"),
      meta = $(".rr-meta");
    const frame = $(".rr-stage"),
      route = $(".rr-route"),
      track = $(".rr-track"),
      trace = $(".rr-trace"),
      dot = $(".rr-dot"),
      packet = $(".rr-packet");
    let mode,
      page,
      fieldIndex,
      elapsed,
      playing,
      prevTime,
      raf,
      routeFrame,
      focused,
      closed = false,
      finished = false;
    let tab = "issues",
      inspecting = false,
      resultIndex = 0,
      onlyDiff = false;
    const sheetsByCategory = [...sheets, ...base];
    function close() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(routeFrame);
      observer.disconnect();
      dialog.close();
      dialog.remove();
      current = null;
      options.onClose?.();
    }
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener("close", close);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    });
    current = { close };
    document.body.append(dialog);
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    const observer = new ResizeObserver(() => align(true));
    observer.observe(frame);
    const fileLabel = (entry) => entry.source || entry.name;
    function documentView(entry, image = false) {
      focused = null;
      route.setAttribute("hidden", "");
      source.classList.toggle("rr-photo", image);
      const lines = entry.rows || [];
      const headers = entry.headers || [];
      const slip = image && lines.length === 1;
      const chat = image && entry.type === "聊天消息";
      const indexes = entry.lineNumbers || [];
      const proofAddress = new Map(
        (entry.comparisons || []).map((item) => [
          item.rowIndex + ":" + item.columnIndex,
          item.position,
        ]),
      );
      const sourceCol = (column) =>
        proofAddress.get("0:" + column)?.replace(/\d+$/, "") || letter(column);
      source.innerHTML = `<div class="rr-caption">
        ${icon(image ? "image" : "sheet")}<span title="${escape(fileLabel(entry))}">${escape(fileLabel(entry))}</span>
        <small>${image ? language("按脱敏资料还原","Redacted record") : language("脱敏转录表","Redacted worksheet")}</small>
      </div>
      <div class="rr-board" data-rows="${lines.length}">
        <div class="rr-paper${slip ? " rr-slip" : chat ? " rr-chat" : ""}">
          <div class="rr-paper-heading"><h3>${escape(entry.name)}</h3><span>${image ? num(page + 1) + " / " + num(proofs.length) : escape(data.period)}</span></div>
          <div class="rr-scroll" tabindex="0" aria-label="原始资料转录">
            <table><thead>
            ${image && !proofAddress.size ? "" : "<tr><th></th>" + headers.map((_, i) => "<th>" + sourceCol(i) + "</th>").join("") + "</tr>"}
            <tr><th>${image ? "序" : escape(entry.headerRow)}</th>${headers.map((header) => "<th>" + printed(header) + "</th>").join("")}</tr>
            </thead>
            <tbody>${lines.map((row, r) => `<tr><th>${printed(indexes[r] ?? r + 1)}</th>${row.map((value, c) => `<td data-name="${escape(headers[c])}" data-row="${r}" data-col="${c}" data-address="${sourceCol(c)}${indexes[r] ?? r + 1}" title="${escape(value)}">${amounts(entry, c, value)}</td>`).join("")}</tr>`).join("")}</tbody></table>
          </div>
          <div class="rr-scan" aria-hidden="true"></div>
        </div>
      </div>
      <div class="rr-location"></div>`;
      $(".rr-scroll").onscroll = () => align(false);
      side.onscroll = () => align(false);
    }
    function selectCell(cell, label, warning = false) {
      focused?.classList.remove("rr-mark", "rr-warning");
      focused = cell;
      $(".rr-location").innerHTML =
        icon("scan") + "<span>" + escape(label) + "</span>";
      source.classList.toggle("rr-alert", warning);
      frame.classList.toggle("rr-alert", warning);
      if (cell) cell.classList.add("rr-mark");
      align(true);
    }
    function center(box, item, top = 0) {
      if (!item) return;
      const bounds = box.getBoundingClientRect(),
        rect = item.getBoundingClientRect();
      if (rect.left < bounds.left + 33 || rect.right > bounds.right - 3)
        box.scrollLeft +=
          rect.left - bounds.left + (rect.width - box.clientWidth) / 2;
      if (rect.top < bounds.top + top || rect.bottom > bounds.bottom - 6)
        box.scrollTop +=
          rect.top - bounds.top + (rect.height - box.clientHeight - top) / 2;
    }
    function align(scroll) {
      if (!focused || closed) {
        route.setAttribute("hidden", "");
        return;
      }
      const box = $(".rr-scroll");
      const active = $(".rr-reading");
      if (scroll) {
        center(box, focused, $(".rr-scroll thead").offsetHeight + 3);
        if (active) center($(".rr-list"), active);
      }
      if (!active || mode !== "scan" || reduced.matches) {
        route.setAttribute("hidden", "");
        return;
      }
      cancelAnimationFrame(routeFrame);
      routeFrame = requestAnimationFrame(() => {
        if (closed || !active.isConnected || !focused) return;
        const viewport = box.getBoundingClientRect(),
          paper = $(".rr-paper").getBoundingClientRect();
        const a = focused.getBoundingClientRect(),
          b = active.getBoundingClientRect(),
          rect = frame.getBoundingClientRect(),
          list = $(".rr-list").getBoundingClientRect();
        const y = a.y + a.height / 2;
        const visible =
          y > viewport.top + $(".rr-scroll thead").offsetHeight &&
          y < viewport.bottom &&
          a.right <= viewport.right + 1 &&
          a.right > viewport.left &&
          b.bottom > list.top &&
          b.top < list.bottom;
        route.toggleAttribute("hidden", !visible);
        $(".rr-scan").style.setProperty("--rr-y", y - paper.y + "px");
        if (!visible) return;
        const vertical = b.top > viewport.bottom;
        const x1 = (vertical ? a.x + a.width / 2 : a.right) - rect.x,
          y1 = (vertical ? a.bottom : y) - rect.y;
        const x2 = (vertical ? b.x + b.width * 0.74 : b.x) - rect.x,
          y2 = (vertical ? b.top : b.y + b.height / 2) - rect.y;
        const mx = (x1 + x2) / 2,
          my = (y1 + y2) / 2;
        const d = vertical
          ? `M${x1} ${y1} C${x1} ${my} ${x2} ${my} ${x2} ${y2}`
          : `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
        track.setAttribute("d", d);
        trace.setAttribute("d", d);
        draw();
      });
    }

    const extracting = !!options.onScanned;
    const duration = extracting ? 640 : 3200;
    function completeScan() {
      close();
      options.onScanned?.();
    }
    const currentField = () => scanFields[fieldIndex];
    const labelStatus = (field) =>
      field.status === "match"
        ? language("一致","Match")
        : field.status === "diff"
          ? language("有差异","Mismatch")
          : language("待核","Check");
    const tag = (field) =>
      `<small class="rr-tag ${field.status === "match" ? "" : "rr-warn"}">${icon(field.status === "match" ? "check" : "warning")}${labelStatus(field)}</small>`;
    function sourceFields() {
      const proof = proofs[page];
      fieldIndex = Math.max(0, Math.min(fieldIndex, scanFields.length - 1));
      side.innerHTML = `<div class="rr-sidehead"><small>${icon("sheet")} ${extracting ? language("提取字段","Extracted fields") : language("对照原表","Worksheet")}</small><h3>${escape(tableFor(proof.target))}</h3></div>
      <div class="rr-list">${scanFields
        .map(
          (field, i) => `<button data-field="${i}" class="rr-field">
        <span class="rr-field-label">${escape(field.label)} <small>${escape(field.cell)}</small></span>
        <strong>${amounts(proof, field.columnIndex, field.value)}</strong>
        <span class="rr-match">${extracting ? escape(field.position) : tag(field)}<span>${extracting ? "" : field.expected !== "" && field.expected != null ? "原表 " + amounts(proof, field.columnIndex, field.expected) : escape(field.note || "")}</span></span>
      </button>`,
        )
        .join("")}</div>
      <div class="rr-summary"></div>`;
      $(".rr-list").onscroll = () => align(false);
    }
    function controls() {
      bar.innerHTML = `<div class="rr-navigation">${button("toggle", playing ? language("暂停","Pause") : language("继续","Resume"), playing ? "pause" : "play", true)}${button("replay", language("重新识别","Rescan"), "replay")}</div>
      <nav aria-label="切换原始资料">${proofs.map((proof, n) => `<button data-proof="${n}" title="${escape(proof.name)}" aria-label="${escape(proof.name)}" aria-pressed="${n === page}"><small>${num(n + 1)}</small><span>${escape(proof.type || proof.name)}</span><i></i></button>`).join("")}</nav>
      ${button("result", extracting ? language("核对差异","Check differences") : inspecting ? language("返回结果","Back to results") : language("查看结果","View results"), inspecting ? "back" : "next", true)}`;
      const active = $("nav [aria-pressed=true]");
      if (active) center($("nav"), active);
    }
    function scan(index, i = 0, run = true, review = false, extra = null) {
      cancelAnimationFrame(raf);
      mode = dialog.dataset.view = "scan";
      inspecting = review;
      page = index;
      scanFields = proofs[index].fields;
      if (extra) {
        scanFields = [...scanFields, extra];
        i = scanFields.length - 1;
      }
      fieldIndex = i;
      playing = run;
      $("#rrTitle").textContent = review ? language("核对凭证","Check source") : language("原始资料识别","Reading records");
      documentView(proofs[page], true);
      sourceFields();
      controls();
      advance(i, !run);
    }
    function advance(i, landed = false) {
      fieldIndex = i;
      elapsed = landed ? duration * 0.8 : 0;
      prevTime = 0;
      const field = currentField();
      packet.textContent =
        proofs[page].target === "meals" && typeof field.value === "number"
          ? field.value.toFixed(2)
          : (field.value ?? "");
      meta.innerHTML = `<span>${num(page + 1)} / ${num(proofs.length)}</span>　${escape(proofs[page].type || "原件")}`;
      dialog.dataset.playing = String(playing);
      side.querySelectorAll(".rr-field").forEach((el, n) => {
        el.classList.toggle("rr-reading", n === i);
        el.classList.toggle("rr-future", n > i && !inspecting);
        el.setAttribute("aria-pressed", String(n === i));
      });
      const cell = source.querySelector(
        `td[data-row="${field.rowIndex}"][data-col="${field.columnIndex}"]`,
      );
      selectCell(cell, field.position || field.label, !extracting && field.status !== "match");
      $(".rr-summary").innerHTML =
        `<span>${escape(extracting ? proofs[page].name : field.note || field.position)}</span>${extracting ? "" : button("table", language("查看原表","Open sheet"), "arrow", true)}`;
      draw();
      if (playing) raf = requestAnimationFrame(tick);
    }
    function draw() {
      if (mode !== "scan" || closed) return;
      const ratio = Math.min(1, elapsed / duration);
      const p = Math.min(1, Math.max(0, (ratio - 0.14) / 0.4));
      const stage = ratio < 0.14 ? "locate" : p < 1 ? "transfer" : "landed";
      if (dialog.dataset.phase !== stage) dialog.dataset.phase = stage;
      $("nav [aria-pressed=true]").style.setProperty(
        "--rr-progress",
        (fieldIndex + ratio) / scanFields.length,
      );
      $(".rr-scan").style.setProperty("--rr-sweep", Math.min(1, ratio / 0.19));
      if (route.hasAttribute("hidden")) return;
      if (!track.hasAttribute("d")) return;
      const distance = track.getTotalLength();
      const point = track.getPointAtLength(distance * p);
      packet.style.transform =
        "translate(" + point.x + "px," + point.y + "px) translate(-50%,-122%)";
      dot.setAttribute("cx", point.x);
      dot.setAttribute("cy", point.y);
      trace.style.strokeDasharray = distance * p + " " + (distance + 1);
    }
    function tick(time) {
      if (!playing || mode !== "scan" || closed) return;
      if (prevTime) elapsed += Math.max(0, time - prevTime);
      prevTime = time;
      if (elapsed < duration) {
        draw();
        raf = requestAnimationFrame(tick);
        return;
      }
      if (fieldIndex + 1 < scanFields.length) advance(fieldIndex + 1);
      else if (page + 1 < proofs.length) scan(page + 1);
      else if (extracting) completeScan();
      else result("issues");
    }
    function toggle() {
      playing = !playing;
      dialog.dataset.playing = String(playing);
      const control = $("[data-rr=toggle]");
      const label = playing ? language("暂停","Pause") : language("继续","Resume");
      control.title = label;
      control.setAttribute("aria-label", label);
      control.innerHTML =
        icon(playing ? "pause" : "play") + "<span>" + label + "</span>";
      cancelAnimationFrame(raf);
      if (playing) {
        prevTime = 0;
        raf = requestAnimationFrame(tick);
      }
    }
    function showTable(entry, cell, warn = false) {
      documentView(entry);
      const addresses =
        String(cell || "")
          .toUpperCase()
          .replaceAll("$", "")
          .match(/[A-Z]+\d+/g) || [];
      const target = addresses.length
        ? source.querySelector('[data-address="' + addresses[0] + '"]')
        : null;
      selectCell(
        target,
        target ? entry.name + " · " + cell : entry.summary || entry.name,
        warn,
      );
    }
    function result(category = "issues", idx = 0, filter = false) {
      cancelAnimationFrame(raf);
      playing = false;
      mode = dialog.dataset.view = "result";
      tab = category;
      resultIndex = idx;
      const checks = tab === "issues";
      onlyDiff = filter;
      const all = mapped(tab);
      const differences = all.filter((row) => row.field.status === "diff");
      const entries = checks ? issues : onlyDiff ? differences : all;
      const sheet = find(tab);
      $("#rrTitle").textContent = language("汇总核对","Review records");
      meta.innerHTML = `<span>${proofs.length} 份图像 · ${sheets.length} 张原表</span>　${base.length} 份基础资料`;
      bar.innerHTML = `${button("replay", language("重新识别","Rescan"), "replay", true)}
      <nav aria-label="核对分类">
      <button data-tab="issues" aria-pressed="${checks}">${language("待核","Pending")} ${issues.length}</button>
      ${sheets.map((entry) => `<button data-tab="${entry.key}" aria-pressed="${tab === entry.key}">${escape(entry.name)}</button>`).join("")}
      </nav>
      <select aria-label="查看原表或基础资料" class="rr-docs">
        <option value="">${language("全部资料","All records")}</option>
        ${[
          ["当期原表", sheets],
          ["基础资料", base],
          ["脱敏凭证", proofs],
        ]
          .map(
            ([group, items]) =>
              `<optgroup label="${group}">${items.map((entry) => `<option value="${entry.key}" ${entry.key === tab ? "selected" : ""}>${escape(entry.name)}</option>`).join("")}</optgroup>`,
          )
          .join("")}
      </select>`;
      const active = $("nav [aria-pressed=true]");
      if (active) center($("nav"), active);
      side.innerHTML = `<div class="rr-sidehead"><small>${icon(checks ? "warning" : "sheet")}${checks ? language("待核对","Review") : language("提取字段","Extracted fields")}</small>
        <h3>${checks ? issues.length + language(" 项需复核"," items to check") : escape(sheet?.name)}</h3>
      ${tab === "attendance" ? `<button data-rr="filter">${onlyDiff ? language("全部 "+all.length+" 格", "All "+all.length) : language("差异 "+differences.length+" 格",differences.length+" differences")}</button>` : ""}</div>
        <div class="rr-list">${
          entries
            .map((item, i) =>
              checks
                ? `<button class="rr-issue" data-check="${i}"><strong>${escape(item.title)}</strong><span>${escape(item.detail)}</span></button>`
                : `<button class="rr-issue" data-check="${i}"><strong>${escape(item.field.label)}　${amounts(item.proof, item.field.columnIndex, item.field.value)}</strong>
          <span>${tag(item.field)} ${escape(item.field.cell)} · 原表 ${amounts(item.proof, item.field.columnIndex, item.field.expected)}</span></button>`,
            )
            .join("") ||
          '<div class="rr-reference">' +
            escape(sheet?.summary || data.summary) +
            "</div>"
        }</div>
        <div class="rr-summary"></div>`;
      function point(i) {
        resultIndex = i;
        side
          .querySelectorAll("[data-check]")
          .forEach((el, n) => el.setAttribute("aria-pressed", String(n === i)));
        const item = entries[i];
        const target = checks ? find(item?.target) : sheet;
        const cell = checks ? item?.cell : item?.field.cell;
        const proof = checks ? find(item?.proof) : item?.proof;
        if (target || proof)
          showTable(
            target || proof,
            cell,
            checks || (!!item && item.field.status !== "match"),
          );
        else if (sheets[0]) showTable(sheets[0], "");
        const n = proofs.indexOf(proof);
        const field = proof?.fields?.findIndex((row) => row.cell === cell);
        const fieldNo = checks ? Math.max(field || 0, 0) : item?.i;
        selectedExtra = fieldNo === -1 ? item.field : null;
        $(".rr-summary").innerHTML =
          `<span>${checks && target?.key === "attendance" ? '<button data-rr="diff">'+language("逐格核对","Check cells")+'</button>' : escape((!checks && item?.field?.note) || proof?.name || target?.source || "")}</span>
           ${n < 0 ? "" : `<button data-origin="${n}" data-row="${fieldNo}">${language("查看凭证","Open record")} ${icon("arrow")}</button>`}`;
      }
      point(idx);
      side
        .querySelectorAll("[data-check]")
        .forEach((b, i) => (b.onclick = () => point(i)));
      center($(".rr-list"), $(".rr-issue[aria-pressed=true]"));
      if (checks && !finished) {
        finished = true;
        options.onComplete?.();
      }
    }
    dialog.onclick = (e) => {
      const control = e.target.closest("button");
      if (!control) return;
      const d = control.dataset;
      if (d.proof !== undefined) return scan(+d.proof, 0, playing, inspecting);
      if (d.field !== undefined) {
        if (playing) toggle();
        return advance(+d.field, true);
      }
      if (d.origin !== undefined)
        return scan(+d.origin, +d.row, false, true, selectedExtra);
      if (d.tab !== undefined) return result(d.tab);
      switch (d.rr) {
        case "close":
          return close();
        case "toggle":
          return toggle();
        case "replay":
          return scan(0);
        case "result":
          if (extracting) return completeScan();
          return inspecting ? result(tab, resultIndex, onlyDiff) : result();
        case "diff":
          return result("attendance", 0, true);
        case "filter":
          return result("attendance", 0, !onlyDiff);
        case "table": {
          const key = proofs[page].target;
          return result(
            key,
            Math.max(
              0,
              mapped(key).findIndex((row) => row.field === currentField()),
            ),
          );
        }
      }
    };
    dialog.onchange = (e) => {
      if (!e.target.matches(".rr-docs") || !e.target.value) return;
      const index = proofs.findIndex((item) => item.key === e.target.value);
      if (index >= 0) scan(index, 0, false, true);
      else result(e.target.value);
    };
    const chosen = proofs.findIndex((item) => item.key === options.key);
    if (options.tableCell) {
      const idx = mapped("attendance").findIndex(row=>row.field.cell === options.tableCell);
      result("attendance",Math.max(0,idx));
    }
    else if (options.issueCell)
      result(
        "issues",
        Math.max(
          0,
          issues.findIndex((issue) => issue.cell === options.issueCell),
        ),
      );
    else if (
      options.results ||
      (chosen < 0 && sheetsByCategory.some((item) => item.key === options.key))
    )
      result(
        options.key && chosen < 0 && find(options.key) ? options.key : "issues",
      );
    else if (options.focusCell) {
      const row = mapped("attendance").find(row => row.field.cell === options.focusCell);
      if (row) scan(row.index, Math.max(0,row.i), false, true, row.i < 0 ? row.field : null);
      else result("attendance");
    }
    else scan(Math.max(0, chosen));
    return true;
  }
  return { open, close: () => current?.close() };
})();
