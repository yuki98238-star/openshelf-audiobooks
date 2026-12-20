import { state } from './state.js';
import { el, bytes } from './utils.js';
import { actions, button, heading, report, toast, confirmAction } from './ui.js';
import { call } from './ipc.js';
import { setPreferences, pause, settle } from './player.js';
import { defaultKeys, keyFor, rates } from './playback.js';
import { customization } from './themes.js';
import { exportData } from './notes.js';
import { refreshDownloads } from './library.js';
function row(title, description, control) {
  const node = el('div', 'settings-row'),
    copy = el('div');
  copy.append(el('h3', '', title));
  if (description) copy.append(el('p', '', description));
  node.append(copy, control);
  return node;
}
function toggle(name, title, description) {
  const input = el('input', 'toggle');
  input.id = 'pref-' + name;
  input.type = 'checkbox';
  input.checked = state.library.preferences[name];
  input.setAttribute('aria-label', title);
  input.onchange = () => {
    const focused = input === document.activeElement;
    input.disabled = true;
    setPreferences({ [name]: input.checked })
      .catch((error) => {
        input.checked = state.library.preferences[name];
        report(error);
      })
      .finally(() => {
        input.disabled = false;
        if (focused && document.activeElement === document.body)
          document.getElementById(input.id)?.focus({ preventScroll: true });
      });
  };
  return row(title, description, input);
}
function choice(name, label, values, unit) {
  const select = el('select');
  select.id = 'pref-' + name;
  select.setAttribute('aria-label', label);
  for (const value of values) {
    const option = el('option', '', value + unit);
    option.value = value;
    select.append(option);
  }
  select.value = state.library.preferences[name];
  select.onchange = () => setPreferences({ [name]: Number(select.value) }).catch(report);
  return row(label, '', select);
}
function section(label, ...items) {
  const node = el('section', 'settings-section');
  node.append(el('h2', '', label), ...items);
  return node;
}
function shortcuts() {
  const keys = el('div', 'key-grid');
  const names = {
    toggle: 'Play or pause',
    back: 'Skip back',
    forward: 'Skip forward',
    previous: 'Previous chapter',
    next: 'Next chapter',
    up: 'Volume up',
    down: 'Volume down',
    bookmark: 'Bookmark',
  };
  for (const [action, key] of Object.entries({
    ...defaultKeys,
    ...state.library.preferences.shortcuts,
  })) {
    if (!Object.hasOwn(names, action)) continue;
    const control = el('button', 'keycap', key.replace('Key', ''));
    control.id = 'key-' + action;
    control.setAttribute('aria-label', 'Shortcut for ' + names[action] + ', ' + key);
    control.onclick = () => {
      control.textContent = 'Press a key';
      control.classList.add('active');
      control.onblur = () => {
        control.textContent = key.replace('Key', '');
        control.onkeydown = null;
        control.classList.remove('active');
      };
      control.onkeydown = (e) => {
        if (e.key === 'Tab') return;
        e.stopPropagation();
        e.preventDefault();
        if (e.key === 'Escape') {
          control.blur();
          return;
        }
        const chord = keyFor(e);
        if (!chord) return;
        control.blur();
        setPreferences({
          shortcuts: { ...state.library.preferences.shortcuts, [action]: chord },
        }).catch(report);
      };
    };
    keys.append(row(names[action], '', control));
  }
  return section(
    'Keyboard shortcuts',
    row(
      'Choose a shortcut',
      'Select a key, then press a letter, Space or an arrow, optionally with Shift. Press Escape to cancel. Ctrl or ⌘ K opens search.',
      button('Reset keys', 'reset', () => setPreferences({ shortcuts: {} })),
    ),
    keys,
    toggle(
      'globalKeys',
      'System-wide shortcuts',
      'Adds Ctrl + Alt to your bindings outside OpenShelf. On Wayland, confirm shortcuts in the desktop portal.',
    ),
  );
}
async function disk(panel) {
  const data = await call('storage_info');
  if (!panel.isConnected) return;
  const location = el('div', 'storage-actions');
  async function folder(reset) {
    if (await call('choose_directory', { reset })) {
      actions.render();
      toast('Download location saved.');
    }
  }
  location.append(
    button('Choose folder', 'download', () => folder(false)),
    button('Use default', null, () => folder(true), 'text-only'),
  );
  panel.replaceChildren(
    el('h2', '', 'Storage & cache'),
    row('New downloads', data.directory, location),
    el('p', 'storage-hint', 'Books that already have downloads keep their current location.'),
    row(
      'Catalog cache and artwork',
      state.storagePath,
      el('strong', '', bytes(data.cache + data.covers)),
    ),
  );
  for (const [id, size] of Object.entries(data.books)) {
    const book = state.books.get(id);
    if (!book) continue;
    panel.append(
      row(
        book.title,
        bytes(size),
        button('Delete audio', 'trash', () =>
          confirmAction(
            'Remove downloaded audio?',
            'Listening progress, shelves and bookmarks will stay on this device.',
            async () => {
              await call('delete_download', { id });
              await refreshDownloads();
              actions.render();
            },
          ),
        ),
      ),
    );
  }
}
export function settingsPage() {
  const page = el('div', 'settings-layout');
  const storage = section('Storage & cache', el('p', '', state.storagePath));
  page.append(
    heading('Settings'),
    customization(),
    section(
      'Listening',
      toggle(
        'offline',
        'Offline mode',
        'Use saved catalog results and downloaded audio. Pause all downloads and stop streaming.',
      ),
      toggle(
        'autoplay',
        'Autoplay',
        'Continue through chapters, then play the next book in Up Next.',
      ),
      toggle(
        'smartRewind',
        'Smart auto-rewind',
        'Resume 5 to 15 seconds earlier after a pause of at least 30 seconds.',
      ),
      choice('rate', 'Default playback speed', rates, '×'),
      choice('rewind', 'Skip back', [10, 15, 30, 60], ' seconds'),
      choice('forward', 'Skip forward', [10, 15, 30, 60], ' seconds'),
    ),
    section(
      'Voice & sound',
      toggle('clarity', 'Voice clarity', 'Reduce low rumble and gently boost speech frequencies.'),
      toggle(
        'leveling',
        'Loudness leveling',
        'Soften sudden volume changes with dynamic compression.',
      ),
      toggle(
        'trimSilence',
        'Shorten silence',
        'Play sustained quiet passages at 3×, then return to your speed when speech resumes.',
      ),
    ),
    shortcuts(),
    section(
      'Desktop',
      toggle(
        'tray',
        'Minimize to tray',
        'Use the minimize button to keep listening in the background. Close still quits the app.',
      ),
      toggle(
        'notifications',
        'Download notifications',
        'Show the book title in a desktop notification when downloads finish.',
      ),
    ),
    storage,
    section(
      'Local backup',
      row(
        'Export library',
        'A portable JSON file with your books, queue, shelves, notes, progress and preferences. Audio and cover image files stay on this computer.',
        button('Export backup', 'download', async () => {
          await settle();
          await exportData('backup');
        }),
      ),
      row(
        'Restore library',
        'Select a saved OpenShelf JSON backup.',
        button('Import backup', 'refresh', () =>
          confirmAction(
            'Restore from a backup?',
            'This replaces your library and preferences, keeps local audio, and saves a recovery copy of your current library. Playback will stop.',
            async () => {
              pause();
              await settle();
              if (await call('import_backup')) location.reload();
            },
            'Choose backup',
          ),
        ),
      ),
    ),
    section(
      'About OpenShelf',
      el(
        'p',
        'about',
        'OpenShelf Audiobooks · Public-domain recordings by LibriVox volunteers, hosted by the Internet Archive. DM Sans and Source Serif 4 are bundled under the SIL Open Font License. Icons by Lucide.',
      ),
    ),
  );
  disk(storage).catch((error) => {
    storage.append(el('p', 'download-error', error.message));
  });
  return page;
}
