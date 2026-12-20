import { state } from './state.js';
import { actions, report } from './ui.js';
import { cancelSearch, search, defaultQuery } from './search.js';
import { showChapters } from './chapters.js';
import { updateHero } from './shelves.js';
import { refreshDownloads } from './library.js';
const $ = (selector) => document.querySelector(selector);
const main = $('#content');
export const catalogRoutes = ['discover', 'search', 'explore'];
export function snapshot() {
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
export function travel(direction) {
  const next = state[direction].pop();
  if (!next) return;
  state[direction === 'history' ? 'forward' : 'history'].push(snapshot());
  if (next.route === 'detail') actions.detail(next.id, false, next);
  else navigate(next.route, { restore: next });
}
export function navigate(route, options = {}) {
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
  if (!options.defer) {
    $('#keyword-search').blur();
    main.focus({ preventScroll: true });
  }
  actions.render();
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
  actions.updateConnection();
}
