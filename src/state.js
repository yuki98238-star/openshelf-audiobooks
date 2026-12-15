export const state = {
  route: 'discover',
  history: [],
  forward: [],
  librarySort: 'recent',
  view: 'grid',
  books: new Map(),
  library: {
    saved: [],
    books: {},
    progress: {},
    bookmarks: [],
    preferences: { rate: 1, volume: 0.8, autoplay: true, offline: false },
  },
  downloads: [],
  storagePath: '',
  query: { title: '', author: '', genre: '', keyword: '', page: 0, sort: 'popular' },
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
