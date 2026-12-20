import { windowList } from './virtual.js';
import { call, asset } from './ipc.js';
import { state, saved, speedFor } from './state.js';
import { el, bookHue, duration, listeningProgress } from './utils.js';
import { icon } from './icons.js';
export const actions = {};
export function toast(message, error = false) {
  const modal = document.querySelector('dialog[open] #modal-content');
  const node = el('div', `toast${error ? ' error' : ''}`, message);
  node.setAttribute('role', error ? 'alert' : 'status');
  (modal || document.querySelector('#toasts')).append(node);
  setTimeout(() => node.remove(), error ? 10000 : 4500);
}
export function report(error) {
  if (error?.code !== 'cancelled') toast(error?.message || String(error), true);
}
export function button(label, iconName, action, style = 'secondary') {
  const node = el('button', `button ${style}`);
  if (iconName) node.append(icon(iconName));
  node.append(el('span', '', label));
  node.type = 'button';
  node.onclick = async () => {
    if (node.disabled) return;
    node.disabled = true;
    try {
      await action?.();
    } catch (error) {
      report(error);
    } finally {
      node.disabled = false;
    }
  };
  return node;
}
const covers = new Map();
export function clearCover(id) {
  covers.delete(id);
}
export function artwork(book, extra = '') {
  const container = el('div', `cover ${extra}`);
  container.style.setProperty('--hue', bookHue(book.id));
  container.dataset.coverId = book.id;
  const fallback = el('div', 'cover-fallback');
  fallback.classList.toggle('long-title', book.title.length > 23);
  fallback.append(el('strong', '', book.title), el('span', '', book.author));
  container.append(fallback);
  container.setAttribute('aria-label', `${book.title} cover`);
  if (book.coverPath) {
    showCover(container, book.coverPath, book.coverSource, book.title, () =>
      requestCover(book, container),
    );
  } else requestCover(book, container);
  return container;
}
function requestCover(book, container) {
  if (!covers.has(book.id)) {
    covers.set(
      book.id,
      call('get_cover', { id: book.id })
        .then((cover) => {
          const current = state.books.get(book.id);
          if (current) {
            current.coverPath = cover.path;
            current.coverSource = cover.source;
          }
          const credit = document.querySelector('[data-credit]');
          if (credit?.dataset.credit === book.id && cover.path)
            credit.textContent = 'Artwork · ' + cover.source;
          return cover;
        })
        .catch(() => {
          covers.delete(book.id);
          return null;
        }),
    );
  }
  covers.get(book.id)?.then((cover) => {
    if (cover?.path) showCover(container, cover.path, cover.source, book.title);
  });
}
function showCover(container, path, source, title, retry) {
  if (container.dataset.path === path) return;
  container.dataset.path = path;
  const image = el('img');
  image.alt = `${title} — ${source || 'Source artwork'}`;
  image.decoding = 'auto';
  image.onload = () => {
    container.classList.add('has-art');
    const surface = container.closest('.detail-header,.spotlight');
    if (surface && !surface.querySelector('.ambient')) {
      const tint = image.cloneNode();
      tint.alt = '';
      tint.className = 'ambient';
      tint.setAttribute('aria-hidden', 'true');
      surface.prepend(tint);
    }
    if (container.closest('#player-art')) actions.coverReady?.();
  };
  image.onerror = () => {
    image.remove();
    container.classList.remove('has-art');
    delete container.dataset.path;
    retry?.();
  };
  image.src = asset(path);

  container.querySelectorAll('img').forEach((node) => node.remove());
  container.append(image);
}
export function bookCard(book) {
  const card = el('article', 'book-card');
  card.dataset.bookId = book.id;
  const wrap = el('div', 'book-cover-wrap');
  const open = el('button', 'book-cover-button');
  open.title = `About ${book.title}`;
  open.append(artwork(book));
  open.onclick = () => actions.detail(book.id);
  wrap.append(open);
  const play = el('button', 'book-hover-play');
  play.append(icon('play'));
  play.title = `Play ${book.title}`;
  play.setAttribute('aria-label', play.title);
  play.dataset.playId = book.id;
  play.onclick = () => actions.toggleBook(book.id);
  wrap.append(play);

  const save = el('button', 'save-quick icon-button');
  const refreshSave = () => {
    save.replaceChildren(icon(saved(book.id) ? 'saved' : 'add'));
    save.title = saved(book.id) ? 'Remove from My books' : 'Save to My books';
    save.setAttribute('aria-label', save.title + ' · ' + book.title);
    save.setAttribute('aria-pressed', saved(book.id));
  };
  refreshSave();
  save.onclick = async () => {
    save.disabled = true;
    try {
      await actions.toggleSaved(book.id);
      refreshSave();
    } catch (error) {
      report(error);
    } finally {
      save.disabled = false;
    }
  };
  wrap.append(save);
  card.append(wrap);
  const copy = el('div', 'card-copy');
  const title = el('button', 'title-button', book.title);
  title.title = book.title;
  title.onclick = () => actions.detail(book.id);
  const author = el('button', 'book-author', book.author);
  author.title = 'Find more by ' + book.author;
  author.onclick = () => actions.browse({ author: book.author });
  copy.append(title, author);
  const progress = state.library.progress[book.id];
  const downloaded = state.downloads.some(
    (job) => job.bookId === book.id && job.status === 'complete',
  );
  const meta = el('div', 'book-meta');
  if (downloaded) {
    const badge = el('span', 'saved-indicator');
    badge.title = 'Downloaded';
    badge.setAttribute('aria-label', badge.title);
    badge.append(icon('downloaded'));
    meta.append(badge);
  }
  if (progress) {
    const { percent, label } = listeningProgress(book, progress, speedFor(book.id));
    const bar = el('div', 'progress-bar'),
      fill = el('span');
    fill.style.width = percent + '%';
    bar.append(fill);
    copy.append(bar);
    meta.append(el('span', 'progress-label', label));
  } else if (book.duration) meta.append(el('span', '', duration(book.duration, true)));
  if (meta.childElementCount) copy.append(meta);
  card.append(copy);
  return card;
}
export function grid(books) {
  const node = el('div', 'book-grid');
  node.addEventListener('rows-mounted', () => actions.syncPlaying?.());
  windowList(node, books, bookCard);
  return node;
}
export function skeleton(count = 12) {
  const node = el('div', 'book-grid');
  node.setAttribute('aria-label', 'Loading audiobooks');
  for (let i = 0; i < count; i++) {
    const card = el('div', 'book-card');
    card.append(
      el('div', 'cover skeleton'),
      el('div', 'skeleton skeleton-line'),
      el('div', 'skeleton skeleton-line short'),
    );
    node.append(card);
  }
  return node;
}
export function empty(title, message, iconName = 'book', action, label = 'Explore audiobooks') {
  const node = el('section', 'empty-state');
  node.append(icon(iconName), el('h2', '', title), el('p', '', message));
  if (action) node.append(button(label, 'arrow', action, 'primary'));
  return node;
}
export function heading(title, subtitle, kicker) {
  const node = el('div', 'page-top'),
    copy = el('div');
  if (kicker) copy.append(el('div', 'eyebrow', kicker));
  copy.append(el('h1', '', title));
  if (subtitle) copy.append(el('p', '', subtitle));
  node.append(copy);
  return node;
}
export function sectionHeading(title, subtitle) {
  const node = el('div', 'section-heading'),
    copy = el('div');
  copy.append(el('h2', '', title));
  if (subtitle) copy.append(el('p', '', subtitle));
  node.append(copy);
  return node;
}
export function openModal(title) {
  const dialog = document.querySelector('#modal'),
    content = document.querySelector('#modal-content');
  content.replaceChildren();
  const header = el('div', 'modal-header');
  const name = el('h2', '', title);
  name.id = 'modal-title';
  header.append(name);
  const close = el('button', 'icon-button');
  close.append(icon('close'));
  close.setAttribute('aria-label', 'Close dialog');
  close.onclick = () => dialog.close();
  header.append(close);
  content.append(header);
  if (!dialog.open) dialog.showModal();
  return content;
}
export function closeModal() {
  document.querySelector('#modal').close();
}
export async function confirmAction(title, message, action, label = 'Remove download') {
  const content = openModal(title);
  content.append(el('p', '', message));
  const footer = el('div', 'modal-actions');
  footer.append(
    button('Cancel', null, closeModal),
    button(
      label,
      'trash',
      async () => {
        await action();
        closeModal();
      },
      'danger',
    ),
  );
  content.append(footer);
}
