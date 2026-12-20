// Position calculations use seconds of recorded audio. Sleep and resume use wall time.
export function autoRewind(seconds) {
  if (seconds < 30) return 0;
  return Math.min(15, 5 + Math.floor((seconds - 30) / 60));
}
export function sleepGain(remaining) {
  return Math.max(0, Math.min(1, remaining / 10));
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
