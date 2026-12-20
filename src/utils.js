export function duration(seconds, long = false) {
  if (!Number.isFinite(seconds) || seconds <= 0) return long ? 'Duration unavailable' : '0:00';
  const s = Math.floor(seconds),
    h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60;
  if (long && seconds < 60) return 'Under 1 min';
  return long
    ? h
      ? `${h} hr ${m} min`
      : `${m} min`
    : h
      ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
      : `${m}:${String(s % 60).padStart(2, '0')}`;
}
export function bytes(value) {
  return value >= 1073741824
    ? `${(value / 1073741824).toFixed(1)} GB`
    : `${(value / 1048576).toFixed(1)} MB`;
}
export function progressPercent(book, progress) {
  if (!progress || !book?.tracks?.length) return 0;
  if (progress.completed) return 100;
  const total = book.tracks.reduce((sum, t) => sum + t.duration, 0);
  const played =
    book.tracks.slice(0, progress.track).reduce((sum, t) => sum + t.duration, 0) +
    progress.position;
  return Math.min(
    100,
    Math.max(0, total ? (played / total) * 100 : (progress.track / book.tracks.length) * 100),
  );
}
export function listeningProgress(book, progress, rate = 1) {
  const percent = progressPercent(book, progress);
  const total = book.tracks?.reduce((sum, t) => sum + t.duration, 0) || book.duration;
  const left = (total * (1 - percent / 100)) / rate;
  const amount = (percent > 0 && percent < 1 ? '<1' : Math.floor(percent)) + '%';
  const time = left > 0 ? ' · ' + duration(left, true) + ' left' : '';
  return { percent, label: progress.completed ? 'Finished' : amount + time };
}
export function bookmarkLabel(title, seconds) {
  const suffix = ' · ' + duration(seconds);
  const encoder = new TextEncoder();
  if (encoder.encode(title + suffix).length <= 200) return title + suffix;
  const space = 200 - encoder.encode('…' + suffix).length;
  const bytes = new Uint8Array(space);
  const { read } = encoder.encodeInto(title, bytes);
  return title.slice(0, read) + '…' + suffix;
}
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function debounce(fn, delay = 500) {
  let timer;
  const run = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
  run.cancel = () => clearTimeout(timer);
  return run;
}
export function initials(title) {
  return title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();
}
export function bookHue(id) {
  let hash = 0;
  for (const c of id) hash = ((hash << 5) - hash + c.charCodeAt(0)) | 0;
  return [221, 210, 214, 230, 201, 218][Math.abs(hash) % 6];
}
