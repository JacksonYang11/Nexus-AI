import { memo, useLayoutEffect, useState } from "react";
import "../styles/dot-number.css";

// Each mask describes one row, with the high bit at the left of the glyph.
const glyphs = {
  0: [4, 10, 17, 17, 17, 10, 4],
  1: [4, 12, 20, 4, 4, 4, 31],
  2: [14, 17, 1, 2, 4, 8, 31],
  3: [31, 2, 4, 2, 1, 17, 14],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 2, 4, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12],
  "—": [0, 0, 0, 31, 0, 0, 0],
};
const format = n => n === null ? "—" : n.toLocaleString("en-US");
const widthOf = c => c === "," ? 10 : 46;
const width = text => [...text].reduce((x, c) => x + widthOf(c) + 10, -10);

const Digit = memo(function Digit({ char, x }) {
  if (char === ",") return <g transform={"translate(" + x + ",0)"}>
    <circle cx="7" cy="53" r="2.3"/><circle cx="4" cy="62" r="2.3"/>
  </g>;
  return <g transform={"translate(" + x + ",0)"}>
    {glyphs[char].map((mask, row) => [16,8,4,2,1].map((bit, col) =>
      <circle key={col} cx={3 + col*10} cy={3 + row*10} r="2.58" opacity={mask & bit ? 1 : 0}/>
    ))}
  </g>;
});

export default memo(function DotNumber({ value }) {
  const n = typeof value === "string" && /^[\d,]+$/.test(value) ? Number(value.replaceAll(",", "")) : value;
  const target = Number.isSafeInteger(n) && n >= 0 ? n : null;
  const [current, display] = useState(target === null ? null : 0);

  useLayoutEffect(() => {
    if (target === null || target === 0) {
      display(target);
      return;
    }
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) {
      display(target);
      return;
    }
    // Elapsed time, not the number of integers, determines the duration.
    // Leave headroom for the last paint and the dot opacity transition.
    const duration = 720;
    const start = performance.now();
    let frame;
    function tick(now) {
      const t = Math.max(0, (now - start) / duration);
      if (t >= 1) return finish();
      display(Math.floor(target * t * (2 - t)));
      frame = requestAnimationFrame(tick);
    }
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(deadline);
      display(target);
    }
    display(0);
    frame = requestAnimationFrame(tick);
    const deadline = setTimeout(finish, 800);
    motion.addEventListener("change", finish);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(deadline);
      motion.removeEventListener("change", finish);
    };
  }, [target]);

  const label = format(target);
  const text = format(current);
  const span = width(label);
  let offset = (span - width(text)) / 2;
  return <span className="dot-number" role="img" aria-label={label} style={{ width:span/66 + "em" }}>
    <svg aria-hidden="true" viewBox={"0 0 " + span + " 66"} focusable="false">
      {[...text].map((char, index) => {
        const x = offset;
        offset += widthOf(char) + 10;
        return <Digit key={index} char={char} x={x}/>;
      })}
    </svg>
  </span>;
});
