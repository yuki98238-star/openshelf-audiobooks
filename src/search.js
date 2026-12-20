import { state, remember } from './state.js';
import { call } from './ipc.js';
import { el, debounce } from './utils.js';
import { icon } from './icons.js';
import { actions, button, bookCard, empty, grid, skeleton, sectionHeading } from './ui.js';
import { shelf, syncPlaying } from './shelves.js';

let generation = 0;
export const defaultQuery = () => ({
  title: '',
  author: '',
  genre: '',
  keyword: '',
  narrator: '',
  language: '',
  page: 0,
  sort: 'popular',
});
const input = document.querySelector('#keyword-search');
export const delayedSearch = debounce(() => search(false), 500);
export function cancelSearch() {
  delayedSearch.cancel();
  generation++;
  state.searching = false;
}
function queueSearch() {
  cancelSearch();
  state.searching = true;
  state.searchError = null;
  state.query.page = 0;
  renderResults();
  delayedSearch();
}
export function setupSearch() {
  input.oninput = () => {
    if (!state.initialized) return;
    if (state.route !== 'search')
      actions.navigate('search', {
        query: { ...defaultQuery(), keyword: input.value },
        defer: true,
      });
    else state.query.keyword = input.value;
    queueSearch();
  };
  document.querySelector('#global-search').onsubmit = (event) => {
    event.preventDefault();
    delayedSearch.cancel();
    if (state.route === 'search') search();
    else actions.browse({ keyword: input.value });
  };
  document.querySelector('#advanced').onclick = () => {
    if (state.route !== 'search') actions.browse({ keyword: input.value });
    document.querySelector('[name="title"]')?.focus();
  };
}
export function searchPanel() {
  const panel = el('form', 'search-panel');
  for (const [key, label, example] of [
    ['title', 'Title', 'Book title'],
    ['author', 'Author', 'Author name'],
    ['genre', 'Genre', 'Genre'],
    ['narrator', 'Narrator', 'Reader name'],
    ['language', 'Language', 'Language'],
  ]) {
    const field = el('label', 'field', label);
    const input = el('input');
    input.name = key;
    input.value = state.query[key];
    input.maxLength = 300;
    input.placeholder = example;
    input.oninput = () => {
      state.query[key] = input.value;
      queueSearch();
    };
    field.append(input);
    panel.append(field);
  }
  panel.append(button('Clear all', null, () => actions.browse({}), 'text-only'));
  const submit = el('button', 'button secondary', 'Search');
  submit.type = 'submit';
  panel.append(submit);
  panel.onsubmit = (e) => {
    e.preventDefault();
    delayedSearch.cancel();
    search();
  };
  return panel;
}
export async function search(more = false) {
  const current = ++generation;
  const query = { ...state.query, page: more ? state.query.page + 1 : 0 };
  state.searching = true;
  if (!more) {
    state.results = [];
    state.hasMore = false;
    state.query.page = 0;
  }
  state.searchError = null;
  renderResults();
  try {
    const data = await call('search_catalog', { query });
    if (current !== generation) return;
    data.books.forEach(remember);
    state.results = [...new Set([...state.results, ...data.books.map((b) => b.id)])];
    state.query = query;
    state.hasMore = data.hasMore;
    state.source = data.source;
    state.cached = data.cached;
  } catch (error) {
    if (current !== generation || error.code === 'cancelled') return;
    state.searchError = error;
  } finally {
    if (current === generation) {
      state.searching = false;
      renderResults();
      actions.catalogChanged?.();
    }
  }
}
export function renderResults() {
  const target = document.querySelector('#catalog-results');
  if (!target) return;
  const home = state.route === 'discover';
  const browse = state.route === 'explore';
  let books = state.results.map((id) => state.books.get(id)).filter(Boolean);
  if (state.library.preferences.offline && !books.length && !state.searching) {
    const q = state.query;
    const includes = (text, term) =>
      !term || text.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase());
    books = Array.from(state.books.values()).filter(
      (b) =>
        (b.archiveId || b.tracks.length) &&
        includes(b.title, q.title) &&
        includes(b.author, q.author) &&
        includes(b.language, q.language) &&
        includes(b.genres.join(' '), q.genre) &&
        includes(b.readers.join(' '), q.narrator) &&
        includes(
          [b.title, b.author, b.description, ...b.readers, ...b.genres].join(' '),
          q.keyword,
        ),
    );
    state.cached = true;
    if (state.searchError?.code === 'offline') state.searchError = null;
  }
  const label = home ? 'Quick picks' : browse ? 'Popular classics' : 'Search results';
  target.replaceChildren();
  if (home && books.length && !state.searching) {
    const featured = document.querySelector('.hero')?.dataset.book || books[0]?.id;
    const selection = books.length > 1 ? books.filter((book) => book.id !== featured) : books;
    target.append(shelf(label, selection.slice(0, 18).map(bookCard), () => actions.browse({})));
    syncPlaying();
    return;
  }
  const heading = sectionHeading(
    label,
    home
      ? null
      : state.searching
        ? 'Searching…'
        : state.searchError
          ? null
          : state.cached
            ? 'Saved catalog results'
            : state.source,
  );
  if (
    !home &&
    (state.query.keyword || !(state.query.title || state.query.author || state.query.genre))
  ) {
    const sort = el('select', 'sort-select');
    sort.setAttribute('aria-label', 'Sort audiobooks');
    for (const [key, label] of [
      ['popular', 'Most popular'],
      ['newest', 'Recently added'],
      ['title', 'Title A–Z'],
    ]) {
      const option = el('option', '', label);
      option.value = key;
      sort.append(option);
    }
    sort.value = state.query.sort;
    sort.onchange = () => {
      delayedSearch.cancel();
      state.query.sort = sort.value;
      search();
    };
    heading.append(sort);
  }
  target.append(heading);
  if (!home && state.query.narrator)
    target.append(
      el(
        'p',
        'reader-note',
        'Narrator search uses Archive recording credits and descriptions. Check chapter credits for the exact reader.',
      ),
    );
  if (state.searchError) {
    const notice = el('div', 'notice');
    notice.append(
      icon('info'),
      el('p', '', state.searchError.message),
      button('Try again', 'refresh', () => search(books.length > 0)),
    );
    target.append(notice);
  }
  if (state.searching && !books.length) {
    target.append(skeleton(home ? 6 : 12));
    return;
  }
  if (books.length) {
    target.append(grid(books));
    syncPlaying();
  } else if (!state.searchError)
    target.append(
      empty(
        'No audiobooks found',
        'Try a shorter title or fewer filters.',
        'search',
        () => actions.browse({}),
        'Clear filters',
      ),
    );
  if (state.hasMore && !state.searchError) {
    const footer = el('div', 'load-more');
    const more = button(state.searching ? 'Loading…' : 'Load more', 'plus', () => search(true));
    more.disabled = state.searching;
    footer.append(more);
    target.append(footer);
  }
}
