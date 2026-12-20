import { state, remember, saved, speedFor } from './state.js';
import { el, duration, listeningProgress } from './utils.js';
import { call } from './ipc.js';
import { icon } from './icons.js';
import {
  actions,
  artwork,
  button,
  empty,
  sectionHeading,
  openModal,
  closeModal,
  clearCover,
  toast,
  confirmAction,
} from './ui.js';
import { beginDownload } from './library.js';
import { syncMetadata } from './player.js';
import { chapterList } from './chapters.js';
import { shelfEditor, queueButton } from './organization.js';

function editionText(book) {
  const version = book.sourceTitle.match(/version\s+\d+/i)?.[0];
  const readers = book.readers;
  const kind = /dramatic/i.test(book.sourceTitle)
    ? 'Dramatic reading'
    : readers.length > 1
      ? 'Multiple readers'
      : readers[0]
        ? 'Solo · ' + readers[0]
        : book.sourceTitle;
  return [version, kind, book.duration ? duration(book.duration, true) : null]
    .filter(Boolean)
    .join(' · ');
}
function editionBar(book) {
  const row = el('div', 'editions');
  const draw = (books) => {
    row.replaceChildren();
    if (!books.length) {
      row.append(el('p', '', 'No other matching editions found.'));
      return;
    }
    row.append(el('strong', '', 'Recordings'));
    for (const other of [book, ...books]) {
      const pill = button(
        editionText(other),
        other.id === book.id ? 'check' : 'voice',
        () => actions.detail(other.id),
        'tab',
      );
      pill.title = other.title + ' · ' + other.author + ' · ' + other.readers.join(', ');
      if (other.id === book.id) {
        pill.setAttribute('aria-current', 'true');
        pill.classList.add('active');
      }
      row.append(pill);
    }
  };
  const local = [...state.books.values()].filter(
    (b) =>
      b.id !== book.id &&
      (b.archiveId || b.tracks.length) &&
      b.author === book.author &&
      b.title
        .replace(/\s*\((version \d+(?:, dramatic reading)?|dramatic reading)\)/i, '')
        .trim() ===
        book.title
          .replace(/\s*\((version \d+(?:, dramatic reading)?|dramatic reading)\)/i, '')
          .trim(),
  );
  if (state.editions.has(book.id)) draw(state.editions.get(book.id));
  else {
    if (local.length) draw(local);
    row.append(
      button(
        'Compare editions',
        'voice',
        async () => {
          const loading = el('span', 'skeleton edition-loading', 'Finding recordings…');
          row.append(loading);
          try {
            const books = await call('get_editions', { id: book.id });
            books.forEach(remember);
            state.editions.set(book.id, books);
            draw(books);
          } finally {
            loading.remove();
          }
        },
        'text-only',
      ),
    );
  }
  return row;
}
export function detailPage() {
  const page = el('div');
  const book = state.books.get(state.selected);
  if (!book) {
    page.append(
      empty(
        'This book is not in your library',
        'Search for this recording again to view its details.',
        'book',
        () => actions.navigate('search'),
        'Search audiobooks',
      ),
    );
    return page;
  }
  const header = el('section', 'detail-header');
  header.append(artwork(book));
  const info = el('div', 'detail-text');
  info.append(
    el('div', 'eyebrow', 'LibriVox audiobook'),
    el('h1', '', book.title),
    el('p', 'detail-author', book.author),
  );
  info.append(
    el(
      'p',
      'detail-reader',
      book.readers.length
        ? `Read by ${book.readers.slice(0, 4).join(', ')}${book.readers.length > 4 ? ` and ${book.readers.length - 4} more voices` : ''}`
        : 'Read by LibriVox volunteers',
    ),
  );
  const meta = el('div', 'detail-meta');
  for (const [symbol, value] of [
    ['clock', book.duration ? duration(book.duration, true) : 'Duration unavailable'],
    ['headphones', book.language || 'Language not listed'],
    ['list', `${book.sectionCount || '—'} chapters`],
    ...(book.released ? [['calendar', book.released.slice(0, 10)]] : []),
  ]) {
    const item = el('span');
    item.append(icon(symbol), document.createTextNode(value));
    meta.append(item);
  }
  info.append(meta);
  const controls = el('div', 'detail-actions'),
    progress = state.library.progress[book.id];
  controls.append(
    button(
      progress && !progress.completed ? 'Resume' : 'Play',
      'play',
      () => actions.toggleBook(book.id),
      'primary',
    ),
    button(
      saved(book.id) ? 'In your library' : 'Save to library',
      saved(book.id) ? 'check' : 'plus',
      () => actions.toggleSaved(book.id),
    ),
  );
  controls.firstElementChild.dataset.playId = book.id;
  controls.firstElementChild.dataset.label = progress && !progress.completed ? 'Resume' : 'Play';
  const job = state.downloads.find((d) => d.bookId === book.id);
  const download = button(
    job?.status === 'complete'
      ? 'Downloaded'
      : job && ['queued', 'downloading'].includes(job.status)
        ? 'Downloading…'
        : 'Download',
    'download',
    () => (job?.status === 'complete' ? actions.navigate('downloads') : beginDownload(book.id)),
  );
  download.disabled = job && ['queued', 'downloading'].includes(job.status);
  controls.append(download, queueButton(book));
  const tools = el('div', 'detail-tools');
  const shelfNames = state.library.shelves
    .filter((s) => s.books.includes(book.id))
    .map((s) => s.name);
  tools.append(
    button(
      shelfNames.length ? shelfNames.join(' · ') : 'Add to shelf',
      'shelf',
      () => shelfEditor(book),
      'text-only',
    ),
  );
  if (book.detailed) {
    if (!progress?.completed)
      tools.append(
        button('Mark as finished', 'check', () => actions.finishBook(book), 'text-only'),
      );
    if (progress)
      tools.append(
        button(
          'Reset progress',
          'reset',
          () =>
            confirmAction(
              'Reset listening progress?',
              'Your bookmarks, notes and downloaded files will stay on this device.',
              () => actions.resetBook(book),
              'Reset progress',
            ),
          'text-only',
        ),
      );
  }
  info.append(controls, tools);
  if (progress)
    info.append(
      el('p', 'detail-progress', listeningProgress(book, progress, speedFor(book.id)).label),
    );

  header.append(info);
  page.append(header, editionBar(book));
  const layout = el('div', 'detail-content'),
    left = el('section');
  left.id = 'chapters';
  left.append(
    sectionHeading(
      'Chapters',
      book.detailed ? `${book.tracks.length} tracks` : 'Loading the recording’s chapter list…',
    ),
  );
  const chapterArea = el('div');
  chapterArea.id = 'chapter-area';
  if (book.detailed) {
    const head = left.querySelector('.section-heading');
    if (!job || !['complete', 'queued', 'downloading'].includes(job.status))
      head.append(
        button('Select chapters', 'download', () => actions.chooseChapters(book), 'text-only'),
      );
    chapterArea.append(chapterList(book));
  } else {
    const loading = el('div', 'notice');
    loading.append(el('p', '', 'Matching chapter titles and audio files to this edition…'));
    chapterArea.append(loading);
    for (let i = 0; i < 4; i++) chapterArea.append(el('div', 'skeleton chapter-placeholder'));
  }
  left.append(chapterArea);
  layout.append(left);
  const aside = el('aside', 'detail-sidebar');
  aside.append(el('h3', '', 'About the book'));
  const description = el(
    'p',
    'description clamped',
    book.description || 'A description has not been supplied for this recording.',
  );
  aside.append(description);
  if (book.description.length > 240) {
    const more = button(
      'Read more',
      null,
      () => {
        description.classList.toggle('clamped');
        more.querySelector('span').textContent = description.classList.contains('clamped')
          ? 'Read more'
          : 'Show less';
      },
      'text-only',
    );
    aside.append(more);
  }
  const genres = el('div', 'genre-list');
  book.genres.slice(0, 5).forEach((genre) => genres.append(el('span', 'genre-tag', genre)));
  aside.append(genres);
  const source = el('section', 'source-block');
  const credit = el('p', '', 'Artwork · ' + (book.coverPath ? book.coverSource : 'Designed cover'));
  credit.dataset.credit = book.id;
  source.append(el('h3', '', 'This recording'), el('p', '', book.sourceTitle), credit);
  const edit = el('button', 'text-button');
  edit.append(icon('edit'), document.createTextNode('Edit title & cover'));
  edit.onclick = () => editBook(book);
  source.append(edit);
  const provenance = el('p', 'source-address', book.sourceUrl);
  provenance.title = book.sourceUrl;
  source.append(provenance);
  aside.append(source);
  layout.append(aside);
  page.append(layout);
  return page;
}
function editBook(book) {
  const modal = openModal('Edit title and cover');
  modal.append(
    el(
      'p',
      '',
      'Correct the display title or add matching artwork. Your edits stay on this device. The source record is preserved.',
    ),
  );
  const titleLabel = el('label', 'field', 'Book title'),
    title = el('input');
  title.value = book.title;
  title.maxLength = 500;
  titleLabel.append(title);
  const authorLabel = el('label', 'field', 'Author'),
    author = el('input');
  author.value = book.author;
  author.maxLength = 500;
  authorLabel.append(author);
  modal.append(titleLabel, authorLabel);
  const upload = el('label', 'button secondary upload-button');
  upload.append(icon('book'), document.createTextNode('Choose cover image'));
  const file = el('input');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png,image/webp';
  upload.append(file);
  modal.append(upload);
  const selected = el('p', '');
  file.onchange = () => (selected.textContent = file.files[0]?.name || '');
  modal.append(selected);
  const footer = el('div', 'modal-actions');
  footer.append(
    button('Restore source', 'refresh', async () => {
      remember(await call('edit_book', { id: book.id, title: '', author: '', reset: true }));
      clearCover(book.id);
      closeModal();
      await actions.detail(book.id);
      actions.refreshSidebar();
      syncMetadata();
      toast('Source metadata restored.');
    }),
    button(
      'Save changes',
      'check',
      async () => {
        const image = file.files[0];
        if (image && image.size > 12 * 1024 * 1024)
          throw new Error('Choose an image smaller than 12 MB.');
        remember(
          await call('edit_book', {
            id: book.id,
            title: title.value,
            author: author.value,
            reset: false,
          }),
        );
        if (image) {
          remember(
            await call('set_cover', {
              id: book.id,
              bytes: Array.from(new Uint8Array(await image.arrayBuffer())),
            }),
          );
          clearCover(book.id);
        }
        closeModal();
        actions.render();
        actions.refreshSidebar();
        syncMetadata();
        toast('Your book details have been saved.');
      },
      'primary',
    ),
  );
  modal.append(footer);
}
