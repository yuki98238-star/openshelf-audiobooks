import { state, speedFor } from './state.js';
import { windowList } from './virtual.js';
import { queueSection } from './organization.js';
import { listeningProgress } from './utils.js';
import { chapterOffset } from './playback.js';
import { el, duration } from './utils.js';
import { icon } from './icons.js';
import { actions, artwork, sectionHeading, button } from './ui.js';
import { player, playBook, togglePlay } from './player.js';
const panel = document.querySelector('#chapters-panel');
const queue = document.querySelector('#queue-button');

export function chapterList(book) {
  const list = el('div', 'chapter-list');
  const job = state.downloads.find((d) => d.bookId === book.id);
  const saved = state.library.progress[book.id];
  const active = book.id === player.book?.id ? player.track : saved?.track;
  list.dataset.current = active ?? 0;
  list.dataset.book = book.id;
  windowList(
    list,
    book.tracks,
    (track, index) => {
      const saved = state.library.progress[book.id];
      const current = player.book?.id === book.id && player.track === index;
      const row = el('button', 'chapter-row' + (current ? ' active' : ''));
      row.title = [track.title, ...track.readers].join(' · ');
      row.dataset.index = index;
      const local = job?.chapters[index]?.complete;
      if (local) row.title += ' · Downloaded';
      row.setAttribute('aria-current', current);
      const number = el('span', 'track-number');
      if (current) number.append(icon('wave'));
      else number.textContent = String(track.number ?? index + 1).padStart(2, '0');
      const name = el('span', 'track-name', track.title);
      const voices = track.readers.length
        ? track.readers
        : book.readers.length === 1
          ? book.readers
          : [];
      if (voices.length) name.append(el('small', '', voices.join(', ')));
      const bar = el('span', 'track-progress');
      const percent =
        saved?.completed || index < saved?.track
          ? 100
          : index === saved?.track && track.duration
            ? Math.min(100, (saved.position / track.duration) * 100)
            : 0;
      bar.style.width = percent + '%';
      row.append(bar);
      if (local) number.append(icon('downloaded'));
      row.append(number, name, el('span', 'track-duration', duration(track.duration)));
      row.onclick = () => (current ? togglePlay() : playBook(book.id, index));
      return row;
    },
    true,
  );
  return list;
}
export function revealChapter(list) {
  if (list.classList.contains('windowed')) {
    list.scrollTop = Math.max(0, Number(list.dataset.current) - 2) * 72;
    return;
  }
  const active = list.querySelector('.chapter-row.active');
  if (active) {
    const preceding =
      active.previousElementSibling?.previousElementSibling || list.firstElementChild;
    list.scrollTop += preceding.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }
}
export function showChapters(open = panel.hidden) {
  panel.hidden = !open;
  queue.setAttribute('aria-expanded', open);
  queue.classList.toggle('active', open);
  if (!open || !player.book) {
    panel.replaceChildren();
    return;
  }
  const header = sectionHeading('Chapters', player.book.title);
  const close = el('button', 'icon-button');
  close.title = 'Close chapters';
  close.setAttribute('aria-label', close.title);
  close.append(icon('close'));
  close.onclick = () => showChapters(false);
  header.append(close);
  const list = chapterList(player.book);
  panel.replaceChildren(header, queueSection(), list);
  requestAnimationFrame(() => revealChapter(list));
}
export function nowPlaying() {
  const { book, track } = player;
  const page = el('div', 'listening');
  if (!book) return page;
  const spotlight = el('section', 'spotlight');
  const info = el('div', 'playing-info');
  const label = el('div', 'eyebrow');
  label.append(icon('wave'), document.createTextNode('Now playing'));
  info.append(label, el('h1', '', book.title), el('p', '', book.author));
  const chapter = book.tracks[track];
  info.append(el('div', 'focus-chapter', chapter.title));
  if (chapter.readers.length)
    info.append(el('small', 'focus-reader', 'Read by ' + chapter.readers.join(', ')));
  const saved = state.library.progress[book.id];
  info.append(
    el(
      'p',
      'focus-time',
      saved
        ? listeningProgress(book, saved, speedFor(book.id)).label
        : duration(book.duration, true),
    ),
  );
  info.append(button('Book details', 'book', () => actions.detail(book.id), 'glass'));
  spotlight.append(artwork(book), info);
  const chapters = el('section', 'playing-chapters');
  const title = sectionHeading('Chapters', 'Track ' + (track + 1) + ' of ' + book.tracks.length);
  const list = chapterList(book);
  chapters.append(title);
  if (book.tracks.length > 1 && book.tracks.every((t) => t.duration > 0))
    chapters.append(bookSeek(book, saved));
  chapters.append(queueSection(), list);
  page.append(spotlight, chapters);
  requestAnimationFrame(() => revealChapter(list));
  return page;
}

// A separate timeline avoids changing the meaning of the chapter slider.
function bookSeek(book, saved) {
  const label = el('label', 'book-seek');
  const caption = el('span', '', 'Whole book');
  const output = el('output');
  caption.append(output);
  const range = el('input');
  range.type = 'range';
  range.id = 'book-seek';
  range.min = 0;
  range.step = 1;
  range.max = book.tracks.reduce((sum, t) => sum + t.duration, 0);
  range.setAttribute('aria-label', 'Seek across chapters');
  const describe = () => {
    const point = chapterOffset(book.tracks, 0, Number(range.value));
    const time = duration(Number(range.value)) + ' / ' + duration(Number(range.max));
    output.textContent = 'Ch. ' + (point.index + 1) + ' · ' + time;
    range.setAttribute(
      'aria-valuetext',
      book.tracks[point.index].title + ' · ' + duration(point.position),
    );
    range.style.setProperty('--fill', (100 * Number(range.value)) / Number(range.max) + '%');
  };
  range.oninput = () => {
    range.dataset.scrubbing = 'true';
    describe();
  };
  range.onchange = () => {
    delete range.dataset.scrubbing;
    const point = chapterOffset(book.tracks, 0, Number(range.value));
    playBook(book.id, point.index, point.position, !document.querySelector('#audio').paused).then(
      () => {
        document.querySelector('#book-seek')?.focus({ preventScroll: true });
      },
    );
  };
  range.onpointercancel = () => {
    delete range.dataset.scrubbing;
  };
  range.value =
    book.tracks.slice(0, player.track).reduce((s, t) => s + t.duration, 0) +
    (player.pendingSeek ??
      (player.source ? document.querySelector('#audio').currentTime : (saved?.position ?? 0)));
  range.addEventListener('position', describe);
  describe();
  label.append(caption, range);
  return label;
}
