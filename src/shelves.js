import { state } from './state.js';
import { el, duration, listeningProgress } from './utils.js';
import { icon } from './icons.js';
import { actions, artwork, button, bookCard, sectionHeading, heading, grid, empty } from './ui.js';
import { player, togglePlay } from './player.js';

export function recentBooks() {
  return Object.keys(state.library.progress)
    .sort((a, b) => state.library.progress[b].updatedAt - state.library.progress[a].updatedAt)
    .map((id) => state.books.get(id))
    .filter(Boolean);
}
function unfinished() {
  return recentBooks().filter((b) => !state.library.progress[b.id].completed);
}
function openCover(book) {
  const open = el('button', 'art-button');
  open.append(artwork(book));
  open.title = 'About ' + book.title;
  open.setAttribute('aria-label', open.title);
  open.onclick = () => actions.detail(book.id);
  return open;
}
export function sidebarBooks() {
  const target = document.querySelector('#recent');
  const items = state.library.saved
    .slice(-5)
    .reverse()
    .map((id) => state.books.get(id))
    .filter(Boolean);
  target.parentElement.hidden = !items.length;
  const rows = items.map((book) => {
    const row = el('button', 'side-book');
    row.title = book.title + ' · ' + book.author;
    const copy = el('span');
    copy.append(el('strong', '', book.title), el('small', '', book.author));
    row.append(artwork(book), copy);
    row.onclick = () => actions.detail(book.id);
    return row;
  });
  target.replaceChildren(...rows);
}
export function historyPage() {
  const page = el('div');
  page.append(heading('Listening history', 'Most recent first'));
  const books = recentBooks();
  if (!books.length)
    page.append(
      empty(
        'No listening history yet',
        'Start a book and your last chapter will appear here.',
        'history',
        () => actions.navigate('explore'),
        'Discover books',
      ),
    );
  else {
    const list = grid(books);
    list.classList.add('list-view', 'list-history');
    page.append(list);
  }
  return page;
}
function arrow(dir, label, action) {
  const node = el('button', 'icon-button shelf-nav');
  node.append(icon(dir));
  node.onclick = action;
  node.setAttribute('aria-label', label);
  node.title = label;
  return node;
}
const resize = new ResizeObserver((entries) => {
  for (const entry of entries) entry.target.onscroll?.();
});
export function resetShelves() {
  resize.disconnect();
}
export function shelf(title, items, showAll, style = '') {
  const section = el('section', 'shelf ' + style);
  const head = sectionHeading(title);
  const controls = el('div', 'shelf-controls');
  if (showAll) controls.append(button('See all', null, showAll, 'text-only'));
  const row = el('div', 'shelf-row');
  row.setAttribute('aria-label', title);
  const shift = (n) => {
    const size =
      row.firstElementChild.getBoundingClientRect().width +
      parseFloat(getComputedStyle(row).columnGap);
    const count = Math.round(row.clientWidth / size);
    row.scrollBy({
      left: n * size * count,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  const back = arrow('left', 'Previous · ' + title, () => shift(-1));
  const next = arrow('right', 'Next · ' + title, () => shift(1));
  controls.append(back, next);
  row.onscroll = () => {
    back.disabled = row.scrollLeft < 2;
    next.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 2;
    next.hidden = back.hidden = row.scrollWidth <= row.clientWidth + 2;
  };
  resize.observe(row);
  head.append(controls);
  items.forEach((item) => row.append(item));
  section.append(head, row);
  return section;
}
const genres = [
  'Mystery',
  'Adventure',
  'Science fiction',
  'Fantasy',
  'Horror',
  'Romance',
  'History',
  'Philosophy',
  'Poetry',
];
export function genreCards() {
  return genres.map((genre, i) => {
    const card = el('button', 'genre-card');
    card.style.setProperty('--col', (i % 3) * 50 + '%');
    card.style.setProperty('--row', Math.floor(i / 3) * 50 + '%');
    card.append(el('span', '', genre));
    card.onclick = () => actions.browse({ genre });
    return card;
  });
}
export function explorePage() {
  const page = el('div');
  page.append(heading('Discover'));
  const genres = el('section', 'genre-grid');
  genres.append(...genreCards());
  page.append(genres);
  const catalog = el('section');
  catalog.id = 'catalog-results';
  page.append(catalog);
  return page;
}
export function discoverPage() {
  const page = el('div', 'home');
  const hero = el('section', 'hero');
  hero.id = 'discovery-hero';
  hero.setAttribute('aria-label', 'Featured audiobook');
  const latest = unfinished();
  const primary = latest[0];
  if (primary) hero.dataset.book = primary.id;
  page.append(hero);
  const recent = latest.slice(1);
  if (recent.length)
    page.append(
      shelf('Jump back in', recent.map(bookCard), () => {
        state.libraryFilter = 'progress';
        state.librarySearch = '';
        actions.navigate('library');
      }),
    );
  const popular = el('section');
  popular.id = 'catalog-results';
  if (!recent.length) page.append(popular);
  page.append(shelf('Browse by genre', genreCards(), () => actions.navigate('explore'), 'genres'));
  if (recent.length) page.append(popular);
  const saved = state.library.saved
    .slice()
    .reverse()
    .filter((id) => !state.library.progress[id])
    .map((id) => state.books.get(id))
    .filter(Boolean);
  if (saved.length)
    page.append(
      shelf('Next on your shelf', saved.map(bookCard), () => {
        state.libraryFilter = 'all';
        state.librarySearch = '';
        actions.navigate('library');
      }),
    );
  return page;
}
export function updateHero() {
  const hero = document.querySelector('#discovery-hero');
  if (!hero) return;
  let books = unfinished();
  if (!books.length)
    books = state.results
      .map((id) => state.books.get(id))
      .filter(Boolean)
      .slice(0, 5);
  if (!books.length) books = state.library.saved.map((id) => state.books.get(id)).filter(Boolean);
  const copy = el('div', 'hero-copy');
  if (!books.length) {
    copy.append(
      el('h1', '', 'Explore the collection'),
      button('Browse genres', 'compass', () => actions.navigate('explore'), 'primary'),
    );
    hero.replaceChildren(copy);
    return;
  }
  const index = Math.max(
    0,
    books.findIndex((b) => b.id === hero.dataset.book),
  );
  const book = books[index];
  hero.dataset.book = book.id;
  const progress = state.library.progress[book.id];
  const continuing = progress && !progress.completed;
  const eyebrow = el('div', 'eyebrow');
  eyebrow.append(
    icon('wave'),
    document.createTextNode(continuing ? 'Continue listening' : 'Featured audiobook'),
  );
  const title = el('h1', book.title.length > 30 ? 'long' : '');
  const link = el('button', '', book.title);
  link.title = book.title;
  link.onclick = () => actions.detail(book.id);
  title.append(link);
  const author = el('button', 'hero-author', book.author);
  author.title = 'More by ' + book.author;
  author.onclick = () => actions.browse({ author: book.author });
  copy.append(eyebrow, title, author);
  const details = el('div', 'hero-details');
  if (continuing) {
    const track = book.tracks[progress.track];
    const chapter = el('span', 'hero-chapter', track?.title || 'Chapter ' + (progress.track + 1));
    chapter.title = chapter.textContent;
    details.append(chapter, el('span', 'hero-time'));
    const bar = el('div', 'progress-bar');
    bar.append(el('span'));
    copy.append(details, bar);
  } else {
    details.append(
      el('span', '', book.duration ? duration(book.duration, true) : book.language || 'LibriVox'),
    );
    if (book.sectionCount)
      details.append(
        el(
          'span',
          '',
          '·  ' + book.sectionCount + (book.sectionCount === 1 ? ' chapter' : ' chapters'),
        ),
      );
    copy.append(details);
  }
  const controls = el('div', 'hero-controls');
  const play = button(
    continuing ? 'Resume' : 'Listen now',
    'play',
    () => (player.book?.id === book.id ? togglePlay() : actions.play(book.id)),
    'primary',
  );
  play.dataset.playId = book.id;
  play.dataset.label = continuing ? 'Resume' : 'Listen now';
  controls.append(
    play,
    button(
      'Chapters',
      'chapters',
      () => (player.book?.id === book.id ? actions.showChapters() : actions.detail(book.id, true)),
      'glass',
    ),
  );
  copy.append(controls);
  hero.replaceChildren(openCover(book), copy);
  if (books.length > 1) {
    const nav = el('div', 'hero-nav');
    function change(n) {
      hero.dataset.book = books[(index + n + books.length) % books.length].id;
      updateHero();
    }
    nav.append(
      arrow('left', 'Previous book', () => change(-1)),
      arrow('right', 'Next book', () => change(1)),
    );
    hero.append(nav);
  }
  syncPlaying();
  updateProgress(book);
}
export function updateProgress(book, position, track) {
  if (!book) return;
  const saved = state.library.progress[book.id];
  const current = position === undefined ? saved : { position, track, completed: player.completed };
  if (!current) return;
  const { percent: pct, label } = listeningProgress(book, current);
  const hero = document.querySelector('#discovery-hero');
  if (hero?.dataset.book === book.id && hero.querySelector('.progress-bar')) {
    hero.querySelector('.progress-bar span').style.width = pct + '%';
    hero.querySelector('.hero-time').textContent = label;
  }
  document.querySelectorAll('.book-card[data-book-id]').forEach((card) => {
    if (card.dataset.bookId !== book.id) return;
    const bar = card.querySelector('.progress-bar span');
    if (bar) bar.style.width = pct + '%';
    const progress = card.querySelector('.progress-label');
    if (progress) progress.textContent = label;
  });
}
export function syncPlaying() {
  const playing = !document.querySelector('#audio').paused;
  document.querySelectorAll('[data-play-id]').forEach((btn) => {
    const active = playing && btn.dataset.playId === player.book?.id;
    const name = active ? 'pause' : 'play';
    if (!btn.querySelector('.' + name)) btn.querySelector('svg')?.replaceWith(icon(name));
    if (btn.dataset.label)
      btn.querySelector('span').textContent = active ? 'Pause' : btn.dataset.label;
    const title = (active ? 'Pause ' : 'Play ') + state.books.get(btn.dataset.playId)?.title;
    btn.setAttribute('aria-label', title);
    btn.title = title;
    btn.classList.toggle('is-playing', active);
  });
}
