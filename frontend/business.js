// The secretary and four stations share the same live projects as the workrooms.
let traceStop, traceTimer, hasTraced = false;
function endIntro() {
  clearTimeout(traceTimer);
  traceStop?.();
  traceStop = null;
  byId("wordmark")?.setAttribute("aria-label", "重播 Nexus-payroll 开场");
}
function intro() {
  if (traceStop) return endIntro();
  if (reduced.matches) return;
  traceStop = traceWordmark(byId("wordmark").querySelector("svg"));
  byId("wordmark").setAttribute("aria-label", "跳过 Nexus-payroll 描字开场");
  traceTimer = setTimeout(endIntro, 2680);
}

function mountHome(active) {
  const projects = Object.values(Office.projects);
  const selected = Office.projects[active];
  const waiting = () => projects.filter(p => p.started && p.waiting && !p.done);
  const overview = () => {
    const count = waiting().length;
    if (count) return count + " 项待确认";
    const busy = projects.filter(p => p.active && !p.intakePaused && !p.workPaused).length;
    if (busy) return busy + " 项处理中";
    const paused = projects.filter(p => p.intakePaused || p.workPaused).length;
    if (paused) return paused + " 项已暂停";
    const done = projects.filter(p => p.done).length;
    return done ? done + " 项已完成" : "";
  };
  const documents = code => window.Docs.list(code);
  const source = p => {
    const list = documents(p.code);
    const file = list.find(d => d.key === ProjectFlow.primary(p.code)) ||
      list.find(d => d.role === p.role) || list[0];
    // While the team is still reading a source, show its scope only.
    if (p.active && p.role>=2 && p.workProgress?.[p.role])
      return {...file,summary:p.workProgress[p.role].title};
    if (!p.active || p.phase >= 0 || p.finding) return file;
    const neutral = {
      A: {attendance:"11 人 · 8 月考勤", salary:"11 人 · 应发明细", review:"个人餐费记录"},
      B: {attendance:"252 人 · 原始明细", onsite:"驻场人员工资标准"},
      C: {attendance:"14 张图 · 22 条转录", missing:"补充资料"},
    };
    return {...file, summary: neutral[p.code][file.key] || file.summary};
  };
  const question = p => ProjectFlow.prompt(p.code);
  const stepTitles = ["资料核对", "规则整理", "薪酬核算", "结果复核"];
  const state = p => p.done ? "模拟完成" : p.intakePaused || p.workPaused ? "已暂停" : p.held ? "暂缓" : p.waiting ? "待确认" : p.dispatching ? "派单中" : p.role === 1 && p.rulesReady ? "文档就绪" : "工作中";
  const phaseOf = p => !p || !p.started ? "idle" : p.done ? "done" : p.waiting || p.intakePaused || p.workPaused ? "waiting" : "working";
  const projectHTML = p => {
    if (!p.started) {
      const list = documents(p.code);
      const titles = list.slice(0, 3).map(d => d.title).join("、");
      return `<article class="project glass idle-project" data-state="idle" data-code="${p.code}">
        <button class="project-link" aria-label="预览${p.name}项目">
          <span class="project-id"><strong>${p.name}</strong><small>${p.count} 人</small>
            <span class="idle-state">待安排</span>${icon("arrow")}
          </span>
          <span class="project-line">${{A:"11 人考勤、12 笔用餐、3 笔扣款",B:"252 名员工，另有 7 名驻场人员",C:"14 份考勤转录、22 人工资标准"}[p.code]}</span>
        </button>
        <button class="source" data-key="${safe(list[0].key)}" title="查看${p.name}资料">
          ${icon("folder")}<span>${list.length} 份资料</span>
          <small>${safe(titles)}</small>
        </button>
      </article>`;
    }
    const file = source(p);
    const index = p.role;
    return `<article class="project glass" data-state="${phaseOf(p)}" data-code="${p.code}" style="--tone:${roles[index][3]}">
      <button class="project-link" aria-label="进入${p.name}项目">
        <span class="project-id"><strong>${p.name}</strong><small>${p.count} 人</small>
          <span class="stage-owner">${p.dispatching ? "阿岚" : roles[index][1]}<i></i>${p.dispatching ? "安排核算" : stepTitles[index]}</span>${icon("arrow")}
        </span>
        <span class="project-line">
          <span class="stage-status">${safe(state(p))}</span>
          <span>${safe(p.summary)}</span>
        </span>
        <span class="project-meter" aria-label="当前进度 ${stepTitles[index]}">
          ${roles.map((_,i) => `<i class="${p.done || i < index ? "past" : i === index ? "now" : ""}"></i>`).join("")}
        </span>
      </button>
      <button class="source" data-key="${safe(file.key)}" title="${safe(file.summary)}">
        ${icon("list")}<span>${safe(file.title)}</span><small>${safe(file.summary)}</small>
      </button>
    </article>`;
  };
  const assigned = i => projects.filter(p => p.started && !p.dispatching && p.role === i && !p.done);
  function assignment(i) {
    const jobs = assigned(i);
    const current = jobs.find(p => p.code === active) || jobs.find(p => p.active) || jobs[0];
    if (!current) return {work:roles[i][4], label:"摸鱼中", phase:"idle"};
    const work = current.active ? current.status : current.held ? "已暂停，待核实" : ProjectFlow.title(current.code);
    return {
      work, code:current.code, phase:phaseOf(current),
      label:(jobs.length > 1 ? jobs.length + " 家" : current.name) + " · " + state(current),
    };
  }
  const staffHTML = ([, name, title, tone], i) => {
    const {work, label, phase} = assignment(i);
    return `<button class="station glass" data-state="${phase}" data-actor="${i}" style="--tone:${tone}" aria-label="${name}，${title}，进入工位">
      <span class="assignment">${label}</span>
      <span class="staff-face"></span>
      <span class="staff-name">${name}<small>${title}</small></span>
      <span class="staff-action" title="${safe(work)}">${safe(work)}</span>
    </button>`;
  };
  main.innerHTML = `<div id="officeHome">
    <div class="office-team">
      <section class="glass secretary" aria-label="与总秘书阿岚对话">
        <div class="host-portrait" data-actor="4"></div>
        <button id="wordmark" aria-label="重播 Nexus-payroll 开场"></button>
        <h1>阿岚<small>总秘书</small></h1>
        <div id="officeBrief" aria-live="polite"></div>
        <div id="officeChoices"></div>
        <form id="consult">
          <button type="button" id="browse" aria-label="查看该公司的文件">${icon("folder")}</button>
          <input id="request" aria-label="询问总秘书" placeholder="${selected.started ? "回复阿岚或交代其他任务" : "帮我算一下 A 公司的工资"}" autocomplete="off" maxlength="180">
          <button aria-label="发送给阿岚" type="submit">${icon("send")}</button>
        </form>
      </section>
      <section class="office-staff" aria-label="专员工位">${roles.map(staffHTML).join("")}</section>
    </div>
      <section class="office-projects" aria-label="本月项目" data-project="${active}">
      <div class="projects-title"><h2>项目进度</h2><span>2026 年 8 月</span>
        <small>${overview()}</small>
      </div>
      ${projects.map(projectHTML).join("")}
    </section>
    <svg id="assignmentWire" aria-hidden="true"></svg>
  </div>`;
  const root = byId("officeHome");
  const input = byId("request");
  const brief = byId("officeBrief");
  const choices = byId("officeChoices");
  const stations = [...root.querySelectorAll(".station")];
  const cards = [...root.querySelectorAll(".project")];
  const defaultBrief = () => {
    brief.toggleAttribute("data-progress", !!ProjectFlow.stepNote(selected.code));
    if (!selected.started) {
      brief.textContent = "先算哪家公司的工资？";
      const detail = document.createElement("p");
      detail.textContent = "我会先让小文整理资料。有疑问，我再找你确认。";
      brief.append(detail);
      choices.replaceChildren();
      return;
    }
    brief.textContent = selected.done
      ? selected.name + " · 本期模拟已完成"
      : selected.name + " · " + (selected.dispatching ? "阿岚正在派单" : stepTitles[selected.role]);
    const detail = document.createElement("p");
    detail.textContent = selected.intakePaused || selected.workPaused
      ? "进度已保留，回到项目后可以继续。" : question(selected);
    brief.append(detail);
    choices.replaceChildren();
  };
  defaultBrief();
  byId("wordmark").append(document.querySelector("template").content.cloneNode(true));
  byId("wordmark").onclick = intro;
  if (!hasTraced) {
    hasTraced = true;
    intro();
  }

  // End points use each element's live bounds. The line runs in the gutter and
  // turns onto the gap between the secretary and staff, leaving text clear.
  const wire = byId("assignmentWire");
  let highlight = active;
  function connect(code) {
    highlight = code;
    const project = Office.projects[code];
    const role = project.role;
    const next = cards.find(c => c.dataset.code === code);
    const busy = project.started && !project.dispatching && !project.done && !project.intakePaused && !project.workPaused;
    for (const card of cards) {
      card.classList.toggle("current", card === next);
      card.classList.toggle("connected", busy && card === next);
    }
    if (!busy) {
      stations.forEach(el => el.classList.remove("connected"));
      wire.replaceChildren();
      return;
    }
    stations.forEach((el,i) => el.classList.toggle("connected", i === role));
    const a = next.getBoundingClientRect();
    const b = stations[role].getBoundingClientRect();
    const frame = root.getBoundingClientRect();
    const x = a.left - frame.left, y = a.top + a.height / 2 - frame.top;
    const tx = b.left + b.width / 2 - frame.left, ty = b.top - frame.top;
    let d;
    if (x > 2) {
      const mid = (x + stations[3].getBoundingClientRect().right - frame.left) / 2;
      const rail = ty - 21;
      d = `M${x} ${y} C${mid - 5} ${y},${mid + 5} ${rail},${mid - 9} ${rail}
        H${tx + 24} Q${tx} ${rail},${tx} ${ty}`;
    } else {
      const rail = b.bottom - frame.top + 10;
      d = `M${x} ${y} C-16 ${y},-20 ${rail},2 ${rail} H${tx-10} Q${tx} ${rail},${tx} ${rail-10}`;
    }
    wire.style.color = project.waiting ? "var(--nx-red)" : "var(--nx-lime)";
    wire.innerHTML = `<path d="${d}"/><path class="charge" d="${d}" pathLength="100"/>
      <circle cx="${x}" cy="${y}" r="3"/><circle cx="${tx}" cy="${x > 2 ? ty : b.bottom - frame.top}" r="3"/>`;
  }
  const observer = new ResizeObserver(() => connect(highlight));
  observer.observe(root);
  connect(active);
  const hover = (el, code) => {
    const preview = () => connect(typeof code === "function" ? code() : code);
    el.onpointerenter = e => { if (e.pointerType !== "touch") preview(); };
    el.onfocus = preview;
    el.onpointerleave = el.onblur = () => connect(active);
  };
  cards.forEach(card => {
    const code = card.dataset.code;
    const link = card.querySelector(".project-link");
    const file = card.querySelector(".source");
    hover(card, code);
    link.onfocus = file.onfocus = () => connect(code);
    link.onblur = file.onblur = () => connect(active);
    link.onclick = () => Office.flow(code);
    file.onclick = () => Office.files(code, file.dataset.key);
  });
  [...roles, secretary].forEach(([id,name], i) => {
    const actor = EmployeeDesk.make(id, {name, state: i === 4 || assignment(i).phase === "working" ? "work" : "idle"}, false);
    deskActors.set(i, actor);
    if (i === 4) {
      actor.img.src = secretaryTexture;
      root.querySelector(".host-portrait").append(actor.el);
      const area = root.querySelector(".secretary");
      area.onpointerenter = e => { actor.hover = e.pointerType !== "touch"; };
      area.onpointerleave = () => { actor.hover = false; };
      return;
    }
    const station = stations[i];
    station.querySelector(".staff-face").append(actor.el);
    hover(station, () => assignment(i).code || active);
    station.addEventListener("pointerenter", e => { actor.hover = e.pointerType !== "touch"; });
    station.addEventListener("pointerleave", () => { actor.hover = false; });
    station.onclick = () => Office.desk(assignment(i).code || active, i);
  });

  // Patch the changed fields in place so a background handoff cannot replace
  // an active input, interrupt composition, or restart the portrait canvases.
  function refresh({detail: {code}}) {
    const project = Office.projects[code];
    const card = cards.find(el => el.dataset.code === code);
    if (!card || !root.isConnected) return;
    const fragment = document.createElement("template");
    fragment.innerHTML = projectHTML(project);
    const updated = fragment.content.firstElementChild;
    card.classList.toggle("idle-project", !project.started);
    card.dataset.state = phaseOf(project);
    card.style.setProperty("--tone", roles[project.role][3]);
    for (const button of updated.children) {
      const target = card.querySelector("." + button.className);
      target.replaceChildren(...button.childNodes);
      if (button.hasAttribute("aria-label")) target.setAttribute("aria-label",button.getAttribute("aria-label"));
      if (button.dataset.key) {
        target.dataset.key = button.dataset.key;
        target.title = button.title;
      }
    }
    root.querySelector(".projects-title small").textContent = overview();
    stations.forEach((station, i) => {
      const task = assignment(i);
      station.dataset.state = task.phase;
      station.querySelector(".assignment").textContent = task.label;
      const action = station.querySelector(".staff-action");
      action.textContent = action.title = task.work;
      deskActors.get(i).person.state = task.phase === "working" ? "work" : "idle";
    });
    // A new commission immediately opens its project, which reads the receipt.
    if (code === selected.code && !project.dispatching && !choices.childElementCount) defaultBrief();
    connect(highlight);
  }
  window.addEventListener("office:progress", refresh);

  function answer(text, options) {
    brief.removeAttribute("data-progress");
    brief.textContent = text;
    choices.replaceChildren();
    for (const [label, action] of options) {
      const option = document.createElement("button");
      option.textContent = label;
      option.onclick = action;
      choices.append(option);
    }
  }
  let pendingCompanies = [];
  function dispatch(q) {
    if (!q) return;
    const choice = q.normalize("NFKC").toUpperCase().replace(/[。！、,.!\s]/g, "")
      .match(/^(?:先算|先选|选择|就选|选|就)?([ABC])(?:公司|单位)?(?:吧|这家)?$/);
    if (choice && pendingCompanies.includes(choice[1])) {
      q = "帮我算一下 " + choice[1] + " 公司的工资";
    }
    pendingCompanies = [];
    const {payroll, denied, dateMismatch, codes} = Office.intent(q);
    const matches = codes.map(code => Office.projects[code]);
    const code = codes[0] || active;
    const project = Office.projects[code];
    const role = roles.findIndex(([,name]) => q.includes(name));
    const options = matches.length ? matches : projects;
    if (dateMismatch)
      return answer("目前只备好了 2026 年 8 月的资料。", []);
    if (project.waiting && matches.length <= 1 && (matches.length || !choices.childElementCount)) {
      const reply = q.replace(/[，。！、,.!\s]/g, "").replace(/^[ABC](公司|单位)?/i, "");
      const item = ProjectFlow.question(code);
      if (reply === item.confirm.replace(/\s/g,"") || item.match.test(reply) ||
          /^(确认|同意|可以|好的|按你说的办|按建议处理|暂停|暂缓|先暂停|暂不确认|先核实|退回|退回核实|等我核实|不同意|先不算|等补资料)$/.test(reply)) {
        ProjectFlow.answer(code, reply);
        return Office.flow(code);
      }
    }
    if (denied) return answer("好的，项目进度保持不变。", []);
    if (payroll) {
      const start = p => {
        const request = matches.length === 1 ? q : "帮我算一下 " + p.name + "的工资";
        if (p.started || Office.dispatch(p.code, request)) Office.flow(p.code);
      };
      if (matches.length === 1) return start(project);
      pendingCompanies = options.map(p => p.code);
      return answer("你要算哪家公司的工资？", options.map(p => [p.name, () => start(p)]));
    }
    if (/待办|待确认|待决策|请示/.test(q) && !matches.length)
      return answer(waiting().length ? "这些项目在等你确认。" : "暂时没有需要你确认的事项。",
        waiting().map(p => [p.name, () => Office.flow(p.code)]));
    if (role >= 0) return Office.desk(matches.length ? code : assigned(role)[0]?.code || active, role);
    if (/文件柜|原件|文件|资料|表格|原图|导出|查看.*表/.test(q)) {
      const doc = documents(code).find(d => ["考勤","餐费","用餐","驻场","规则","工资","薪资","复核"].some(k => q.includes(k) && d.title.includes(k)));
      return Office.files(code, doc?.key);
    }
    if (/进度|情况|到哪|谁在|怎么样|状态|算完|算了/.test(q) || matches.length) {
      if (matches.length !== 1)
        return answer("选择要查看的项目。", options.map(p => [p.name, () => Office.flow(p.code)]));
      return answer(project.name + " · " + (project.started ? question(project) : "资料已备好，尚未开始算薪。"),
        [["查看项目", () => Office.flow(code)]]);
    }
    answer("请告诉我公司和要办的事，例如“帮我算一下 A 公司的工资”。", []);
  }
  byId("browse").onclick = () => Office.files(active);
  byId("consult").onsubmit = e => {
    e.preventDefault();
    const q = input.value.trim();
    input.value = "";
    dispatch(q);
  };
  const unbind = Conversation.bind({
    panel: root.querySelector(".secretary"), input, form: byId("consult"),
    reply: brief, choices, code: active, context: "home",
  });
  return () => {
    unbind?.();
    endIntro();
    observer.disconnect();
    window.removeEventListener("office:progress", refresh);
  };
}
