import { byId, main, reduced, ProjectFlow } from "../runtime.js";

// Keep layout-dependent SVG geometry and mobile scrolling independent of
// project state. The page owns these observers only while this route is active.
export function observeHandoffs(code) {
  const stations = [...main.querySelectorAll(".relay-station")];
  const line = () => drawHandoffs(code, stations);
  const pane = byId("evidence"), briefing = byId("briefing");
  let lastFocus;
  function frameEvidence(focus) {
    if (!focus || pane.dataset.mode !== "follow" || !matchMedia("(max-width:900px)").matches) return;
    // Wait for Docs to position the selected row and navigation to restore page scroll.
    requestAnimationFrame(() => {
      const start = scrollY;
      requestAnimationFrame(() => {
        if (!pane.isConnected || pane.dataset.mode !== "follow" || lastFocus !== focus ||
            scrollY !== start || document.querySelector("dialog[open]") ||
            document.activeElement?.matches("input, textarea, select, [contenteditable]") ||
            byId("workInput").elements[0].value.trim()) return;
        if (focus === "rules" || pane.dataset.steps) {
          const note = byId("handoffNote");
          if ((pane.dataset.rule === "open" || pane.dataset.steps) && note.getBoundingClientRect().top > 24)
            window.scrollBy({top:note.getBoundingClientRect().top - 12, behavior:reduced.matches ? "instant" : "smooth"});
          return;
        }
        const cell = pane.querySelector(".pd-issue.pd-selected") || pane.querySelector(".pd-issue");
        if (!cell) return;
        const height = window.visualViewport?.height || innerHeight;
        const top = briefing.getBoundingClientRect().top;
        const box = cell.closest(".pd-scroll");
        const overflow = cell.getBoundingClientRect().bottom - top + 24 - height;
        if (box && overflow > 0) {
          const header = box.getBoundingClientRect().top + box.querySelector("thead").offsetHeight;
          const space = cell.getBoundingClientRect().top - header;
          box.scrollTop += Math.min(overflow, Math.max(0, space - 4));
        }
        const bottom = cell.getBoundingClientRect().bottom;
        if (top >= 12 && bottom <= height - 12) return;
        // If the full card cannot fit, keep its question and the marked row together.
        const heading = briefing.querySelector("h1").getBoundingClientRect().top;
        const offset = bottom - top > height - 24
          ? Math.min(heading - 4, bottom - height + 8)
          : (top + bottom - height) / 2;
        window.scrollBy({top: offset,
          behavior: reduced.matches ? "instant" : "smooth"});
      });
    });
  }
  const resume = byId("resumeFollow");
  const onResume = () => frameEvidence(lastFocus);
  resume.addEventListener("click", onResume);
  const observer = new ResizeObserver(line);
  observer.observe(byId("handoff"));
  observer.observe(byId("stations"));
  observer.observe(byId("commandLine"));
  const followMode = new MutationObserver(line);
  followMode.observe(pane, { attributes: true, attributeFilter: ["data-mode"] });
  return {
    sync(focus) {
      line();
      if (lastFocus !== focus) {
        lastFocus = focus;
        frameEvidence(focus);
      }
    },
    close() {
      lastFocus = null;
      resume.removeEventListener("click", onResume);
      observer.disconnect();
      followMode.disconnect();
    },
  };
}

