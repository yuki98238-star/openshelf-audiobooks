export const state = {
  route: 'discover',
  history: [],
  forward: [],
  shelfId: '',
  editions: new Map(),
  librarySort: 'recent',
  view: 'grid',
  books: new Map(),
  library: {
    saved: [],
    shelves: [],
    queue: [],
    addedAt: {},
    rates: {},
    books: {},
    progress: {},
    bookmarks: [],
    preferences: { rate: 1, volume: 0.8, autoplay: true, offline: false },
  },
  downloads: [],
  storagePath: '',
  query: {
    title: '',
    author: '',
    genre: '',
    narrator: '',
    language: '',
    keyword: '',
    page: 0,
    sort: 'popular',
  },
  results: [],
  hasMore: false,
  searching: false,
  source: '',
  cached: false,
  searchError: null,
  selected: null,
  libraryFilter: 'all',
  librarySearch: '',
  initialized: false,
};
export function remember(book) {
  state.books.set(book.id, book);
  state.library.books[book.id] = book;
  return book;
}
export function saved(id) {
  return state.library.saved.includes(id);
}
export function speedFor(id) {
  return state.library.rates[id] ?? state.library.preferences.rate;
}
