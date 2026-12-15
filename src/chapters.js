import { el, duration } from './utils.js';
import { icon } from './icons.js';
import { actions, artwork, sectionHeading, button } from './ui.js';
import { player, playBook, togglePlay } from './player.js';
const panel = document.querySelector('#chapters-panel');
const queue = document.querySelector('#queue-button');

export function chapterList(book) {
  const list = el('div', 'chapter-list');
  book.tracks.forEach((track, index) => {
    const current = player.book?.id === book.id && player.track === index;
    const row = el('button', 'chapter-row' + (current ? ' active' : ''));
    row.title = track.title;
    row.setAttribute('aria-current', current);
    const number = el('span', 'track-number');
    if (current) number.append(icon('wave'));
    else number.textContent = String(track.number ?? index + 1).padStart(2, '0');
    const name = el('span', 'track-name', track.title);
    if (track.readers.length) name.append(el('small', '', track.readers.join(', ')));
    row.append(number, name, el('span', 'track-duration', duration(track.duration)));
    row.onclick = () => (current ? togglePlay() : playBook(book.id, index));
    list.append(row);
  });
  return list;
}
export function revealChapter(list) {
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
  panel.replaceChildren(header, list);
  revealChapter(list);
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
  info.append(button('Book details', 'book', () => actions.detail(book.id), 'glass'));
  spotlight.append(artwork(book), info);
  const chapters = el('section', 'playing-chapters');
  const title = sectionHeading('Chapters', 'Track ' + (track + 1) + ' of ' + book.tracks.length);
  const list = chapterList(book);
  chapters.append(title, list);
  page.append(spotlight, chapters);
  requestAnimationFrame(() => revealChapter(list));
  return page;
}
