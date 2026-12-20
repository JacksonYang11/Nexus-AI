import { tabStore } from "../dataStore.js";
import { activeA, requestCorrection } from "../aPayroll.js";
import { getAccount } from "../accounts.js";
import { byId, safe } from "./ui.js";
import { Office } from "./office.js";
import { IntakeData, attendanceCorrections } from "./intake-data.js";
import { RawRecognition } from "./raw-recognition.js";
import { ProjectFlow } from "./flow.js";
import { Docs } from "./documents.js";
import { openPreview } from "./file-preview.jsx";

// Files remain in the current tab, separate from the payroll simulation and
// from the persisted project. A desk and its flow share the same selection.
export const Intake =  (() => {
  const rooms = new Map();
  // Reading is not an approval. Hold the active step until its top-layer
  // preview is closed, without moving the original worksheet or dialog.
  function viewSource(code, doc, index, onClose) {
    const release = ProjectFlow.holdPreview(code);
    function restore() {
      release();
      onClose?.();
    }
    try { openPreview(doc, index, restore); }
    catch (error) { restore(); throw error; }
  }
  Docs.setPreview(viewSource);
  const pageSize = 40;
  const stages = ["读取原表", "匹配字段", "清理行列", "核对编号", "整理结果"];
  const letter = (n) =>
    n < 26
      ? String.fromCharCode(65 + n)
      : letter(Math.floor(n / 26) - 1) + letter(n % 26);
  const filled = (v) => v != null && String(v).trim() !== "";
  const text = (v) => safe(v == null ? "" : String(v));
  const preview = (v) => String(v ?? "").slice(0, 50);

  const glyph = (path, css = "") =>
    `<svg class="intake-glyph ${css}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const folderGlyph = glyph(
    "M3 8V6a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8ZM12 17v-7m-3 3 3-3 3 3",
  );
  const stackGlyph = glyph(
    "M8 3h8l4 4v11H8zM16 3v5h4M4 7v14h12M11 11h6m-6 3h4",
  );
  const branchGlyph = glyph("M6 18 18 6M6 6h12v12");
  const scanGlyph = glyph("M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M2 12h20M7 8h10M7 16h5");
  // The original documents are a read-only reference. Only remember that the
  // review was opened, never the copied files or any changes to the payroll.
  const reviewedKey = "nexus:raw-a:202608:reviewed";
  let reviewed = false;
  try { reviewed = tabStore.getItem(reviewedKey) === "1"; } catch {}
  function labelOriginal(button) {
    const action = reviewed ? "回看" : "识别";
    button.querySelector("em").textContent = action;
    button.setAttribute("aria-label", action + " A 公司原始资料");
    button.title = action + " A 公司原始资料 · 仅供查看，不影响算薪";
  }
  function originalEntry(place, onOpen) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.rawA = place;
    button.setAttribute("aria-haspopup", "dialog");
    button.innerHTML = scanGlyph + '<span>A 公司原始资料' +
      (place === "picker" ? '<small>6 张影像 · 4 张月度表 · 只读</small>' : "") +
      '</span><em></em>' + branchGlyph;
    labelOriginal(button);
    button.onclick = () => {
      const release = ProjectFlow.holdPreview("A");
      const restore = onOpen?.();
      let closed = false;
      function onClose() {
        if (closed) return;
        closed = true;
        release();
        restore?.();
      }
      try {
        if (!RawRecognition?.open({
          results: reviewed,
          onClose,
          onComplete() {
            reviewed = true;
            try { tabStore.setItem(reviewedKey, "1"); } catch {}
            document.querySelectorAll("[data-raw-a]").forEach(labelOriginal);
          },
        })) onClose();
      } catch (error) {
        onClose();
        throw error;
      }
    };
    return button;
  }
  function folderArtwork() {
    // Three cropped form layouts under a translucent sleeve. All paths are
    // decorative, and contain neither user data nor imported source imagery.
    const grid = (variant) => {
      const stripes = Array.from({ length: 6 }, (_, r) => {
        const len = 6 + ((r * 9 + variant * 5) % 11),
          y = 35 + r * 8;
        return `<path d="M10 ${y}h${len}m${27 - len} 0h8m8 0h${6 + (r % 3) * 2}m9 0h6"/>`;
      }).join("");
      return `<svg viewBox="0 0 84 106" class="intake-form form-${variant}">
        <path d="M4 1H68L83 16V102Q83 105 79 105H5Q1 105 1 101V5Q1 1 4 1" fill="var(--sheet-ink)" stroke="#ffffff61" stroke-width=".7"/>
        <path d="M68 1v11q0 4 4 4h11" fill="#d3d6d766" stroke="#ffffff91" stroke-width=".65"/>
        <path d="M8 10h13m2 0h${10 + variant * 4}" fill="none" stroke="var(--iw-text)" stroke-width="2.3"/>
        <path d="M8 15h22m3 0h12M8 20h7m3 0h13" stroke="var(--iw-text)" opacity=".6" stroke-width="1.2"/>
        <rect x="7" y="24" width="70" height="7" fill="var(--iw-accent)" fill-opacity=".28"/>
        <g fill="none" stroke="var(--iw-text)" stroke-width=".6" opacity=".58">
          <path d="M7 24h70v55H7zM32 24v55m17-55v55m16-55v55M7 31h70m-70 8h70m-70 8h70m-70 8h70m-70 8h70m-70 8h70"/>
          <path d="M8 86h27m3 0h9M8 91h16m4 0h7"/>
        </g>
        <g stroke="var(--iw-text)" stroke-width="1.4" opacity=".75">${stripes}</g>
        ${variant === 2 ? '<path d="M57 17v-5m3 5V8m3 9V6" stroke="var(--iw-accent)" stroke-width="1.6"/>' : '<circle cx="59" cy="13" r="4" fill="none" stroke="var(--iw-alt)" stroke-opacity=".7" stroke-width="1.4"/>'}
      </svg>`;
    };
    return `<span class="intake-folder" aria-hidden="true">
      <span class="folder-rear"></span>${grid(1)}${grid(3)}${grid(2)}
      <span class="folder-glass"><span></span></span>
      ${glyph("M12 20V4M5 11l7-7 7 7", "folder-arrow")}
    </span>`;
  }

  function roomFor(code) {
    const slot = code === "A" ? activeA().period : code;
    if (!rooms.has(slot)) {
      const sample = IntakeData.sample(code);
      rooms.set(slot, {
        files: [sample],
        file: 0,
        sheet: 0,
        page: 0,
        issue: 0,
        selected: null,
        plays: new WeakMap(),
      });
    }
    return rooms.get(slot);
  }
  function files(code) {
    return Object.hasOwn(Office.projects,code) ? [...roomFor(code).files] : [];
  }
  // Entering from the file list explicitly selects a source, or the working
  // document (no doc). An ordinary desk visit keeps the previous selection.
  function openAtDesk(code, key, doc, sheet = 0) {
    const room = roomFor(code);
    const file = doc ? room.files.indexOf(doc) : -1;
    if (doc && file < 0) throw new Error("当前文件已移除");
    room.requested = {file, sheet};
    Office.desk(code, 0, key);
  }
  function changed(code) {
    window.dispatchEvent(new CustomEvent("intake:files", { detail:{code} }));
  }
  function mount(code, { flow, pane, manual, current, open }) {
    const room = roomFor(code);
    const project = ProjectFlow.project(code);
    const live = () =>
      ProjectFlow.intake?.(code) || { active: false, paused: false, step: 0 };
    const file = () => room.files[room.file];
    const sheet = () => file()?.sheets?.[room.sheet];
    const sampleKey = "attendance";
    const toolbar = pane.querySelector(".evidence-tools");
    const root = document.createElement("section");
    root.className = "intake";
    root.setAttribute("aria-label", "小文整理资料");
    root.hidden = true;
    pane.append(root);
    const toggle = document.createElement("button");
    toggle.id = "toggleIntake";
    toggle.textContent = "整理资料";
    const upload = document.createElement("button");
    upload.id = "uploadIntake";
    upload.innerHTML = folderGlyph + "上传资料";
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = IntakeData.accept;
    input.hidden = true;
    input.id = "intakeFiles";
    input.setAttribute("aria-label", "选择上传资料");
    const first = toolbar.querySelector("#resumeFollow");
    if (!flow) first.before(upload, input);
    first.before(toggle);
    let previousActive = false,
      previousWaiting = false,
      pinned = false,
      closed = false;
    let clock, previewing = false;
    const activeSample = () => live().active && file()?.sample;
    let entry;
    if (code === "A") {
      entry = originalEntry(flow ? "flow" : "desk", () => {
        clearTimeout(clock);
        return () => {
          if (!closed && !root.hidden && sheet()) schedule(playback());
        };
      });
      toggle.before(entry);
    }

    const templateKeys = [
      "attendance",
      "meals",
      "deductions",
      "attendance",
      "rooms",
    ];
    function sheetType(s) {
      if (s.template) return s.template;
      if (templateKeys.includes(s.key)) return s.key;
      if (s.headers.includes("1日") && s.headers.includes("31日"))
        return "attendance";
      if (s.headers.some((h) => h.includes("个人餐费"))) return "meals";
      if (s.headers.includes("扣款金额")) return "deductions";
      if (s.headers.includes("字段") && s.headers.includes("数值"))
        return "rooms";
      return "";
    }
    function startGroup(docs, step, paused) {
      const state = { docs, step, paused, showClean: step === 4 };
      docs.forEach((doc) =>
        doc.sheets.forEach((s) => room.plays.set(s, state)),
      );
      return state;
    }
    function groupSheets(state) {
      return state.docs.flatMap((doc) =>
        doc.sheets.map((item) => ({ doc, item })),
      );
    }
    function pickStep(state, step) {
      if (step < 0) return;
      const all = groupSheets(state);
      const sequence = {
        A: templateKeys,
        B: ["attendance", "onsite", "review", "review", "attendance"],
        C: ["attendance", "salary", "missing", "attendance", "attendance"],
      };
      // Linked playback follows the document referenced in the project log.
      // Standalone uploads can bring a sheet with actual blanks or errors forward.
      const key = file().sample ? sequence[code][step] : templateKeys[step];
      const example = !file().sample && all.find(({item}) =>
        (step === 2 && item.rows.length > item.cleanRows.length) ||
        (step === 3 && item.issues.length),
      );
      const dest = example ||
        all.find(({item}) => (file().sample ? item.key : sheetType(item)) === key) ||
        all[step % all.length];
      room.file = room.files.indexOf(dest.doc);
      room.sheet = dest.doc.sheets.indexOf(dest.item);
    }
    function stats(s) {
      const rows = s.cleanRows;
      switch (sheetType(s)) {
        case "attendance": {
          const ids = new Set(rows.map((r) => r[s.idIndex]).filter(filled));
          const nights = rows.reduce(
            (n, r) =>
              n +
              r.filter((v, j) => /^\d+日$/.test(s.headers[j]) && v === "夜")
                .length,
            0,
          );
          return (
            (ids.size ? ids.size + " 人" : rows.length + " 行") +
            (nights ? " · " + nights + " 夜班" : "")
          );
        }
        case "rooms": {
          const line = rows.find((r) => r.includes("散客房间数"));
          if (line) return preview(line[s.headers.indexOf("数值")]) + " 间";
          break;
        }
        case "meals":
        case "deductions":
          return rows.length + " 笔";
      }
      return rows.length + " 行";
    }

    // Only A's verified fixture aliases are shared between source sheets.
    // Per-sheet aliases generated for other uploads are never used as joins.
    function combined(state) {
      const run = code === "A" && file().sample ? activeA() : null;
      const tabs = groupSheets(state);
      const records = {};
      for (const [index, { item }] of tabs.entries()) {
        if (!item.template || records[item.template]) return "";
        records[item.template] = { sheet: item, index };
      }
      const { attendance, meals, deductions, rooms } = records;
      if (!(attendance && meals && deductions && rooms)) return "";
      const people = new Map();
      const aliases = (id) => /^A-0(?:0[1-9]|1[01])$/.test(id);
      const rawRows = (record, visit) =>
        record.sheet.cleanRows.forEach((row, i) =>
          visit(row, record.sheet.cleanLineNumbers[i]),
        );
      const duplicates = new Set();
      let unresolved = 0;
      rawRows(attendance, (row, n) => {
        const id = row[0];
        if (!aliases(id)) {
          unresolved++;
          return;
        }
        if (people.has(id)) {
          duplicates.add(id);
          unresolved++;
          return;
        }
        const nights = row.filter(
          (v, j) => /^\d+日$/.test(attendance.sheet.headers[j]) && v === "夜",
        ).length;
        people.set(id, {
          id,
          n,
          nights: run?.employees.find(e=>e.id===id)?.nights ?? nights,
          shift: row[3],
          meals: [],
          deductions: [],
          month: row[2],
        });
      });
      for (const id of duplicates) {
        people.delete(id);
        unresolved++;
      }
      for (const record of [meals, deductions])
        rawRows(record, (row, n) => {
          const who = people.get(row[0]);
          if (!who || !filled(who.month) || who.month !== row[2]) {
            unresolved++;
            return;
          }
          who[record.sheet.template].push({
            amount: run && record === meals && n === 13 ? run.meal : row[record === meals ? 6 : 3],
            n,
          });
        });
      if (!people.size)
        return '<div class="intake-note">员工编号未能匹配。已分别保留 4 张原表，请核对编号。</div>';
      const target = (record, line, column, label) =>
        `<button data-sheet-index="${record.index}" data-origin="${line}" data-col="${column}" title="查看${text(record.sheet.name)}第 ${line} 行">${text(label)}</button>`;
      const parts = (refs, record, column) =>
        refs
          .map(({ n, amount }) =>
            target(record, n, column, filled(amount) ? amount : "空白"),
          )
          .join(" ＋ ") || "—";
      const lines = [...people.values()];
      const nights = lines.reduce((sum, person) => sum + person.nights, 0);
      const roomValue = rooms.sheet.cleanRows.find(
        (r) => r[0] === "散客房间数",
      );
      const summary =
        lines.length +
        " 人 · " +
        nights +
        " 个夜班" +
        (roomValue ? " · " + roomValue[1] + " 间散客房" : "");
      const caption =
        meals.sheet.cleanRows.length +
        " 笔用餐 · " +
        deductions.sheet.cleanRows.length +
        " 笔扣款" +
        (run ? ` · ${run.period} 第 ${run.batch} 批 · 源自 8 月资料` : " · 仅供本页核对") +
        (unresolved ? " · " + unresolved + " 行未匹配员工，已保留原表" : "");
      const rows = lines
        .map(
          (person) => `<tr>
        <th>${text(person.id)}</th><td>${text(person.shift)}</td><td>${person.nights}</td>
        <td>${person.meals.length}</td>
        <td>${parts(person.meals, meals, 6)}</td>
        <td>${parts(person.deductions, deductions, 3)}</td>
        <td>${target(attendance, person.n, 0, "A" + person.n)}</td>
        <td>${person.meals.map((r) => target(meals, r.n, 6, "G" + r.n)).join(" · ") || "—"}</td>
        <td>${person.deductions.map((r) => target(deductions, r.n, 3, "D" + r.n)).join(" · ") || "—"}</td>
      </tr>`,
        )
        .join("");
      return `<div class="intake-cue" role="status"><div><b>4 份资料 → ${text(summary)}</b><span>${text(caption)}</span></div></div>
        <div class="intake-scroll intake-joined" tabindex="0"><table><thead><tr>
        <th>编号</th><th>班制</th><th>夜班</th><th>用餐笔数</th><th>个人餐费</th><th>质量扣款</th><th>考勤行</th><th>用餐行</th><th>扣款行</th>
        </tr></thead><tbody>${rows}</tbody></table></div>
        <div class="intake-foot"><button data-intake="raw">原始资料</button><button data-intake="clean" aria-pressed="true">整理结果</button><span>点击金额查看原表</span></div>`;
    }

    function batchHTML(state, step, grouped) {
      const all = groupSheets(state);
      if (all.length < 2) return "";
      return (
        '<div class="intake-tabs">' +
        all
          .map(
            ({ item, doc }, i) =>
              `<button data-sheet-index="${i}" title="${text(item.source || doc.name)}" aria-pressed="${!grouped && item === sheet()}"><span>${text(item.name === "CSV" || item.name === "TSV" ? doc.name : item.name)}</span><small>${text(step === 4 ? stats(item) : item.rows.length + " 行")}</small></button>`,
          )
          .join("") +
        "</div>"
      );
    }

    const playback = () => {
      const item = sheet();
      if (!room.plays.has(item)) {
        const finished =
          file().sample &&
          project.started &&
          !project.dispatching &&
          !live().active &&
          (project.waiting ||
            project.done ||
            project.phase >= 0 ||
            project.role > 0);
        startGroup([file()], finished ? 4 : -1, true);
      }
      return room.plays.get(item);
    };
    function resetPosition() {
      resetFocus();
      room.selected = null;
      room.origin = null;
    }
    function signalLocal(detail = null) {
      if (!flow)
        pane.dispatchEvent(new CustomEvent("intake:local", { detail }));
    }
    function leave() {
      signalLocal();
      if (wizard.open) dismiss();
      if (flow) manual();
      pinned = true;
      root.hidden = true;
      delete pane.dataset.intake;
      toggle.textContent = "整理资料";
      clearTimeout(clock);
      if (flow) toggle.hidden = !live().active;
    }
    function show() {
      root.hidden = false;
      pane.dataset.intake = "open";
      toggle.hidden = false;
      toggle.textContent = "核对表格";
      byId("evidenceDetail").hidden = true;
      render();
    }
    function selectSample(key) {
      room.file = 0;
      room.sheet = Math.max(
        0,
        file().sheets.findIndex((s) => s.key === key),
      );
      resetPosition();
    }
    function sync(allow, force = false) {
      const state = live();
      if (force) pinned = false;
      if (!state.active && previousActive) {
        const sample = room.files[0];
        startGroup([sample], 4, true);
      }
      const answering = project.waiting && !previousWaiting;
      if (allow && room.requested && !flow && Office.page === "desk") {
        const target = room.requested;
        delete room.requested;
        if (target.file < 0) leave();
        else {
          room.file = target.file;
          room.sheet = target.sheet;
          resetPosition();
          room.manualSheet = true;
          show();
        }
      } else if (allow && answering) {
        if (wizard.open) dismiss();
        if (flow) {
          root.hidden = true;
          delete pane.dataset.intake;
        } else {
          const target = ProjectFlow.evidence(code);
          if (previousActive && target.focus)
            open(target.key, target.focus, true);
          leave();
        }
      } else if (allow && state.active && (!previousActive || force)) {
        if (force || !state.paused) {
          if (!previousActive && !state.paused) room.manualSheet = false;
          selectSample(project.stageDoc || sampleKey);
        } else if (!room.file && !room.selected && !room.manualSheet)
          selectSample(project.stageDoc || sampleKey);
        pinned = false;
        show();
      } else if (flow && allow && !state.active) {
        root.hidden = true;
        delete pane.dataset.intake;
      } else if (
        !flow &&
        !state.active &&
        (!project.started || room.returned) &&
        !pinned &&
        root.hidden
      ) {
        if (!room.file && !room.manualSheet) selectSample(current());
        show();
      } else if (!root.hidden) render();
      previousActive = state.active;
      previousWaiting = project.waiting;
      toggle.hidden = flow && root.hidden && !state.active;
    }
    toggle.onclick = () => {
      if (root.hidden) {
        if (flow) manual();
        if (!room.file) selectSample(activeSample() ? sampleKey : current());
        show();
      } else {
        const key = sheet()?.key;
        leave();
        if (key) open(key);
      }
    };
    function selectFile(index) {
      room.file = index;
      room.sheet = 0;
      resetPosition();
      const s = sheet();
      if (s && !file().sample && !room.plays.has(s)) {
        startGroup([file()], 0, false);
      }
      show();
    }

    // The same source view moves between the compact desk and the current
    // dialog step. A file is parsed once and no employee data is persisted.
    const wizard = document.createElement("dialog");
    wizard.id = "intakeDialog";
    wizard.setAttribute("aria-labelledby", "intakeTitle");
    wizard.innerHTML = `<header>
      <div><h2 id="intakeTitle">上传资料</h2><small>${text(code)} 公司　/　小文</small></div>
      <ol><li>选文件</li><li>识别</li><li>结果</li></ol>
      <button aria-label="关闭上传资料" data-wizard="close">${glyph("M6 6l12 12M6 18 18 6")}</button>
    </header>
    <div id="intakePick">
      <button id="fileDrop" data-wizard="select" aria-label="拖入文件或点击选择">
        ${folderArtwork()}
        <b class="drop-idle">将文件拖到这里，或<span>选择文件</span></b>
        <b class="drop-active">松开即可添加</b>
        <span class="drop-accept"><span>XLSX、XLS、CSV、TSV 可多选</span> <span>图片和 PDF 仅预览</span></span>
      </button>
      <div class="pick-example">${stackGlyph}<div><b>${code === "A" ? "A 公司 · 8 月算薪资料" : text(room.files[0].name)}</b><span>${room.files[0].sheets.map((s) => text(s.name)).join(" · ")}</span></div>
        <button data-wizard="example">整理 ${room.files[0].sheets.length} 份资料 ${branchGlyph}</button>
      </div>
      <p>${glyph("M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v2")}${code==="A" ? `按「员工编号、工资所属期、夜班次数」导入 ${activeA().period} 考勤，确认后仅保存更正。` : "文件仅供本页核对，刷新后清除，不计入本次算薪。"}</p>
    </div>
    <div id="intakeReading" hidden role="status"></div>
    <footer hidden><button data-wizard="restart">${glyph("M9 7H3V1M3 7a10 10 0 1 1 0 10")}重新选择</button><button data-wizard="replay">回看过程</button><button data-wizard="done">返回工位</button></footer>`;
    if (!flow) pane.append(wizard);
    const picker = wizard.querySelector("#intakePick"),
      loading = wizard.querySelector("#intakeReading"),
      actions = wizard.querySelector("footer");
    if (!flow && code === "A")
      picker.querySelector(".pick-example").after(originalEntry("picker"));
    let requestId = 0, releasePicker;
    function restorePickerPause() {
      releasePicker?.();
      releasePicker = null;
    }
    const action = (name) =>
      wizard.querySelector('[data-wizard="' + name + '"]');
    let recoverTable = false;
    function page(next) {
      wizard.dataset.step = next;
      const select = next === "pick",
        wait = next === "load",
        process = next === "read";
      picker.hidden = !select;
      loading.hidden = !wait;
      actions.hidden = select || wait;
      const i = select ? 0 : process || wait ? 1 : 2;
      wizard
        .querySelectorAll("li")
        .forEach((el, n) =>
          el.setAttribute("aria-current", n === i ? "step" : "false"),
        );
      wizard.querySelector("h2").textContent = {
        pick: "上传资料",
        load: "读取文件",
        read: "识别整理",
        result: "整理结果",
        view: "文件预览",
        error: "读取失败",
      }[next];
      action("replay").hidden = next !== "result";
      action("done").textContent =
        next === "result" ? "带回工位" : process ? "在工位继续" : "返回工位";
      if (!select && !wait && !wizard.contains(root)) actions.before(root);
    }
    function launch() {
      if (!wizard.open) {
        recoverTable = root.hidden;
        wizard.showModal();
      }
      if (wizard.contains(root)) pane.append(root);
      clearTimeout(clock);
      page("pick");
      if (live().active && !live().paused)
        releasePicker ??= ProjectFlow.holdPreview(code);
      action("select").focus({ preventScroll: true });
    }
    function dismiss() {
      if (!wizard.open) return;
      const pending = ["pick", "load"].includes(wizard.dataset.step);
      ++requestId;
      wizard.close();
      wizard.classList.remove("intake-drop");
      restorePickerPause();
      if (!pending) room.returned = true;
      pane.append(root);
      if (pending && recoverTable) {
        leave();
        return;
      }
      if (!root.hidden) show();
    }
    wizard.oncancel = (e) => {
      e.preventDefault();
      dismiss();
    };
    action("select").onclick = () => input.click();
    action("close").onclick = action("done").onclick = dismiss;
    action("restart").onclick = launch;
    action("example").onclick = () => {
      selectSample(sampleKey);
      room.manualSheet = false;
      if (!activeSample()) startGroup([file()], 0, false);
      page("read");
      restorePickerPause();
      show();
    };
    action("replay").onclick = () => {
      if (activeSample()) return chooseStep(0);
      transport();
    };
    function dropTarget(el) {
      el.ondragover = (e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.stopPropagation();
        el.classList.add("intake-drop");
      };
      el.ondragleave = (e) => {
        if (!el.contains(e.relatedTarget)) el.classList.remove("intake-drop");
      };
      el.ondrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove("intake-drop");
        load(Array.from(e.dataTransfer.files));
      };
    }
    if (!flow) {
      dropTarget(wizard);
      dropTarget(pane);
    }
    async function load(files) {
      if (!files.length || flow) return;
      const job = ++requestId;
      if (!wizard.open) launch();
      page("load");
      restorePickerPause();
      if (live().active) ProjectFlow.pauseIntake(code, true);
      const docs = [];
      for (const source of files) {
        loading.textContent =
          "正在读取 " +
          (docs.length + 1) +
          " / " +
          files.length +
          "　" +
          source.name;
        let doc;
        try {
          doc = await IntakeData.read(source);
        } catch (error) {
          doc = {
            name: source.name,
            kind: "error",
            sheets: [],
            note: error.message || "无法读取文件",
          };
        }
        docs.push(doc);
        if (closed || job !== requestId) {
          docs.forEach((item) => IntakeData.release?.(item));
          return;
        }
      }
      const uploadedAt = Date.now();
      for (const doc of docs) doc.uploadedAt = uploadedAt;
      room.files.push(...docs);
      changed(code);
      const batch = docs.filter((doc) => doc.sheets.length);
      if (batch.length) startGroup(batch, 0, false);
      room.manualSheet = false;
      page("read");
      selectFile(room.files.indexOf(batch[0] || docs[0]));
    }
    upload.onclick = launch;
    input.onchange = () => {
      const files = Array.from(input.files);
      input.value = "";
      load(files);
    };
    function chooseStep(step) {
      const s = playback();
      if (activeSample() && !live().paused) ProjectFlow.pauseIntake(code, true);
      s.step = step;
      s.paused = true;
      s.showClean = step === 4;
      room.origin = null;
      room.selected = step;
      pickStep(s, step);
      room.manualSheet = false;
      resetFocus();
      render();
    }
    function resetFocus() {
      room.issue = 0;
      room.page = 0;
      room.manualPage = false;
    }
    function transport() {
      if (activeSample()) {
        room.selected = null;
        room.manualSheet = false;
        ProjectFlow.pauseIntake(code, !live().paused);
        render();
        return;
      }
      const state = playback();
      if (state.step === 4 || state.step < 0) {
        state.step = 0;
        pickStep(state, 0);
        room.manualSheet = false;
        state.showClean = false;
        state.paused = false;
        resetPosition();
      } else state.paused = !state.paused;
      render();
    }
    function schedule(s) {
      clearTimeout(clock);
      if (previewing || activeSample() || s.paused || s.step < 0 || s.step >= 4) return;
      clock = setTimeout(() => {
        if (closed || root.hidden || !sheet() || s !== playback()) return;
        s.step++;
        if (!room.manualSheet) pickStep(s, s.step);
        s.showClean = s.step === 4;
        if (s.step === 4) s.paused = true;
        resetPosition();
        render();
      }, [4800, 5500, 4800, 5200][s.step]);
    }
    function controls(s, state, step, mark) {
      const linked = activeSample();
      const playing = linked ? !live().paused : !state.paused;
      const title = (linked && step === live().step && project.intakeTitle) ||
        (step === 3 && s.noStaff ? "核对指标" : stages[step]);
      const thought = [...mark.narration].map((ch,i) =>
        `<span style="--i:${i}">${text(ch)}</span>`).join("");
      const stepButton = (next, label, path, disabled) =>
        `<button data-step="${next}" aria-label="${label}" title="${label}" ${disabled ? "disabled" : ""}>${glyph(path)}</button>`;
      return `<div class="intake-now" data-playing="${playing}">
        <div class="intake-thought" role="status">
          <i aria-hidden="true"></i>
          <b>${playing ? "小文思考中" : "小文已暂停"}</b>
          <span>${text(title)}</span>
          <div class="intake-sentence" aria-label="${text(mark.narration)}"><span aria-hidden="true">${thought}</span></div>
        </div>
        ${mark.badge}
        <div class="intake-transport">
          ${stepButton(Math.max(step-1, 0), "上一步", "M15 6l-6 6 6 6", step === 0)}
          <button data-intake="play">${playing ? glyph("M8 5v14m8-14v14") : glyph("M7 4l12 8L7 20z")}${playing ? "暂停" : "继续"}</button>
          ${stepButton(step+1, "下一步", "M9 6l6 6-6 6", linked && step >= live().step)}
        </div>
      </div>`;
    }
    function narration(s, step, problem, matched) {
      if (step === 0) {
        const count = groupSheets(playback()).length;
        return (count > 1 ? `收到 ${count} 张表。` : "") +
          `这张表有 ${s.rows.length} 行记录，表头在第 ${s.headerRow} 行。`;
      }
      if (step === 1) {
        const mapping = matched && matched.field !== matched.target
          ? `「${preview(matched.field)}」对应「${matched.target}」。` : "";
        return s.matches.length
          ? `我匹配到 ${s.matches.length} 个字段。${mapping}`
          : "暂时没找到对应的字段，我先保留原表头。";
      }
      if (step === 2) {
        const blanks = s.rows.length - s.cleanRows.length;
        return (blanks ? `我会移除 ${blanks} 个空行` : "这张表没有空行") +
          `，保留 ${s.cleanRows.length} 行。空值和零分开处理。`;
      }
      if (step === 3) {
        if (problem) return (problem.row ? `第 ${problem.row} 行，` : "") + problem.message;
        if (s.noStaff) return s.steps[3].detail;
        const detail = s.template === "attendance" && file().sample
          ? file().batchSteps[3].detail
          : ["meals", "deductions"].includes(s.template)
            ? s.steps[3].detail : "没有缺失或重复。";
        return `我核对了 ${s.steps[3].summary}。${detail}`;
      }
      return "";
    }
    function cue(s, step) {
      const issues = s.issues || [],
        problem = step >= 3 ? issues[room.issue] : null;
      const matched =
        s.matches?.find((m) => m.target === "个人餐费") ||
        s.matches?.find((m) => m.field !== m.target) ||
        s.matches?.find((m) => m.index !== s.idIndex && m.target !== "姓名") ||
        s.matches?.[0];
      let col = step === 1 ? matched?.index : step === 3 ? s.idIndex : 0;
      let row = step < 0 ? -1 : s.rows.findIndex((line) => filled(line[col]));
      if (step === 2) {
        const trimmed = s.rows.findIndex(
          (line) =>
            line.some((v) => typeof v === "string" && v.trim() !== v) ||
            !line.some(filled),
        );
        if (trimmed >= 0) {
          row = trimmed;
          col = Math.max(
            0,
            s.rows[row].findIndex(
              (v) => typeof v === "string" && v.trim() !== v,
            ),
          );
        }
      }
      if (problem?.row) {
        row = s.lineNumbers.indexOf(problem.row);
        const flagged = s.headers.indexOf(problem.field);
        if (flagged >= 0) col = flagged;
      }
      if (s.template === "deductions" && step === 2 && row >= 0) col = 3;
      if (s.template === "rooms" && step === 4) col = 1;
      if (room.origin) {
        row = s.lineNumbers.indexOf(room.origin.number);
        col = room.origin.col;
      }
      let title = `整理后 ${s.cleanRows.length} 行`;
      let detail = `去除 ${s.rows.length - s.cleanRows.length} 个空行 · ${s.matches.length} 个已匹配字段`;
      if (file().sample && code === "A" && step === 4) {
        title = `4 份资料 → 11 人 · ${activeA().nights} 个夜班`;
        detail = "12 笔用餐 · 3 笔扣款 · 797 间散客房 · 12 项薪资规则";
      }
      if (file().sample && code !== "A" && step === 4 && !room.manualSheet) {
        title = file().summary;
        detail = `${s.name} · ${s.cleanRows.length} 行 · ${s.matches.length} 个已匹配字段`;
      }
      if (!file().sample && step === 4) {
        const state = playback();
        const all = groupSheets(state);
        title =
          state.docs.length +
          " 份文件 · " +
          all.length +
          " 张表 · " +
          all.reduce((n, item) => n + item.item.cleanRows.length, 0) +
          " 行";
        detail =
          "当前表保留 " +
          s.cleanRows.length +
          " 行，去除 " +
          (s.rows.length - s.cleanRows.length) +
          (code === "A" ? " 行空白。" : " 行空白。仅供本页核对，不计入本次算薪。");
      }
      const badge =
        step >= 3 && issues.length
          ? `<button data-intake="issue">待核 ${room.issue + 1}/${issues.length}　›</button>`
          : "";
      return {
        number: s.lineNumbers[row],
        col,
        badge,
        narration: narration(s, step, problem, matched),
        html: `<div class="intake-cue" role="status"><div><b>${text(title)}</b><span title="${text(detail)}">${text(detail)}</span></div>${badge}</div>`,
      };
    }
    function renderTable(s, step, clean, mark) {
      const rows = clean ? s.cleanRows : s.rows,
        numbers = clean ? s.cleanLineNumbers : s.lineNumbers;
      const pages = Math.max(1, Math.ceil(rows.length / pageSize));
      if ((step === 2 || step === 3) && !room.manualPage) {
        room.page = Math.max(0, Math.floor(numbers.indexOf(mark.number) / pageSize));
      }
      room.page = Math.min(pages - 1, room.page);
      const base = room.page * pageSize;
      const highlights = new Set(
        step >= 3 ? s.issues.map((item) => item.row) : [],
      );
      const column = (j) => (j === mark.col && step >= 0 ? "focus" : "");
      const targets = new Map(s.matches.map(m => [m.index, m.target]));
      const header = (h, j) => {
        const mapping = step === 1 && targets.has(j)
          ? `<span class="intake-target" style="--i:${Math.min(j,10)}">↓　${text(targets.get(j))}</span>` : "";
        return `<th class="${column(j)}">${text(h)}${mapping}</th>`;
      };
      const table = `<div class="intake-scroll" tabindex="0"><table>
        <thead><tr><th></th>${s.headers.map((_, j) => `<th class="${column(j)}">${file().sample ? s.letters?.[j] || "" : letter(j)}</th>`).join("")}</tr>
          <tr><th>${s.headerRow || ""}</th>${s.headers.map(header).join("")}</tr></thead>
        <tbody>${rows
          .slice(base, base + pageSize)
          .map((line, i) => {
            const n = numbers[base + i];
            const empty = step === 2 && !line.some(filled);
            const cells = s.headers.map((_, j) => {
              const id = step === 3 && j === s.idIndex;
              const cls = n === mark.number && step >= 0 ? column(j) : "";
              return `<td class="${cls}${id ? " intake-id" : ""}" title="${text(line[j])}">${text(line[j])}</td>`;
            }).join("");
            const cls = empty ? "intake-blank" : highlights.has(n) ? "problem" : "";
            return `<tr class="${cls}" style="--i:${Math.min(i,16)}"><th>${text(n)}</th>${cells}</tr>`;
          })
          .join(
            "",
          )}</tbody></table>${rows.length ? "" : '<div class="intake-empty">未读取到数据行</div>'}</div>`;
      const footer = `<div class="intake-foot">
        <button data-intake="raw" aria-pressed="${!clean}">原始资料</button>
        <button data-intake="clean" aria-pressed="${clean && !(s.template && groupSheets(playback()).length === 4)}" ${activeSample() && live().step < 4 ? "disabled" : ""}>整理结果</button>
        <span>${step === 2 && rows.length !== s.cleanRows.length ? rows.length + " → " + s.cleanRows.length : rows.length} 行 · ${s.headers.length} 列</span>
        ${pages > 1 ? `<button data-intake="prev" aria-label="上一页" ${room.page === 0 ? "disabled" : ""}>‹</button>${room.page + 1}/${pages}<button data-intake="next" aria-label="下一页" ${room.page === pages - 1 ? "disabled" : ""}>›</button>` : ""}</div>`;
      return table + footer;
    }
    let proposal;
    function correctionBar(s) {
      proposal = null;
      const run = activeA();
      if (run.archived) return '<div class="intake-ready">本期已归档，仅供预览。</div>';
      try {
        const edits = attendanceCorrections(s, run);
        if (!edits.length)
          return `<div class="intake-ready" role="status">${run.period} 第 ${run.batch} 批 · 本表夜班数与当前记录一致。</div>`;
        if (getAccount().id !== "sales" || project.takenBy)
          return '<div class="intake-ready" role="status">仅供预览。请由业务员在未接管时更正考勤。</div>';
        proposal = {period:run.period, expectedBatch:run.batch, edits};
        if (wizard.open) action("done").textContent = "仅带回预览";
        const summary = edits.length > 2 ? edits.length + " 人夜班次数有变化" : edits.map(e=>e.id+" "+e.from+" → "+e.value+" 班").join("　");
        return `<div class="intake-ready" role="status"><span>${run.period} · ${text(summary)}</span>
            <button data-intake="apply-a">核对更正影响</button></div>`;
      } catch (error) {
        return `<div class="intake-ready" role="status">${text(error.message)}</div>`;
      }
    }
    function render() {
      if (
        closed ||
        root.hidden ||
        (wizard.open && ["pick", "load"].includes(wizard.dataset.step))
      )
        return;
      clearTimeout(clock);
      delete root.dataset.stage;
      if (
        activeSample() &&
        !room.manualSheet &&
        room.selected === null &&
        sheet()?.key !== project.stageDoc
      )
        selectSample(project.stageDoc || sampleKey);
      const doc = file(),
        s = sheet();
      const options = (items, index) =>
        items
          .map(
            (it, i) =>
              `<option value="${i}" ${i === index ? "selected" : ""}>${text(it.name)}</option>`,
          )
          .join("");
      const local = !doc.sample;
      const source = local
        ? (code === "A" ? "本地原件 · 刷新后清除" : "本地文件 · 不计入本次算薪") + (s?.source?.includes("已遮挡") ? " · 个人字段已遮挡" : "")
        : s?.source || doc.note;
      const filename = doc.sample ? s?.name || doc.name : doc.name;
      const filesBar = `<div class="intake-files">
        <label class="intake-chooser" title="切换文件">
          <span>文件 · ${room.files.length}</span>${glyph("M6 9l6 6 6-6")}
          <select aria-label="选择资料文件" class="intake-file">${options(room.files,room.file)}</select>
        </label>
        <button data-intake="preview" title="${text(doc.sample ? source : doc.name)}" ${doc.kind === "error" ? "disabled" : ""}>
          ${stackGlyph}<span>${text(filename)}</span>${doc.kind === "error" ? "" : "<b>预览</b>" + branchGlyph}
        </button>
        ${s && doc.sheets.length > 1 && !doc.sample ? `<select aria-label="选择工作表" class="intake-sheet">${options(doc.sheets,room.sheet)}</select>` : ""}
        ${flow ? `<button data-intake="desk">进入小文工位 ${branchGlyph}</button>` : local ? '<button data-intake="remove">移除</button>' : ""}
        </div>`;
      let html =
        filesBar +
        `<div class="intake-source"><span title="${text(source)}">${doc.sample ? "已脱敏 · " : ""}${text(source)}</span>
          ${local && s && s.maxRow ? `<label>表头行 <input type="number" min="1" max="${s.maxRow}" value="${s.headerRow}" aria-label="表头行号"></label>` : ""}
        </div>`;

      if (s) {
        const state = playback();
        const step = activeSample()
          ? (room.selected ?? live().step)
          : state.step;
        const clean =
          step === 3 || (!room.origin && (activeSample() ? step === 4 : state.showClean));
        const mark = cue(s, step);
        const joined =
          step === 4 && !room.manualSheet && clean ? combined(state) : "";

        const reading = step >= 0 && step < 4;
        if (wizard.open) page(reading ? "read" : step < 0 ? "view" : "result");
        root.dataset.phase = reading ? "read" : step < 0 ? "ready" : "result";
        if (!reading) html += batchHTML(state, step, !!joined);
        if (reading) {
          root.dataset.stage = step;
          html = controls(s, state, step, mark) + filesBar;
        } else if (step < 0) {
          html += `<div class="intake-ready"><span>${doc.sample && code === "A" ? "4 张原表 · 12 项薪资规则" : `${doc.sheets.length} 份原表`}</span><button data-intake="start">${doc.sample && code === "A" ? "整理 4 份资料" : "开始整理"}</button></div>`;
        } else if (joined && joined.includes("intake-joined") && !flow) {
          html = filesBar + batchHTML(state, step, true);
        }

        if (code==="A" && local && !flow && step===4) html += correctionBar(s);
        if (joined && joined.includes("intake-joined")) html += joined;
        else
          html +=
            joined +
            (step === 4 ? mark.html : "") +
            renderTable(s, step, clean, mark);
        signalLocal(
          !activeSample() && step >= 0
            ? {
                running: !state.paused,
                status:
                  step === 4 ? "已整理" : state.paused ? "已暂停" : "整理中",
                title: (doc.sample ? "月度资料" : "本地文件") + " · " + stages[step],
              }
            : null,
        );
        schedule(state);
      } else {
        signalLocal();
        root.dataset.phase = doc.kind === "error" ? "error" : "file";
        if (wizard.open) page(doc.kind === "error" ? "error" : "view");
        html += `<div class="intake-note" role="status">${doc.kind === "error" ? glyph("M12 8v5m0 3v.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z") : stackGlyph}<span>${text(doc.note)}</span></div>`;
        if (doc.kind === "image")
          html += `<button class="intake-attachment" data-intake="preview" aria-label="放大图片"><img alt="本地图片预览" src="${text(doc.url)}"></button>`;
        if (doc.kind === "pdf")
          html += `<button class="intake-attachment" data-intake="preview">${stackGlyph}<span>打开 PDF 预览</span></button>`;
      }
      if (live().paused && !activeSample() && !wizard.open)
        html =
          '<button class="intake-rejoin" data-intake="resume">项目整理已暂停 · 回到小文并继续</button>' +
          html;
      root.innerHTML = html;
      const footer = root.querySelector(".intake-foot");
      if (footer && root.dataset.phase === "result" && !wizard.open && !flow) {
        const replay = document.createElement("button");
        replay.textContent = "回看过程";
        replay.dataset.intake = "start";
        footer.append(replay);
      }
      const focus = root.querySelector("td.focus");
      if (focus) {
        const box = root.querySelector(".intake-scroll");
        box.scrollLeft = Math.max(0, focus.offsetLeft - box.clientWidth * 0.4);
        box.scrollTop = Math.max(0, focus.offsetTop - box.clientHeight * 0.5);
      }
    }
    root.onchange = (e) => {
      if (e.target.matches(".intake-file")) {
        if (live().active && e.target.value !== "0")
          ProjectFlow.pauseIntake(code, true);
        selectFile(+e.target.value);
      } else if (e.target.matches(".intake-sheet")) {
        room.sheet = +e.target.value;
        resetPosition();
        render();
      } else if (e.target.matches("input[type=number]")) {
        const s = sheet();
        try {
          const revised = IntakeData.reheader(s, +e.target.value);
          const currentState = playback();
          file().sheets[room.sheet] = revised;
          room.plays.set(revised, currentState);
          resetPosition();
          render();
        } catch (error) {
          e.target.value = s.headerRow;
          e.target.setCustomValidity(error.message);
          e.target.reportValidity();
          e.target.oninput = () => e.target.setCustomValidity("");
        }
      }
    };
    root.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-sheet-index")) {
        const { doc, item } = groupSheets(playback())[+b.dataset.sheetIndex];
        room.file = room.files.indexOf(doc);
        room.sheet = doc.sheets.indexOf(item);
        room.manualSheet = true;
        room.origin = b.dataset.origin
          ? { number: +b.dataset.origin, col: +b.dataset.col }
          : null;
        room.page = room.issue = 0;
        if (room.origin)
          room.page = Math.max(
            0,
            Math.floor(item.lineNumbers.indexOf(room.origin.number) / pageSize),
          );
        return render();
      }
      if (b.hasAttribute("data-step")) return chooseStep(+b.dataset.step);
      switch (b.dataset.intake) {
        case "apply-a": {
          if (!proposal) return;
          try {
            requestCorrection(proposal.period, {...proposal, reason:"核对上传考勤，按本表夜班次数更正",source:"小文上传 · 考勤表"}, change => {
              if (change) render();
            });
            return;
          } catch (error) {
            b.parentElement.querySelector("span").textContent = error.message;
            return;
          }
        }
        case "preview": {
          if (previewing || file().kind === "error") return;
          clearTimeout(clock);
          previewing = true;
          viewSource(code, file(), room.sheet, () => {
            previewing = false;
            if (!closed && !root.hidden && sheet()) schedule(playback());
          });
          return;
        }
        case "start":
          if (!wizard.open) launch();
          restorePickerPause();
          page("read");
          transport();
          break;
        case "desk":
          return Office.desk(code, 0, sheet()?.key || sampleKey);
        case "play":
          return transport();
        case "resume":
          room.manualSheet = false;
          selectSample(project.stageDoc || sampleKey);
          ProjectFlow.pauseIntake(code, false);
          break;
        case "remove":
          if (sheet())
            playback().docs = playback().docs.filter((doc) => doc !== file());
          IntakeData.release?.(file());
          room.files.splice(room.file, 1);
          changed(code);
          return selectFile(Math.max(0, room.file - 1));
        case "prev":
          room.manualPage = true;
          room.page--;
          break;
        case "next":
          room.manualPage = true;
          room.page++;
          break;
        case "issue": {
          room.manualPage = false;
          const s = sheet();
          room.issue = (room.issue + 1) % s.issues.length;
          const num = s.issues[room.issue].row;
          const clean = activeSample()
            ? (room.selected ?? live().step) >= 3
            : playback().step === 3 || playback().showClean;
          room.page = Math.max(
            0,
            Math.floor(
              (clean ? s.cleanLineNumbers : s.lineNumbers).indexOf(num) /
                pageSize,
            ),
          );
          break;
        }
        case "raw":
          room.manualSheet = true;
          room.origin = null;
          if (activeSample()) return chooseStep(0);
          playback().showClean = false;
          break;
        case "clean":
          if (
            (activeSample() && live().step === 4) ||
            (!activeSample() && playback().step === 4)
          ) {
            room.manualSheet = false;
            room.origin = null;
            playback().showClean = true;
            render();
            return;
          }
          return chooseStep(4);
      }
      render();
    };
    return {
      sync,
      leave,
      close() {
        closed = true;
        if (wizard.open) wizard.close();
        restorePickerPause();
        clearTimeout(clock);
        // A document remount can reuse the same pane (period / record changed).
        // Clean up imperative widgets so the obsolete reader cannot handle clicks.
        for (const el of [root, wizard, upload, input, toggle, entry]) el?.remove();
        if (!flow) pane.ondragover = pane.ondragleave = pane.ondrop = null;
        delete pane.dataset.intake;
      },
    };
  }
  return { mount, originalEntry, files, openAtDesk };
})();
