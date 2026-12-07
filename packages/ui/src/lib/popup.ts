/**
 * Places a help popup under what it explains (its parent), inside the window: moved left when it would go past
 * the right edge, above when it would go past the bottom. It is fixed to the window, so no panel clips it.
 */
export function placePopup(node: HTMLElement) {
  const margin = 8;
  const place = () => {
    const anchor = node.parentElement?.getBoundingClientRect();
    if (!anchor) return;
    const { width, height } = node.getBoundingClientRect();
    const left = Math.max(margin, Math.min(anchor.left - 4, window.innerWidth - width - margin));
    const below = anchor.bottom + 6;
    const top = below + height + margin > window.innerHeight && anchor.top - 6 - height >= margin ? anchor.top - 6 - height : below;
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
  };
  place();
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
  return { destroy() { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); } };
}
