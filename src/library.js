import { shelfEditor } from './organization.js';
import { openModal, closeModal } from './ui.js';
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
  const old = state.library.saved;
  state.library.saved = state.library.saved.filter((value) => value !== id);
  if (next) state.library.saved.push(id);
  actions.updateCounts();
  try {
    await call('save_book', { id, saved: next });
  } catch (error) {
    state.library.saved = old;
    actions.updateCounts();
    throw error;
  }
  if (next) state.library.addedAt[id] = Math.floor(Date.now() / 1000);
  else
    for (const shelf of state.library.shelves)
      shelf.books = shelf.books.filter((value) => value !== id);
  actions.updateCounts();
  actions.savedChanged();
  toast(next ? 'Added to your library.' : 'Removed from your saved library.');
}
export function libraryPage() {
  const page = el('div');
  const head = heading('Library');
  head.append(button('New shelf', 'plus', () => shelfEditor(), 'secondary'));
  page.append(head);
  const shelves = el('div', 'shelf-picker');
  const active = state.library.shelves.find((s) => s.id === state.shelfId);
  if (state.library.shelves.length) {
    for (const shelf of [{ id: '', name: 'All shelves' }, ...state.library.shelves]) {
      const tab = button(
        shelf.name,
        null,
        () => {
          state.shelfId = shelf.id;
          state.libraryFilter = 'all';
          actions.render();
        },
        'tab',
      );
      tab.classList.toggle('active', state.shelfId === shelf.id);
      tab.setAttribute('aria-pressed', state.shelfId === shelf.id);
      shelves.append(tab);
    }
    if (active)
      shelves.append(button('Edit shelf', 'edit', () => shelfEditor(null, active), 'text-only'));
    page.append(shelves);
  }
  const toolbar = el('div', 'library-toolbar'),
    tabs = el('div', 'tabs');
  for (const [value, label] of [
    ['all', 'Saved'],
    ['unread', 'Not started'],
    ['progress', 'In progress'],
    ['finished', 'Finished'],
    ['downloaded', 'Downloaded'],
  ]) {
    const tab = el('button', `tab ${state.libraryFilter === value ? 'active' : ''}`, label);
    tab.setAttribute('aria-pressed', state.libraryFilter === value);
    tab.onclick = () => {
      state.libraryFilter = value;
      actions.render();
    };
    tabs.append(tab);
  }
  toolbar.append(tabs);
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Books, voices, notes…';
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
    ['recent', 'Last played'],
    ['added', 'Date added'],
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
    const ids = active
      ? active.books
      : state.libraryFilter === 'downloaded'
        ? state.downloads.filter((d) => d.finishedTracks > 0).map((d) => d.bookId)
        : ['progress', 'finished'].includes(state.libraryFilter)
          ? Object.keys(state.library.progress)
          : state.library.saved.slice().reverse();
    const query = state.librarySearch.trim().toLocaleLowerCase();
    const passages = new Set(
      state.library.bookmarks
        .filter((m) => [m.label, m.note, ...m.tags].join(' ').toLocaleLowerCase().includes(query))
        .map((m) => m.bookId),
    );
    const books = ids
      .map((id) => state.books.get(id))
      .filter(Boolean)
      .filter((book) => {
        const progress = state.library.progress[book.id];
        const status = {
          all: true,
          unread: !progress,
          finished: progress?.completed,
          progress: progress && !progress.completed,
          downloaded: state.downloads.some((d) => d.bookId === book.id && d.finishedTracks > 0),
        };
        return (
          status[state.libraryFilter] &&
          (passages.has(book.id) ||
            [book.title, book.author, ...book.readers]
              .join(' ')
              .toLocaleLowerCase()
              .includes(query))
        );
      });
    books.sort((a, b) => {
      if (state.librarySort === 'added')
        return (state.library.addedAt[b.id] || 0) - (state.library.addedAt[a.id] || 0);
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
              : state.libraryFilter === 'downloaded'
                ? 'No downloads on this shelf'
                : active && !active.books.length
                  ? 'This shelf is empty'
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
                ? active
                  ? 'Open a book and choose Add to shelf.'
                  : 'Use the plus on a cover to save it here.'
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
export function chooseChapters(book) {
  const modal = openModal('Download chapters');
  const job = state.downloads.find((d) => d.bookId === book.id);
  const list = el('div', 'select-chapters');
  const selections = [];
  book.tracks.forEach((track, index) => {
    const label = el('label', 'check-label');
    const box = el('input');
    box.type = 'checkbox';
    box.disabled = !!job?.chapters[index]?.complete;
    box.checked = box.disabled;
    selections.push(box);
    label.append(
      box,
      document.createTextNode(
        track.title + ' · ' + (box.disabled ? 'Downloaded' : duration(track.duration)),
      ),
    );
    list.append(label);
  });
  const footer = el('div', 'modal-actions');
  footer.append(
    button(
      'Select all',
      null,
      () => {
        for (const box of selections) box.checked = true;
      },
      'text-only',
    ),
    button(
      'Download selected',
      'download',
      async () => {
        const selected = selections.flatMap((box, i) => (box.checked && !box.disabled ? [i] : []));
        if (!selected.length) throw new Error('Choose at least one available chapter.');
        await beginDownload(book.id, selected);
        closeModal();
      },
      'primary',
    ),
  );
  modal.append(list, footer);
}
export async function beginDownload(id, chapters = null) {
  await call('start_download', { id, chapters });
  if (!saved(id)) {
    state.library.saved.push(id);
    state.library.addedAt[id] = Math.floor(Date.now() / 1000);
    actions.savedChanged();
  }
  await refreshDownloads();
  actions.updateCounts();
  toast('Download added. You can follow its progress in Downloads.');
  actions.render();
}
export async function refreshDownloads() {
  const jobs = await call('get_downloads');
  const prev = state.downloads;
  state.downloads = jobs;
  actions.updateCounts();
  let structure = jobs.length !== prev.length;
  for (const job of jobs) {
    const old = prev.find((item) => item.bookId === job.bookId);
    const wasActive = ['downloading', 'queued'].includes(old?.status);
    if (
      old?.status !== job.status ||
      old?.finishedTracks !== job.finishedTracks ||
      old?.error !== job.error
    ) {
      structure = true;
      if (wasActive && ['complete', 'partial'].includes(job.status))
        toast(job.title + ' is ready offline.');
      if (job.error && old?.error !== job.error) toast(job.error, job.status === 'error');
    }
  }
  if (structure) actions.downloadsChanged();
  if (structure && ['downloads', 'detail'].includes(state.route)) {
    const open = [...document.querySelectorAll('.download-row details[open]')].map(
      (d) => d.closest('article').dataset.id,
    );
    const focus = document.activeElement?.closest('.download-row');
    const label = document.activeElement?.textContent;
    const scroll = document.querySelector('#chapter-area .chapter-list')?.scrollTop;
    actions.render();
    const list = document.querySelector('#chapter-area .chapter-list');
    if (list && scroll) list.scrollTop = scroll;
    for (const row of document.querySelectorAll('.download-row')) {
      if (open.includes(row.dataset.id) && row.querySelector('details'))
        row.querySelector('details').open = true;
      if (focus && focus.dataset.id === row.dataset.id)
        [...row.querySelectorAll('button')]
          .find((b) => b.textContent === label)
          ?.focus({ preventScroll: true });
    }
  } else if (state.route === 'downloads') {
    for (const row of document.querySelectorAll('.download-row')) {
      const job = jobs.find((j) => j.bookId === row.dataset.id);
      if (!job) continue;
      const fill = row.querySelector('.progress-bar span');
      if (fill && job.total)
        fill.style.width = Math.min(100, (job.received / job.total) * 100) + '%';
      for (const bar of row.querySelectorAll('progress')) {
        const status = job.chapters[bar.dataset.index];
        if (status) {
          bar.max = status.total || 1;
          bar.value = status.received;
        }
      }
      const stats = row.querySelector('.download-info p');
      if (job.status !== 'complete')
        stats.textContent =
          job.finishedTracks +
          ' of ' +
          job.totalTracks +
          ' chapters · ' +
          bytes(job.received) +
          (job.total ? ' of ' + bytes(job.total) : '');
    }
  }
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
    row.dataset.id = job.bookId;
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
    if (book && job.status !== 'complete') {
      const details = el('details', 'download-chapters');
      details.append(el('summary', '', 'Chapter progress'));
      for (const [index, status] of Object.entries(job.chapters)) {
        const label = el(
          'label',
          '',
          book.tracks[index]?.title || 'Chapter ' + (Number(index) + 1),
        );
        const progress = el('progress');
        progress.max = status.total || 1;
        progress.value = status.complete ? progress.max : status.received;
        progress.dataset.index = index;
        label.append(progress);
        details.append(label);
      }
      info.append(details);
    }
    if (job.error) info.append(el('div', 'download-error', job.error));
    row.append(info);
    const statuses = {
      queued: 'Queued',
      downloading: 'Downloading',
      paused: 'Paused',
      complete: 'Ready offline',
      partial: 'Partly downloaded',
      error: 'Needs attention',
    };
    row.append(el('span', 'download-status', statuses[job.status] || job.status));
    const controls = el('div', 'download-actions');
    if (['downloading', 'queued', 'paused', 'error'].includes(job.status)) {
      controls.append(
        button(
          'Cancel',
          null,
          () =>
            confirmAction(
              'Cancel this download?',
              'Incomplete files will be removed. Finished chapters stay available.',
              async () => {
                await call('cancel_download', { id: job.bookId });
                await refreshDownloads();
              },
              'Cancel download',
            ),
          'text-only',
        ),
      );
    }
    if (['downloading', 'queued'].includes(job.status)) {
      controls.append(
        button('Pause', 'pause', async () => {
          await call('pause_download', { id: job.bookId });
          await refreshDownloads();
        }),
      );
    } else {
      controls.append(
        button(
          job.status === 'complete'
            ? 'Listen'
            : job.status === 'partial'
              ? 'Get remaining'
              : 'Resume',
          job.status === 'complete' ? 'play' : 'download',
          () =>
            job.status === 'complete'
              ? actions.play(job.bookId)
              : beginDownload(job.bookId, job.status === 'partial' ? null : job.selected),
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
