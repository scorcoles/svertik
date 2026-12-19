/**
 * Play's buttons are their icon alone, over any scene: what is behind it, turned to black or white, whichever it is far
 * from (a blend mode such as difference vanishes over mid tones). Gives the button its icon as the mask to cut that with
 * (`--icon`), and again whenever the icon changes.
 */
export function iconMask(button: HTMLElement) {
  const write = () => {
    const svg = button.querySelector('svg');
    if (!svg) return;
    const copy = svg.cloneNode(true) as SVGElement, look = getComputedStyle(svg);
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    for (const name of ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']) copy.style.setProperty(name, look.getPropertyValue(name));
    copy.style.color = '#000';
    const mask = `url("data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}")`;
    if (button.style.getPropertyValue('--icon') !== mask) button.style.setProperty('--icon', mask);
  };
  write();
  const watch = new MutationObserver(write);
  watch.observe(button, { subtree: true, childList: true, attributes: true, attributeFilter: ['d'] });
  return { destroy: () => watch.disconnect() };
}
