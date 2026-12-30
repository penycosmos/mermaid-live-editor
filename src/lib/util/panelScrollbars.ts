// Keep the browser's native scrolling and Monaco's drag handling. Reveal the
// thumb on activity, but don't keep it visible just because the pane is hovered.
export function panelScrollbars(panel: HTMLElement) {
  let timer: number;
  let overTrack = false;
  const hide = () => {
    clearTimeout(timer);
    overTrack = false;
    panel.removeAttribute('data-scrolling');
  };
  const reveal = () => {
    clearTimeout(timer);
    panel.dataset.scrolling = overTrack ? 'track' : 'activity';
    if (!overTrack) timer = window.setTimeout(hide, 500);
  };
  const track = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
    const target = event.target;
    let over = !!target.closest('.scrollbar');
    if (target.matches('.overflow-auto, .cm-scroller')) {
      const bounds = target.getBoundingClientRect();
      over =
        event.clientX - bounds.left >= target.clientWidth ||
        event.clientY - bounds.top >= target.clientHeight;
    }
    if (over === overTrack) return;
    overTrack = over;
    if (over) reveal();
    else hide();
  };
  const controller = new AbortController();
  const { signal } = controller;
  panel.addEventListener('pointerenter', reveal, { signal });
  panel.addEventListener('pointermove', track, { capture: true, signal });
  panel.addEventListener('pointerup', track, { capture: true, signal });
  panel.addEventListener('pointerleave', hide, { signal });
  panel.addEventListener('scroll', reveal, { capture: true, signal });
  panel.addEventListener('wheel', reveal, { capture: true, passive: true, signal });
  panel.addEventListener('keydown', reveal, { capture: true, signal });
  return () => {
    controller.abort();
    hide();
  };
}
