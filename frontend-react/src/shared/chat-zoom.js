// Use the visible composer as the aperture. Clipping the full-size surface
// keeps glyphs and portraits proportional even on very narrow screens.
export function animateChat(dialog, source, closing = false) {
  if (!dialog.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = dialog.getBoundingClientRect();
  if (!box.width || !source.width) return;
  const x = Math.max(box.left, source.left), y = Math.max(box.top, source.top);
  const right = Math.min(box.right, source.right), bottom = Math.min(box.bottom, source.bottom);
  if (right <= x || bottom <= y) return;
  const clip = [y-box.top, box.right-right, box.bottom-bottom, x-box.left].map(n => n + "px").join(" ");
  const origin = (x+(right-x)/2-box.left) + "px " + (y+(bottom-y)/2-box.top) + "px";
  return dialog.animate([
    {opacity:.65, clipPath:"inset(" + clip + " round 18px)", transformOrigin:origin, transform:"scale(.92)"},
    {opacity:1, clipPath:"inset(0px 0px 0px 0px round 0px)", transformOrigin:origin, transform:"scale(1)"},
  ], {direction:closing ? "reverse" : "normal", duration:closing ? 240 : 390, easing:"cubic-bezier(.22,.78,.18,1)"});
}
