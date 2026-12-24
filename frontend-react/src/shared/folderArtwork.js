export const glyph = (path, css = "") =>
  `<svg class="intake-glyph ${css}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
export function folderArtwork() {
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
