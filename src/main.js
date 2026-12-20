import { snapshot, travel, navigate, catalogRoutes } from './router.js';
import { settingsPage } from './settings.js';
import { bookmarksPage } from './notes.js';
import '@fontsource-variable/source-serif-4';
import { setupAppearance, applyAppearance } from './themes.js';
import { detailPage } from './detail.js';
import '@fontsource-variable/dm-sans';
import { native, call } from './ipc.js';
import { state, remember } from './state.js';
import { el } from './utils.js';
import { icon, hydrateIcons } from './icons.js';
import { actions, button, heading, empty, skeleton, report } from './ui.js';
import { searchPanel, search, renderResults, defaultQuery, setupSearch } from './search.js';
import {
  libraryPage,
  downloadsPage,
  chooseChapters,
  toggleSaved,
  refreshDownloads,
} from './library.js';
import {
  player,
  playBook,
  setupPlayer,
  restorePlayer,
  setFinished,
  settle,
  pause,
  togglePlay,
  syncMetadata,
  syncButtons,
  downloadsChanged,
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
import { showChapters, nowPlaying } from './chapters.js';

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

function toggleBook(id) {
  return player.book?.id === id ? togglePlay() : playBook(id);
}
Object.assign(actions, {
  navigate,
  updateConnection,
  render,
  detail: openBook,
  play: playBook,
  toggleBook,
  toggleSaved,
  chooseChapters,
  finishBook: (book) => setFinished(book, true),
  resetBook: (book) => setFinished(book, false),
  updateCounts,
  syncPlaying,
  syncButtons,
  downloadsChanged,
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
  refreshSidebar: sidebarBooks,
  preferencesChanged: (patch = {}) => {
    if (!('volume' in patch)) applyAppearance();
    if ('appearance' in patch) return;
    updateConnection();
    if ('offline' in patch) refreshDownloads().catch(report);
    if (state.route === 'settings' && !('volume' in patch)) {
      const focused = document.activeElement?.id;
      const scroll = main.scrollTop;
      render();
      main.scrollTop = scroll;
      if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    }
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
    if (!existing?.detailed || !existing.released) {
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
async function init() {
  hydrateIcons();
  setupAppearance();
  if (navigator.platform.includes('Mac')) $('#global-search kbd').textContent = '⌘ K';
  setupPlayer();
  setupWindow(async () => {
    pause();
    await settle();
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
    applyAppearance();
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
