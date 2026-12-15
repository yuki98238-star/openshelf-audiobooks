import { state, saved } from './state.js';
import { call } from './ipc.js';
import { el, bytes, duration, progressPercent } from './utils.js';
import { icon } from './icons.js';
import {
  actions,
  artwork,
  grid,
  empty,
  button,
  heading,
  toast,
  confirmAction,
  report,
} from './ui.js';
export async function toggleSaved(id) {
  const next = !saved(id);
  await call('save_book', { id, saved: next });
  state.library.saved = state.library.saved.filter((value) => value !== id);
  if (next) state.library.saved.push(id);
  actions.updateCounts();
  actions.savedChanged();
  toast(next ? 'Added to your library.' : 'Removed from your saved library.');
}
export function libraryPage() {
  const page = el('div');
  page.append(heading('My books'));
  const toolbar = el('div', 'library-toolbar'),
    tabs = el('div', 'tabs');
  for (const [value, label] of [
    ['all', 'Saved'],
    ['unread', 'Not started'],
    ['progress', 'In progress'],
    ['finished', 'Finished'],
  ]) {
    const tab = el('button', `tab ${state.libraryFilter === value ? 'active' : ''}`, label);
    tab.onclick = () => {
      state.libraryFilter = value;
      actions.render();
    };
    tabs.append(tab);
  }
  toolbar.append(tabs);
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Filter your library';
  search.setAttribute('aria-label', 'Filter your library');
  search.value = state.librarySearch;
  search.oninput = () => {
    state.librarySearch = search.value;
    draw();
  };
  const tools = el('div', 'library-tools');
  const select = el('select', 'sort-select');
  select.setAttribute('aria-label', 'Sort my books');
  for (const [value, label] of [
    ['recent', 'Recent'],
    ['title', 'Title A–Z'],
    ['author', 'Author'],
    ['length', 'Longest'],
  ]) {
    const option = el('option', '', label);
    option.value = value;
    select.append(option);
  }
  select.value = state.librarySort;
  select.onchange = () => {
    state.librarySort = select.value;
    draw();
  };
  const view = el('button', 'icon-button');
  view.onclick = () => {
    state.view = state.view === 'grid' ? 'list' : 'grid';
    draw();
  };
  tools.append(search, select, view);
  toolbar.append(tools);
  page.append(toolbar);
  const list = el('div');
  page.append(list);
  function draw() {
    const ids = ['all', 'unread'].includes(state.libraryFilter)
      ? state.library.saved.slice().reverse()
      : Object.keys(state.library.progress);
    const books = ids
      .map((id) => state.books.get(id))
      .filter(Boolean)
      .filter((book) => {
        const progress = state.library.progress[book.id];
        return (
          (state.libraryFilter === 'all' ||
            (state.libraryFilter === 'unread'
              ? !progress
              : state.libraryFilter === 'finished'
                ? progress?.completed
                : progress && !progress.completed)) &&
          `${book.title} ${book.author}`.toLowerCase().includes(state.librarySearch.toLowerCase())
        );
      });
    books.sort((a, b) => {
      if (state.librarySort === 'title') return a.title.localeCompare(b.title);
      if (state.librarySort === 'author') return a.author.localeCompare(b.author);
      if (state.librarySort === 'length') return b.duration - a.duration;
      return (
        (state.library.progress[b.id]?.updatedAt || 0) -
        (state.library.progress[a.id]?.updatedAt || 0)
      );
    });
    view.title = state.view === 'grid' ? 'List view' : 'Grid view';
    view.setAttribute('aria-label', view.title);
    view.replaceChildren(icon(state.view === 'grid' ? 'rows' : 'grid'));
    list.classList.toggle('as-list', state.view === 'list');
    list.replaceChildren(
      books.length
        ? grid(books)
        : empty(
            state.librarySearch
              ? 'No matches on this shelf'
              : state.libraryFilter === 'finished'
                ? 'No finished books yet'
                : state.libraryFilter === 'unread'
                  ? 'No unstarted books'
                  : state.libraryFilter === 'progress'
                    ? 'No books in progress'
                    : 'No saved books yet',
            state.librarySearch
              ? 'Try another author or title.'
              : ['all', 'unread'].includes(state.libraryFilter)
                ? 'Use the plus on a cover to save it here.'
                : 'Your listening progress is saved automatically, even when you close the app.',
            'library',
            () => actions.navigate('discover'),
          ),
    );
    actions.syncPlaying();
  }
  draw();
  return page;
}
export async function beginDownload(id) {
  await call('start_download', { id });
  if (!saved(id)) {
    state.library.saved.push(id);
    actions.savedChanged();
  }
  await refreshDownloads();
  actions.updateCounts();
  toast('Download added. You can follow its progress in Downloads.');
  actions.render();
}
export async function refreshDownloads() {
  const jobs = await call('get_downloads');
  const changed = JSON.stringify(jobs) !== JSON.stringify(state.downloads);
  state.downloads = jobs;
  actions.updateCounts();
  if (changed && ['downloads', 'detail'].includes(state.route)) actions.render();
}
export function downloadsPage() {
  const page = el('div');
  const count = state.downloads.filter((d) => d.status === 'complete').length;
  page.append(
    heading(
      'Downloads',
      count +
        ' ready offline · ' +
        bytes(state.downloads.reduce((sum, d) => sum + d.received, 0)) +
        ' on this device',
    ),
  );
  if (!state.downloads.length) {
    page.append(
      empty(
        'No downloads yet',
        'Download a book from its details page. Chapters, artwork, and listening progress stay in your library.',
        'download',
        () => actions.navigate('discover'),
      ),
    );
    return page;
  }
  const list = el('div', 'download-list');
  for (const job of state.downloads) {
    const book = state.books.get(job.bookId);
    const row = el('article', 'download-row');
    if (book) {
      const open = el('button', 'art-button');
      open.title = book.title;
      open.append(artwork(book));
      open.onclick = () => actions.detail(job.bookId);
      row.append(open);
    }
    const info = el('div', 'download-info');
    info.append(el('h3', '', book?.title || job.title));
    info.append(
      el(
        'p',
        '',
        job.status === 'complete'
          ? [
              book?.author,
              job.totalTracks + ' ' + (job.totalTracks === 1 ? 'chapter' : 'chapters'),
              bytes(job.received),
            ]
              .filter(Boolean)
              .join(' · ')
          : `${job.finishedTracks} of ${job.totalTracks} chapters · ${bytes(job.received)}${job.total ? ` of ${bytes(job.total)}` : ''}`,
      ),
    );
    const bar = el('div', 'progress-bar'),
      fill = el('span');
    fill.style.width = `${job.status === 'complete' ? 100 : Math.min(100, job.total ? (job.received / job.total) * 100 : (job.finishedTracks / Math.max(1, job.totalTracks)) * 100)}%`;
    bar.append(fill);
    if (job.status !== 'complete') info.append(bar);
    if (job.error) info.append(el('div', 'download-error', job.error));
    row.append(info);
    const statuses = {
      queued: 'Queued',
      downloading: 'Downloading',
      paused: 'Paused',
      complete: 'Ready offline',
      error: 'Needs attention',
    };
    row.append(el('span', 'download-status', statuses[job.status] || job.status));
    const controls = el('div', 'download-actions');
    if (['downloading', 'queued'].includes(job.status)) {
      controls.append(
        button('Pause', 'pause', async () => {
          await call('cancel_download', { id: job.bookId });
          toast('Pausing download…');
        }),
      );
    } else {
      controls.append(
        button(
          job.status === 'complete' ? 'Listen' : 'Resume',
          job.status === 'complete' ? 'play' : 'download',
          () => (job.status === 'complete' ? actions.play(job.bookId) : beginDownload(job.bookId)),
          'secondary',
        ),
      );
      const remove = button('Remove', 'trash', () =>
        confirmAction(
          'Remove downloaded audio?',
          'This removes the audio files from this computer. Your saved book, bookmarks and listening progress are kept.',
          async () => {
            await call('delete_download', { id: job.bookId });
            await refreshDownloads();
            actions.render();
          },
        ),
      );
      remove.title = 'Remove download';
      remove.setAttribute('aria-label', remove.title);
      remove.className = 'icon-button';
      remove.querySelector('span').remove();
      controls.append(remove);
    }
    row.append(controls);
    list.append(row);
  }
  page.append(list);
  return page;
}
export function bookmarksPage() {
  const page = el('div');
  page.append(heading('Bookmarks', 'Saved passages, newest first'));
  if (!state.library.bookmarks.length) {
    page.append(
      empty(
        'Keep a moment for later',
        'Use the bookmark button in the player to save a passage, a thought, or a favorite chapter.',
        'bookmark',
        () => actions.navigate('discover'),
      ),
    );
    return page;
  }
  for (const mark of [...state.library.bookmarks].reverse()) {
    const book = state.books.get(mark.bookId),
      row = el('article', 'bookmark-row');
    row.append(book ? artwork(book) : icon('bookmark'));
    const info = el('div', 'bookmark-info');
    info.append(
      el('h3', '', mark.label),
      el('p', '', book ? `${book.title} · ${book.author}` : 'Saved audiobook'),
    );
    row.append(
      info,
      button(
        'Play from here',
        'play',
        () => actions.play(mark.bookId, mark.track, mark.position),
        'primary',
      ),
    );
    const remove = el('button', 'icon-button');
    remove.append(icon('trash'));
    remove.title = 'Remove bookmark';
    remove.setAttribute('aria-label', 'Remove bookmark');
    remove.onclick = async () => {
      try {
        await call('remove_bookmark', { id: mark.id });
        state.library.bookmarks = state.library.bookmarks.filter((b) => b.id !== mark.id);
        actions.render();
      } catch (error) {
        report(error);
      }
    };
    row.append(remove);
    page.append(row);
  }
  return page;
}
