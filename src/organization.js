import { call } from './ipc.js';
import { state, saved } from './state.js';
import { actions, button, closeModal, openModal, toast, confirmAction } from './ui.js';
import { el } from './utils.js';
import { icon } from './icons.js';

let pending = Promise.resolve();
export function changeCollections(change) {
  const operation = pending.then(async () => {
    const l = state.library;
    const next = structuredClone({ shelves: l.shelves, queue: l.queue, rates: l.rates });
    change(next);
    await call('set_collections', { collections: next });
    Object.assign(l, next);
    for (const shelf of next.shelves)
      for (const id of shelf.books)
        if (!saved(id)) {
          l.saved.push(id);
          l.addedAt[id] = Math.floor(Date.now() / 1000);
        }
    actions.syncButtons();
    actions.updateCounts();
    actions.refreshSidebar();
  });
  pending = operation.catch(() => {});
  return operation;
}
export function shelfEditor(book = null, editing = null) {
  const modal = openModal(book ? 'Add to shelves' : editing ? 'Rename shelf' : 'Create a shelf');
  const checks = new Map();
  if (book) {
    modal.append(el('p', '', book.title));
    for (const shelf of state.library.shelves) {
      const check = el('input');
      check.type = 'checkbox';
      check.checked = shelf.books.includes(book.id);
      const label = el('label', 'check-label');
      label.append(check, document.createTextNode(shelf.name));
      checks.set(shelf.id, check);
      modal.append(label);
    }
  }
  const field = el('label', 'field', editing ? 'Shelf name' : 'New shelf');
  const input = el('input');
  input.value = editing?.name || '';
  input.placeholder = 'Favorites, Gothic fiction…';
  input.maxLength = 80;
  field.append(input);
  modal.append(field);
  const footer = el('div', 'modal-actions');
  const save = button(
    'Save',
    'check',
    async () => {
      const name = input.value.trim();
      if (!book && !name) {
        input.focus();
        throw new Error('Enter a shelf name.');
      }
      let selected;
      await changeCollections(({ shelves }) => {
        for (const shelf of shelves) {
          if (editing?.id === shelf.id) shelf.name = name;
          if (book && checks.has(shelf.id)) {
            shelf.books = shelf.books.filter((id) => id !== book.id);
            if (checks.get(shelf.id).checked) shelf.books.push(book.id);
          }
        }
        if (!editing && name) {
          selected = crypto.randomUUID();
          shelves.push({ id: selected, name, books: book ? [book.id] : [] });
        }
      });
      if (!book && selected) state.shelfId = selected;
      closeModal();
      actions.render();
      toast('Shelves saved.');
    },
    'primary',
  );
  input.onkeydown = (e) => {
    if (e.key === 'Enter') save.click();
  };
  if (editing)
    footer.append(
      button(
        'Delete shelf',
        'trash',
        () =>
          confirmAction(
            'Delete this shelf?',
            'The books and listening history will stay in your library.',
            async () => {
              await changeCollections((c) => {
                c.shelves = c.shelves.filter((s) => s.id !== editing.id);
              });
              state.shelfId = '';
              actions.render();
            },
            'Delete shelf',
          ),
        'danger',
      ),
    );
  footer.append(save);
  modal.append(footer);
  if (!book || !checks.size) input.focus();
}
export function queueButton(book) {
  const queued = state.library.queue.includes(book.id);
  const control = button(queued ? 'Queued' : 'Up next', queued ? 'check' : 'queue', async () => {
    await changeCollections((c) => {
      c.queue = c.queue.filter((id) => id !== book.id);
      if (!queued) c.queue.push(book.id);
    });
    actions.render();
    toast(queued ? 'Removed from Up Next.' : 'Added to Up Next.');
  });
  control.setAttribute('aria-pressed', queued);
  control.title = queued ? 'Remove from Up Next' : 'Add to Up Next';
  return control;
}
export function queueList() {
  const list = el('div', 'up-next');
  if (!state.library.queue.length)
    list.append(el('p', '', 'Choose Up next on a book to play it after this recording.'));
  state.library.queue.forEach((id, index) => {
    const book = state.books.get(id);
    if (!book) return;
    const row = el('div', 'queue-row');
    const play = el('button', 'queue-title');
    play.append(el('strong', '', book.title), el('small', '', book.author));
    play.onclick = () => actions.play(id);
    row.append(play);
    for (const [label, symbol] of [
      ['Move up', 'up'],
      ['Remove', 'close'],
    ]) {
      if (symbol === 'up' && !index) continue;
      const control = button(
        label,
        symbol,
        async () => {
          await changeCollections((c) => {
            const at = c.queue.indexOf(id);
            if (at < 0) return;
            c.queue.splice(at, 1);
            if (symbol === 'up') c.queue.splice(Math.max(0, at - 1), 0, id);
          });
          const container = row.closest('details');
          if (container) {
            const replacement = queueSection();
            replacement.open = true;
            container.replaceWith(replacement);
            (
              replacement.querySelectorAll('.queue-title')[
                Math.max(0, index - Number(symbol === 'up'))
              ] || replacement.querySelector('summary')
            ).focus();
          } else actions.playerChanged();
        },
        'icon-button',
      );
      control.querySelector('span').remove();
      control.title = label + ' · ' + book.title;
      control.setAttribute('aria-label', control.title);
      row.append(control);
    }
    list.append(row);
  });
  return list;
}
export function queueSection() {
  const box = el('details', 'queue-section');
  const title = el('summary');
  title.append(icon('queue'), document.createTextNode('Up Next · ' + state.library.queue.length));
  box.append(title, queueList());
  return box;
}
