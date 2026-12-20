// Position calculations use seconds of recorded audio. Sleep and resume use wall time.
export function autoRewind(seconds) {
  if (seconds < 30) return 0;
  return Math.min(15, 5 + Math.floor((seconds - 30) / 60));
}
export function sleepGain(remaining) {
  return Math.max(0, Math.min(1, remaining / 10));
}
// A "playing" event and a moving media clock do not guarantee that Web Audio
// received any samples. Only test for digital zero at startup or after a
// transport change. Once sound arrives, long dramatic pauses are legitimate.
export function outputMonitor() {
  let last, pending, heard;
  function reset() {
    last = pending = undefined;
    heard = false;
  }
  function check(position, context, samples, now = performance.now()) {
    if (
      last &&
      (now - last.time > 1000 || position < last.position || position - last.position > 1)
    )
      reset();
    const running = context.state === 'running' && context.currentTime !== last?.clock;
    last = { time: now, position, clock: context.currentTime };
    if (running && (heard || samples.some((value) => Number.isFinite(value) && value !== 0))) {
      heard = true;
      pending = undefined;
      return;
    }
    pending ??= { time: now, position };
    if (now - pending.time >= (running ? 6000 : 2500)) return pending.position;
  }
  return { check, reset };
}
export function chapterOffset(tracks, index, position) {
  while (position < 0 && index > 0 && tracks[index - 1].duration > 0) {
    position += tracks[--index].duration;
  }
  while (
    index < tracks.length - 1 &&
    tracks[index].duration > 0 &&
    position >= tracks[index].duration
  ) {
    position -= tracks[index++].duration;
  }
  return {
    index,
    position: Math.max(
      0,
      tracks[index].duration ? Math.min(position, tracks[index].duration) : position,
    ),
  };
}
export const defaultKeys = {
  toggle: 'Space',
  back: 'ArrowLeft',
  forward: 'ArrowRight',
  previous: 'Shift+ArrowLeft',
  next: 'Shift+ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  bookmark: 'KeyB',
};
export function keyFor(event) {
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    !/^(Space|Key[A-Z]|Arrow(Left|Right|Up|Down))$/.test(event.code)
  )
    return '';
  return (event.shiftKey ? 'Shift+' : '') + event.code;
}
export const rates = Array.from({ length: 51 }, (_, i) => (i + 10) / 20);