function drawHandoffs(code, stations) {
  const svg = byId("signals");
  if (!svg || !stations[0].isConnected) return;
  const p = ProjectFlow.project(code),
    base = svg.getBoundingClientRect();
  if (!p.started) {
    svg.replaceChildren();
    return;
  }
  const position = (node) => {
    const r = node.getBoundingClientRect();
    return { x: r.x - base.x, y: r.y - base.y, w: r.width, h: r.height };
  };
  const desk = stations.map(position);
  const coordinator = position(byId("secretaryNode"));
  const managerNode = byId("myNode");
  const lines = [];
  function documentPacket(path,duration=1.8) {
    if(reduced.matches) return "";
    return `<g class="passing-form"><path d="M-6 -8h8l4 4v12H-6Z" fill="#f4d9b8"/><path d="M2 -8v4h4M-3 -1h6M-3 2h6M-3 5h4" stroke="#855f44" fill="none"/>
      <animateMotion path="${path}" dur="${duration}s" repeatCount="indefinite" /></g>`;
  }
  function link(start, end, vertical, moving, lit, label = "") {
    moving = moving && !p.workPaused && !p.intakePaused && !p.held;
    const [a, b] = start,
      [x, y] = end,
      mx = (a + x) / 2,
      my = (b + y) / 2;
    const d = vertical
      ? `M${a} ${b}C${a} ${my} ${x} ${my} ${x} ${y}`
      : `M${a} ${b}C${mx} ${b} ${mx} ${y} ${x} ${y}`;
    const dot =
      moving && !reduced.matches
        ? `<circle r="2.6" class="signal-dot"><animateMotion path="${d}" dur="1.35s" repeatCount="indefinite"/></circle>`
        : "";
    const text = label
      ? `<text x="${mx}" y="${my - 9}" text-anchor="middle">${label}</text>`
      : "";
    lines.push(
      `<g class="${moving ? "moving" : lit ? "lit" : ""}"><path class="wire" d="${d}"/><circle cx="${x}" cy="${y}" r="2"/>${moving && p.active ? documentPacket(d,1.52) : dot}${text}</g>`,
    );
  }
  // The top link represents the secretary's instructions and requests for
  // approval. Horizontal links carry the source documents between desks.
  const centre = (r) => r.x + r.w / 2;
  const active = desk[p.role];
  if (managerNode) {
    const manager = position(managerNode);
    link(
      [coordinator.x, coordinator.y + coordinator.h / 2],
      [manager.x + manager.w, manager.y + manager.h / 2],
      false, true, true,
    );
  }
  const secretary = [centre(coordinator), coordinator.y + coordinator.h];
  const employee = [centre(active), active.y + 4];
  link(p.active ? secretary : employee, p.active ? employee : secretary, true,
    !!managerNode || (p.active && p.role === 0), true);

  if (code === "A" && p.role !== 1) {
    // Route the handoff around the two idle portraits. No rules assignment is
    // implied by the order of the cards. The first and second audit differ.
    const [wen,,pay,audit] = desk;
    const fromWen = p.prechecking || p.awaitingInput;
    const correcting = p.rechecking && p.role === 0;
    const y = Math.min(...desk.map(r=>r.y)) - 8;
    const wire = (a,b) => {
      const start = centre(a), end = centre(b), d = Math.sign(end-start) * 13;
      return `M${start} ${a.y+12} Q${start} ${y} ${start+d} ${y} H${end-d} Q${end} ${y} ${end} ${b.y+12}`;
    };
    if (fromWen || correcting || p.inputConfirmed) {
      const path = correcting ? wire(audit,wen) : wire(wen,audit);
      const moving = (p.prechecking || correcting) && !p.intakePaused && !p.workPaused;
      lines.push(`<g class="${moving ? "moving" : "lit"}"><path class="wire" d="${path}"/>${moving ? documentPacket(path,2.1) : ""}</g>`);
    }
    if (p.inputConfirmed) {
      const left = [pay.x + pay.w*.87,pay.y + pay.h*.32];
      const right = [audit.x + audit.w*.13,audit.y + audit.h*.32];
      const toPay = p.role === 2;
      link(toPay ? right : left, toPay ? left : right, false, p.active, true, toPay ? "核算" : "复核");
    }
  } else {
    for (let i = 1; i < 4; i++) {
      const previous = desk[i - 1], next = desk[i];
      const a = [previous.x + previous.w * 0.87, previous.y + previous.h * 0.32];
      const b = [next.x + next.w * 0.13, next.y + next.h * 0.32];
      const label = i === 1 ? "名册" : i === 2 ? "规则" : "明细";
      link(a, b, false, p.active && i === p.role, !p.awaitingInput && i <= p.role, label);
    }
  }
  // Route the evidence line underneath the desks without crossing their content.
  if (!matchMedia("(max-width: 900px)").matches && byId("evidence").dataset.mode !== "manual") {
    const source = position(
      byId("sourceModal").open ? byId("sourceModal") : byId("evidence"),
    );
    const facing = [centre(active), active.y + active.h];
    const y = facing[1] + 14,
      x = source.x - 5;
    const path = `M${x} ${y}H${facing[0] + 12}Q${facing[0]} ${y} ${facing[0]} ${facing[1]}`;
    lines.push(
      `<g class="lit"><path class="wire" d="${path}"/><circle cx="${facing[0]}" cy="${facing[1]}" r="2"/>${p.active && !p.intakePaused && !p.workPaused ? documentPacket(path,2) : ""}</g>`,
    );
  }
  svg.innerHTML = lines.join("");
}
