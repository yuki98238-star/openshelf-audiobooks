import '@fontsource-variable/dm-sans';
import { native, call } from './ipc.js';
import { state, remember, saved } from './state.js';
import { el, duration } from './utils.js';
import { icon, hydrateIcons } from './icons.js';
import {
  actions,
  artwork,
  button,
  heading,
  sectionHeading,
  empty,
  skeleton,
  openModal,
  closeModal,
  clearCover,
  toast,
  report,
} from './ui.js';
import {
  searchPanel,
  search,
  renderResults,
  defaultQuery,
  cancelSearch,
  setupSearch,
} from './search.js';
import {
  libraryPage,
  downloadsPage,
  bookmarksPage,
  toggleSaved,
  beginDownload,
  refreshDownloads,
} from './library.js';
import {
  player,
  playBook,
  setupPlayer,
  restorePlayer,
  persistProgress,
  setPreferences,
  pause,
  togglePlay,
  syncMetadata,
} from './player.js';
import { setupWindow } from './window.js';
import {
  discoverPage,
  explorePage,
  historyPage,
  updateHero,
  sidebarBooks,
  syncPlaying,
  updateProgress,
  resetShelves,
} from './shelves.js';
import { chapterList, showChapters, nowPlaying } from './chapters.js';

const $ = (selector) => document.querySelector(selector);
const main = $('#content');
let detailRequest = 0;
const pages = {
  discover: discoverPage,
  explore: explorePage,
  library: libraryPage,
  history: historyPage,
  downloads: downloadsPage,
  bookmarks: bookmarksPage,
  settings: settingsPage,
  detail: detailPage,
  playing: nowPlaying,
};
const catalogRoutes = ['discover', 'search', 'explore'];
function toggleBook(id) {
  return player.book?.id === id ? togglePlay() : playBook(id);
}
Object.assign(actions, {
  navigate,
  render,
  detail: openBook,
  play: playBook,
  toggleBook,
  toggleSaved,
  updateCounts,
  syncPlaying,
  updateProgress,
  showChapters,
  browse: (filters) => navigate('search', { query: { ...defaultQuery(), ...filters } }),
  savedChanged: () => {
    sidebarBooks();
    if (['detail', 'library'].includes(state.route)) render();
    if (state.route === 'discover') {
      const prev = snapshot();
      render();
      if (prev.hero) {
        $('#discovery-hero').dataset.book = prev.hero;
        updateHero();
      }
      main.scrollTop = prev.scroll;
      document
        .querySelectorAll('.shelf-row')
        .forEach((n, i) => (n.scrollLeft = prev.shelfPositions[i] || 0));
    }
  },
  expand: () => (state.route === 'playing' ? travel('history') : navigate('playing')),
  catalogChanged: () => {
    updateHero();
    updateConnection();
  },
  playerChanged: () => {
    if (!$('#chapters-panel').hidden) showChapters(true);
    if (['playing', 'detail', 'history'].includes(state.route)) render();
    if (state.route === 'discover') {
      const hero = $('#discovery-hero');
      if (
        hero &&
        (player.completed ||
          hero.dataset.book !== player.book?.id ||
          !hero.querySelector('.progress-bar'))
      )
        render();
      else updateHero();
    }
    syncPlaying();
  },
  bookmarksChanged: () => {
    if (state.route === 'bookmarks') render();
  },
  preferencesChanged: () => {
    updateConnection();
    if (state.route === 'settings') render();
  },
});
function updateCounts() {
  $('#library-count').textContent = state.library.saved.length || '';
  $('#downloads-count').textContent =
    state.downloads.filter((d) => d.status === 'complete').length || '';
}
function updateConnection() {
  const offline = state.library.preferences.offline || !navigator.onLine;
  const failed = !!state.searchError;
  $('#connection').classList.toggle('offline', offline || failed);
  $('#connection-label').textContent = offline
    ? 'Offline mode'
    : failed
      ? 'Catalog unavailable'
      : 'Online';
  $('#connection svg')?.replaceWith(icon(offline || failed ? 'offline' : 'cloud'));
}
function snapshot() {
  return {
    route: state.route,
    id: state.selected,
    scroll: main.scrollTop,
    query: { ...state.query },
    results: state.results,
    hasMore: state.hasMore,
    searching: state.searching,
    searchError: state.searchError,
    cached: state.cached,
    source: state.source,
    shelfPositions: [...document.querySelectorAll('.shelf-row')].map((n) => n.scrollLeft),
    hero: $('#discovery-hero')?.dataset.book,
  };
}
function travel(direction) {
  const next = state[direction].pop();
  if (!next) return;
  state[direction === 'history' ? 'forward' : 'history'].push(snapshot());
  if (next.route === 'detail') openBook(next.id, false, next);
  else navigate(next.route, { restore: next });
}
function navigate(route, options = {}) {
  if (!state.initialized) return;
  const previous = options.restore;
  if (
    !previous &&
    (route !== state.route ||
      route === 'search' ||
      (options.id !== state.selected && route === 'detail'))
  ) {
    state.history.push(snapshot());
    if (state.history.length > 80) state.history.shift();
    state.forward = [];
  }
  const reusePopular =
    ['discover', 'explore'].includes(route) &&
    ['discover', 'explore'].includes(state.route) &&
    state.query.page === 0 &&
    state.query.sort === 'popular' &&
    state.results.length &&
    !state.searching;
  cancelSearch();
  showChapters(false);
  state.route = route;
  state.selected = options.id || previous?.id || null;
  const catalog = catalogRoutes.includes(route);
  if (previous) {
    for (const key of ['query', 'results', 'hasMore', 'searchError', 'cached', 'source'])
      state[key] = previous[key];
  } else if (catalog && !reusePopular) {
    state.query = options.query || defaultQuery();
    state.results = [];
    state.hasMore = false;
    state.searchError = null;
    state.cached = false;
    state.source = '';
  }
  $('#keyword-search').value = route === 'search' ? state.query.keyword : '';
  if (!options.defer) $('#keyword-search').blur();
  render();
  if (previous?.hero && $('#discovery-hero')) {
    $('#discovery-hero').dataset.book = previous.hero;
    updateHero();
  }
  if (previous)
    document
      .querySelectorAll('.shelf-row')
      .forEach((n, i) => (n.scrollLeft = previous.shelfPositions[i] || 0));
  main.scrollTop = previous?.scroll || 0;
  if (catalog && !options.defer && (previous ? previous.searching : !reusePopular)) search();
  if (route === 'downloads') refreshDownloads().catch(report);
  updateConnection();
}
function render() {
  const current = state.route;
  const active =
    current === 'detail' ? state.history.findLast((s) => s.route !== 'detail')?.route : current;
  document.querySelectorAll('[data-route]').forEach((node) => {
    const selected =
      node.dataset.route === active || (active === 'search' && node.dataset.route === 'explore');
    node.classList.toggle('active', selected);
    if (selected) node.setAttribute('aria-current', 'page');
    else node.removeAttribute('aria-current');
  });
  $('#navigate-back').disabled = !state.history.length;
  $('#navigate-forward').disabled = !state.forward.length;
  $('#expand-player').replaceChildren(icon(current === 'playing' ? 'collapse' : 'expand'));
  $('#expand-player').title = current === 'playing' ? 'Return to browsing' : 'Now playing';
  $('#expand-player').setAttribute('aria-label', $('#expand-player').title);
  main.dataset.route = current;
  resetShelves();
  if (!state.initialized) {
    main.replaceChildren(skeleton());
    return;
  }
  if (current === 'search') {
    const results = el('section');
    results.id = 'catalog-results';
    main.replaceChildren(heading('Search'), searchPanel(), results);
  } else main.replaceChildren(pages[current]());
  if (catalogRoutes.includes(current)) renderResults();
  if (current === 'discover') updateHero();
  updateCounts();
  syncPlaying();
}
async function openBook(id, chapters = false, restore = null) {
  const request = ++detailRequest;
  navigate('detail', { id, restore });
  try {
    const existing = state.books.get(id);
    if (!existing?.detailed) {
      const book = remember(await call('get_book', { id }));
      if (request !== detailRequest || state.route !== 'detail' || state.selected !== id) return;
      render();
      if (book.id === player.book?.id) syncMetadata();
    }
    if (chapters) {
      const list = $('#chapters');
      if (list)
        main.scrollTop += list.getBoundingClientRect().top - main.getBoundingClientRect().top - 16;
      const current = $('#chapters .active');
      if (current && current.getBoundingClientRect().bottom > main.getBoundingClientRect().bottom)
        current.scrollIntoView({ block: 'center' });
    }
  } catch (error) {
    if (request !== detailRequest || state.selected !== id) return;
    const notice = el('div', 'notice');
    notice.append(
      el('p', '', error.message),
      button('Try again', 'refresh', () => openBook(id)),
    );
    $('#chapter-area')?.replaceChildren(notice);
  }
}
function detailPage() {
  const page = el('div');
  const book = state.books.get(state.selected);
  if (!book) {
    page.append(
      empty(
        'This book is not in your library',
        'Search for this recording again to view its details.',
        'book',
        () => navigate('search'),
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
      () => toggleBook(book.id),
      'primary',
    ),
    button(
      saved(book.id) ? 'In your library' : 'Save to library',
      saved(book.id) ? 'check' : 'plus',
      () => toggleSaved(book.id),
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
    () => (job?.status === 'complete' ? navigate('downloads') : beginDownload(book.id)),
  );
  download.disabled = job && ['queued', 'downloading'].includes(job.status);
  controls.append(download);
  info.append(controls);
  header.append(info);
  page.append(header);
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
    chapterArea.append(chapterList(book));
  } else {
    const loading = el('div', 'notice');
    loading.append(el('p', '', 'Matching chapter titles and audio files to this edition…'));
    chapterArea.append(loading);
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
  if (book.description.length > 500) {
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
      await openBook(book.id);
      sidebarBooks();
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
        render();
        sidebarBooks();
        syncMetadata();
        toast('Your book details have been saved.');
      },
      'primary',
    ),
  );
  modal.append(footer);
}
function settingsPage() {
  const page = el('div', 'settings-layout');
  page.append(heading('Settings'));
  const playback = el('section', 'settings-section');
  playback.append(el('h2', '', 'Listening'));
  function row(title, description, control) {
    const node = el('div', 'settings-row'),
      copy = el('div');
    copy.append(el('h3', '', title), el('p', '', description));
    node.append(copy, control);
    return node;
  }
  function toggle(name) {
    const input = el('input', 'toggle');
    input.type = 'checkbox';
    input.checked = state.library.preferences[name];
    input.setAttribute(
      'aria-label',
      name === 'autoplay' ? 'Automatically play the next chapter' : 'Offline mode',
    );
    input.onchange = () => {
      const enabled = input.checked;
      setPreferences({ [name]: enabled })
        .then(() => {
          if (name === 'offline' && enabled && player.source === 'stream') pause();
        })
        .catch((error) => {
          input.checked = !enabled;
          report(error);
        });
    };
    return input;
  }
  playback.append(
    row('Autoplay', 'Automatically play the next chapter when one ends.', toggle('autoplay')),
  );
  const rate = el('select');
  rate.setAttribute('aria-label', 'Default playback speed');
  for (const value of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    const option = el('option', '', `${value}×${value === 1 ? ' · Original speed' : ''}`);
    option.value = value;
    rate.append(option);
  }
  rate.value = state.library.preferences.rate;
  rate.onchange = () => setPreferences({ rate: Number(rate.value) }).catch(report);
  playback.append(row('Playback speed', 'Playback speed applies to every recording.', rate));
  page.append(playback);
  const library = el('section', 'settings-section');
  library.append(el('h2', '', 'Your library'));
  library.append(
    row(
      'Offline mode',
      'Use cached titles and downloaded chapters. Active downloads pause while offline mode is enabled.',
      toggle('offline'),
    ),
  );
  library.append(row('Stored on this computer', state.storagePath, icon('library')));
  page.append(library);
  const about = el('section', 'settings-section');
  about.append(el('h2', '', 'About OpenShelf'));
  about.append(
    row(
      'OpenShelf Audiobooks',
      'Version 0.2.0. Audiobooks are read by LibriVox volunteers and hosted by Internet Archive.',
      icon('book'),
    ),
  );
  about.append(
    row(
      'Titles and artwork you can trust',
      'Published titles and recording versions are preserved. Artwork is taken from the matching source record. You can edit titles and covers on this device.',
      icon('check'),
    ),
  );
  about.append(
    row(
      'Keyboard shortcuts',
      'Space to play or pause · ← / → to skip 15s back or 30s forward · Ctrl / Cmd K to search',
      icon('list'),
    ),
  );
  about.append(
    row(
      'Open source typefaces',
      'DM Sans is bundled under the SIL Open Font License. Icons by Lucide.',
      icon('info'),
    ),
  );
  page.append(about);
  return page;
}
async function init() {
  hydrateIcons();
  if (navigator.platform.includes('Mac')) $('#global-search kbd').textContent = '⌘ K';
  setupPlayer();
  setupWindow(async () => {
    pause();
    await persistProgress();
  }, report);
  setupSearch();
  window.addEventListener('online', updateConnection);
  window.addEventListener('offline', updateConnection);
  document
    .querySelectorAll('[data-route]')
    .forEach((node) => (node.onclick = () => navigate(node.dataset.route)));
  $('#navigate-back').onclick = () => travel('history');
  $('#navigate-forward').onclick = () => travel('forward');
  $('#connection').onclick = () => navigate('settings');
  document.addEventListener('keydown', (event) => {
    if ($('#modal').open) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#keyword-search').focus();
      $('#keyword-search').select();
    } else if (event.key === 'Escape') {
      if (!$('#chapters-panel').hidden) showChapters(false);
      else if (state.route === 'playing') travel('history');
    } else if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      travel(event.key === 'ArrowLeft' ? 'history' : 'forward');
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (
      !$('#chapters-panel').hidden &&
      !event.target.closest('#chapters-panel,#player,#modal,.hero-controls')
    )
      showChapters(false);
  });
  render();
  try {
    const data = await call('bootstrap');
    state.library = data.library;
    state.downloads = data.downloads;
    state.storagePath = data.storagePath;
    Object.values(data.library.books).forEach(remember);
    state.initialized = true;
    restorePlayer();
    sidebarBooks();
    render();
    updateConnection();
    search();
  } catch (error) {
    main.replaceChildren(
      heading('OpenShelf'),
      empty(
        native ? 'Couldn’t open your library' : 'Desktop app required',
        error.message,
        'library',
        native ? () => location.reload() : null,
        'Try again',
      ),
    );
  }
  setInterval(() => {
    if (
      state.initialized &&
      state.downloads.some((d) => ['queued', 'downloading'].includes(d.status))
    )
      refreshDownloads().catch(report);
  }, 1500);
}
init();
