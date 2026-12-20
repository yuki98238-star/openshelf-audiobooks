// Mount only visible rows and a small overscan. Keep the focused item mounted
// while scrolling, so tabbing with a keyboard never falls back to the document.
const observed = new Map();
const resize = new ResizeObserver(schedule);
let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    for (const [node, draw] of observed) {
      if (node.isConnected) draw();
      else {
        resize.unobserve(node);
        observed.delete(node);
      }
    }
  });
}
document.addEventListener('scroll', schedule, { capture: true, passive: true });
window.addEventListener('resize', schedule);
export function windowList(node, items, make, chapters = false) {
  if (items.length < 100) {
    items.forEach((item, i) => node.append(make(item, i)));
    return;
  }
  const live = new Map();
  let layout;
  node.classList.add('windowed');
  function draw() {
    const scroller = chapters ? node : document.querySelector('#content');
    const list = chapters || node.matches('.list-view,.as-list .book-grid');
    const style = getComputedStyle(node);
    const columns = list ? 1 : parseInt(style.getPropertyValue('--cols'));
    const gap = list ? 0 : parseFloat(style.columnGap);
    const height = chapters
      ? 72
      : list
        ? 98
        : Math.ceil((node.clientWidth - gap * (columns - 1)) / columns) + 157;
    const rows = Math.ceil(items.length / columns);
    const offset = chapters
      ? node.scrollTop
      : scroller.getBoundingClientRect().top - node.getBoundingClientRect().top;
    const first = Math.max(0, Math.floor(offset / height) - 2) * columns;
    const end = Math.min(
      items.length,
      (Math.ceil((offset + scroller.clientHeight) / height) + 3) * columns,
    );
    const dimensions = [columns, rows, height].join('-');
    const resized = layout !== dimensions;
    if (resized) {
      layout = dimensions;
      node.style.gridTemplateColumns = 'repeat(' + columns + ',minmax(0,1fr))';
      node.style.gridTemplateRows = 'repeat(' + rows + ',' + height + 'px)';
    }
    for (const [i, child] of live) {
      if ((i < first || i >= end) && !child.contains(document.activeElement)) {
        child.remove();
        live.delete(i);
      }
    }
    let changed = false;
    for (let i = first; i < end; i++) {
      if (!live.has(i)) {
        const child = make(items[i], i);
        child.setAttribute('aria-posinset', i + 1);
        child.setAttribute('aria-setsize', items.length);
        const after = Array.from(live.keys())
          .filter((n) => n > i)
          .sort((a, b) => a - b)[0];
        node.insertBefore(child, live.get(after) || null);
        live.set(i, child);
        changed = true;
      }
    }
    if (!changed && !resized) return;
    for (const [i, child] of live) {
      child.style.gridRow = String(Math.floor(i / columns) + 1);
      child.style.gridColumn = String((i % columns) + 1);
    }
    if (changed) node.dispatchEvent(new Event('rows-mounted'));
  }
  node.addEventListener('focusin', schedule);
  observed.set(node, draw);
  resize.observe(node);
  schedule();
}
