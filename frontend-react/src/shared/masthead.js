// Trace the final lettering itself. Each hole, dot and outer edge has its own
// pen-down interval; between contours the cursor travels without leaving ink.
export function traceWordmark(svg) {
  const ns = 'http://www.w3.org/2000/svg';
  function element(parent, tag, attributes = {}) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  }

  const overlay = element(svg, 'g', {class: 'trace-layer', fill: 'none'});
  const cursorLayer = element(overlay, 'g');
  const clamp = t => Math.max(0, Math.min(1, t));
  const fillTime = 225;
  const words = Array.from(svg.querySelectorAll('.word'), (word, index) => {
    const letters = [];
    const runs = [];
    let inkLength = 0;
    const tint = index ? '#e1cdeb' : '#c9dfc4';
    for (const face of word.children) {
      face.style.fillOpacity = '0';
      const edge = element(overlay, 'g', {
        stroke: tint, 'stroke-width': '.94', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      });
      for (const contour of face.getAttribute('d').match(/M[^M]+/g)) {
        const path = element(edge, 'path', {
          d: contour, pathLength: '1', 'stroke-dasharray': '1 1', 'stroke-dashoffset': '1',
          visibility: 'hidden'
        });
        const length = path.getTotalLength();
        if (!length) continue;
        const start = path.getPointAtLength(0), end = path.getPointAtLength(length);
        const last = runs[runs.length - 1];
        const lift = last ? Math.min(34, 8 + Math.hypot(start.x-last.end.x, start.y-last.end.y)*.4) : 0;
        inkLength += lift;
        runs.push({path, length, start, end, at: inkLength, lift, done: false});
        inkLength += length;
      }
      letters.push({face, edge, at: inkLength, filled: false});
    }
    const pen = element(cursorLayer, 'g', {opacity: '0'});
    element(pen, 'path', {
      d: 'M0 0L4.1 13.9 7.1 9.4 11.8 8.5Z',
      fill: tint, stroke: '#242529', 'stroke-width': '.8', 'stroke-linejoin': 'round'
    });
    return {runs, letters, pen, inkLength, delay: index ? 305 : 100, duration: index ? 1900 : 1840};
  });
  overlay.append(cursorLayer);

  let raf = 0;
  const origin = performance.now();
  function frame(now) {
    const elapsed = now - origin;
    for (const {runs, letters, pen, inkLength, delay, duration} of words) {
      const age = elapsed-delay;
      if (age < 0) continue;
      const distance = clamp(age/duration)*inkLength;
      let tip = runs[runs.length-1].end;
      for (let i=0; i<runs.length; i++) {
        const run = runs[i];
        if (run.done) continue;
        const local = distance-run.at;
        if (local < 0) {
          const previous = runs[i-1].end, t = clamp(1+local/run.lift);
          tip = {x: previous.x+(run.start.x-previous.x)*t, y: previous.y+(run.start.y-previous.y)*t};
          break;
        }
        run.path.setAttribute('visibility','visible');
        run.path.setAttribute('stroke-dashoffset', String(1-clamp(local/run.length)));
        if (local < run.length) {
          tip = run.path.getPointAtLength(local);
          break;
        }
        run.done = true;
      }
      for (const letter of letters) {
        if (letter.filled || distance < letter.at) continue;
        const t=clamp((age-duration*letter.at/inkLength)/fillTime);
        const fill=t*t*(3-2*t);
        letter.face.style.fillOpacity=String(fill);
        letter.edge.setAttribute('opacity',String(1-fill));
        letter.filled=t===1;
      }
      pen.setAttribute('transform', 'translate('+tip.x+' '+tip.y+')');
      pen.setAttribute('opacity', String(Math.min(clamp(age/65),clamp(1-(age-duration)/150))));
    }
    if (words.some(w=>elapsed<w.delay+w.duration+fillTime)) raf=requestAnimationFrame(frame);
  }
  raf=requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    overlay.remove();
    for (const word of words) for (const letter of word.letters) letter.face.style.removeProperty('fill-opacity');
  };
}
