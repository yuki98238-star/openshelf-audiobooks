import { call } from './ipc.js';
import { state } from './state.js';
import { el, duration } from './utils.js';
import {
  actions,
  button,
  openModal,
  closeModal,
  confirmAction,
  heading,
  empty,
  artwork,
  toast,
} from './ui.js';

function edit(mark) {
  const modal = openModal('Passage notes');
  modal.append(el('p', '', mark.label));
  const note = el('textarea');
  note.rows = 6;
  note.maxLength = 4000;
  note.value = mark.note;
  const tags = el('input');
  tags.placeholder = 'Travel, family, favorite';
  tags.maxLength = 500;
  tags.value = mark.tags.join(', ');
  for (const [name, control] of [
    ['Note or quotation', note],
    ['Tags, separated by commas', tags],
  ]) {
    const label = el('label', 'field', name);
    label.append(control);
    modal.append(label);
  }
  const footer = el('div', 'modal-actions');
  footer.append(
    button(
      'Delete',
      'trash',
      () =>
        confirmAction(
          'Remove this bookmark?',
          'The note and tags for this passage will also be deleted.',
          async () => {
            await call('remove_bookmark', { id: mark.id });
            state.library.bookmarks = state.library.bookmarks.filter((m) => m.id !== mark.id);
            actions.render();
          },
          'Delete bookmark',
        ),
      'danger',
    ),
    button(
      'Save note',
      'check',
      async () => {
        const bookmark = {
          ...mark,
          note: note.value.trim(),
          tags: [
            ...new Set(
              tags.value
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
            ),
          ],
        };
        const updated = await call('set_bookmark', { bookmark });
        Object.assign(mark, updated);
        closeModal();
        actions.render();
        toast('Note saved.');
      },
      'primary',
    ),
  );
  modal.append(footer);
  note.focus();
}
export async function exportData(kind) {
  if (await call('export_data', { kind })) toast('Saved to your chosen file.');
}
export function bookmarksPage() {
  const page = el('div');
  page.append(heading('Bookmarks & Notes', 'Saved passages, newest first'));
  const marks = state.library.bookmarks;
  if (!marks.length) {
    page.append(
      empty(
        'Keep a moment for later',
        'Use the bookmark in the player to save a passage. Add notes and tags here.',
        'bookmark',
        () => actions.navigate('explore'),
        'Find a book',
      ),
    );
    return page;
  }
  const tools = el('div', 'library-toolbar');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Find passages, notes or tags';
  search.setAttribute('aria-label', search.placeholder);
  tools.append(
    search,
    button('Markdown', 'download', () => exportData('markdown')),
    button('JSON', 'download', () => exportData('notes')),
  );
  const list = el('section');
  function draw() {
    list.replaceChildren();
    for (const mark of [...marks].reverse()) {
      const book = state.books.get(mark.bookId);
      if (
        !book ||
        ![book.title, book.author, mark.label, mark.note, ...mark.tags]
          .join(' ')
          .toLocaleLowerCase()
          .includes(search.value.toLocaleLowerCase())
      )
        continue;
      const row = el('article', 'bookmark-row');
      const info = el('div', 'bookmark-info');
      const date = mark.createdAt
        ? new Date(mark.createdAt * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })
        : '';
      info.append(
        el('h3', '', book.title),
        el('p', '', mark.label),
        el(
          'p',
          '',
          ['Chapter ' + (mark.track + 1), duration(mark.position), date]
            .filter(Boolean)
            .join(' · '),
        ),
      );
      if (mark.note) info.append(el('p', 'note-body', mark.note));
      if (mark.tags.length) {
        const tags = el('div', 'genre-list');
        for (const tag of mark.tags)
          tags.append(
            button(
              tag,
              null,
              () => {
                search.value = tag;
                draw();
              },
              'genre-tag',
            ),
          );
        info.append(tags);
      }
      row.append(
        artwork(book),
        info,
        button(mark.note ? 'Edit note' : 'Add note', 'edit', () => edit(mark)),
        button(
          'Play from here',
          'play',
          () => actions.play(mark.bookId, mark.track, mark.position),
          'primary',
        ),
      );
      list.append(row);
    }
    if (!list.childElementCount)
      list.append(empty('No matching notes', 'Try another book, tag or phrase.', 'search'));
  }
  search.oninput = draw;
  draw();
  page.append(tools, list);
  return page;
}
