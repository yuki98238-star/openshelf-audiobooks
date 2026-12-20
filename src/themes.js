import { state } from './state.js';
import { actions, button, openModal, closeModal, report, toast } from './ui.js';
import { el } from './utils.js';
import { icon } from './icons.js';
import { setPreferences } from './player.js';
import {
  themes,
  swatches,
  accentTokens,
  defaultAppearance,
  parseColor,
  contrast,
} from './appearance.js';

const properties = [
  'accent',
  'blue',
  'button',
  'button-end',
  'tint',
  'ring',
  'hero-accent',
  'accent-wash',
];
let preview;
let changes = 0;
function current() {
  const p = state.library.preferences;
  return (
    preview || { theme: p.theme || 'obsidian', appearance: p.appearance || defaultAppearance() }
  );
}
function colors(node, theme, appearance) {
  const tokens = accentTokens(theme, appearance);
  for (const name of properties) node.style.setProperty('--' + name, tokens[name] || '');
}
export function applyAppearance(p = state.library.preferences) {
  const { theme, appearance: a } = current();
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.textSize = a.textSize;
  for (const key of ['sansTitles', 'highContrast', 'quietBackgrounds', 'reduceMotion'])
    root.dataset[key] = String(a[key]);
  colors(root, theme, a);
  document.body.classList.toggle('rail', !!p.collapsed);
  const control = document.querySelector('#collapse-nav');
  control.title = p.collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  control.setAttribute('aria-label', control.title);
  control.setAttribute('aria-expanded', String(!p.collapsed));
  for (const chip of document.querySelectorAll('.palette')) {
    colors(chip, chip.dataset.theme, a);
    chip.setAttribute('aria-pressed', chip.dataset.theme === theme);
  }
  document.querySelector('#customization')?.dispatchEvent(new Event('appearance'));
}
// Keep rapid changes ordered with all other preference writes. Only roll back
// the latest preview on a failed write, leaving the previous saved value intact.
async function persist(next) {
  const change = ++changes;
  preview = next;
  applyAppearance();
  try {
    await setPreferences(next);
  } finally {
    if (change === changes) {
      preview = undefined;
      applyAppearance();
    }
  }
}
function patch(values) {
  const { theme, appearance } = current();
  return persist({ theme, appearance: { ...appearance, ...values } });
}
function palettes(dialog = false) {
  const choices = el('div', 'palettes');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Base theme');
  for (const [theme, { name }] of Object.entries(themes)) {
    const chip = el('button', 'button palette');
    chip.type = 'button';
    chip.dataset.theme = theme;
    colors(chip, theme, current().appearance);
    chip.setAttribute('aria-pressed', current().theme === theme);
    const sample = el('span', 'sample', 'Aa');
    sample.setAttribute('aria-hidden', 'true');
    chip.append(sample, el('span', '', name), icon('check'));
    chip.onclick = async () => {
      try {
        await persist({ ...current(), theme });
        if (dialog) closeModal();
      } catch (error) {
        report(error);
      }
    };
    choices.append(chip);
  }
  return choices;
}
function group(title, control) {
  const field = el('div', 'appearance-field');
  const label = el('h3', '', title);
  field.append(label, control);
  return field;
}
function segments(key, name, options) {
  const row = el('div', 'segments');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', name);
  for (const [value, label] of options) {
    const choice = el('button', '', label);
    choice.type = 'button';
    choice.dataset.option = key;
    choice.dataset.value = String(value);
    choice.onclick = () => patch({ [key]: value }).catch(report);
    row.append(choice);
  }
  return group(name, row);
}
function switchRow(key, label, detail) {
  const row = el('label', 'appearance-switch');
  const words = el('span');
  words.append(el('strong', '', label), el('small', '', detail));
  const toggle = el('input', 'toggle');
  toggle.type = 'checkbox';
  toggle.id = 'appearance-' + key;
  toggle.dataset.option = key;
  toggle.setAttribute('aria-label', label);
  toggle.onchange = () => patch({ [key]: toggle.checked }).catch(report);
  row.append(words, toggle);
  return row;
}
function accentPatch(value) {
  const { theme, appearance } = current();
  const accents = { ...appearance.accents };
  if (value) accents[theme] = value;
  else delete accents[theme];
  return { accents };
}
export function customization() {
  const panel = el('section', 'settings-section appearance');
  panel.id = 'customization';
  panel.setAttribute('aria-labelledby', 'customization-title');
  const header = el('div', 'appearance-header');
  const title = el('h2', '', 'Theme customization');
  title.id = 'customization-title';
  title.tabIndex = -1;
  const reset = el('button', 'button text-only');
  reset.id = 'reset-appearance';
  let undo;
  function invalidateUndo() {
    if (undo) {
      undo = null;
      reset.lastChild.textContent = 'Reset appearance';
    }
  }
  panel.addEventListener('click', (event) => {
    if (event.target.closest('.swatch, .palette, .segments button, .toggle')) invalidateUndo();
  });
  panel.addEventListener('change', invalidateUndo);
  reset.append(icon('reset'), el('span', '', 'Reset appearance'));
  reset.onclick = async () => {
    if (reset.getAttribute('aria-busy') === 'true') return;
    reset.setAttribute('aria-busy', 'true');
    const before = current();
    const restoring = !!undo;
    try {
      await persist(undo || { theme: 'obsidian', appearance: defaultAppearance() });
      undo = restoring ? null : before;
      reset.lastChild.textContent = undo ? 'Undo reset' : 'Reset appearance';
      toast(
        restoring
          ? 'Appearance restored.'
          : 'Appearance reset. Your listening settings are unchanged.',
      );
    } catch (e) {
      report(e);
    } finally {
      reset.removeAttribute('aria-busy');
    }
  };
  header.append(title, reset);
  panel.append(header, palettes());
  const tools = el('div', 'color-tools');
  const swatchList = el('div', 'swatches');
  swatchList.setAttribute('role', 'group');
  swatchList.setAttribute('aria-label', 'Accent color');
  const choose = (color) => {
    invalidateUndo();
    return patch(accentPatch(color)).catch(report);
  };
  for (const [name, color] of [['Theme default', ''], ...swatches]) {
    const b = el('button', 'swatch');
    b.dataset.color = color;
    b.title = name;
    b.setAttribute('aria-label', name);
    b.append(icon('check'));
    b.onclick = () => choose(color);
    swatchList.append(b);
  }
  const picker = el('input');
  picker.type = 'color';
  picker.id = 'accent-picker';
  picker.title = 'Choose a custom color';
  picker.setAttribute('aria-label', picker.title);
  const hex = el('input');
  hex.type = 'text';
  hex.id = 'accent-hex';
  hex.spellcheck = false;
  hex.maxLength = 7;
  hex.setAttribute('aria-label', 'Custom accent in hexadecimal');
  hex.setAttribute('aria-describedby', 'accent-help');
  const combined = el('div', 'custom-color');
  combined.append(picker, hex);
  tools.append(swatchList, combined);
  const help = el('p', 'accent-help');
  help.id = 'accent-help';
  help.setAttribute('role', 'status');
  const hint =
    'Each theme remembers its accent. Shades adjust automatically to keep text readable.';
  const accent = group('Accent color', tools);
  accent.append(help);
  panel.append(accent);
  const options = el('div', 'appearance-options');
  options.append(
    segments('textSize', 'Text size', [
      ['standard', 'Standard'],
      ['large', 'Large'],
      ['larger', 'Larger'],
    ]),
    segments('sansTitles', 'Book titles and headings', [
      [false, 'Serif'],
      [true, 'Sans serif'],
    ]),
    switchRow('highContrast', 'Higher contrast', 'Stronger text, controls and outlines'),
    switchRow('quietBackgrounds', 'Simple backgrounds', 'Hide scenery and cover glow'),
    switchRow('reduceMotion', 'Reduce motion', 'Turn off animated transitions'),
  );
  panel.append(options);
  function refresh() {
    const { theme, appearance: a } = current();
    const chosen = a.accents[theme] || '';
    const value = chosen || themes[theme].seed;
    picker.value = value;
    hex.value = value.toUpperCase();
    hex.removeAttribute('aria-invalid');
    help.textContent = hint;
    for (const b of swatchList.children) {
      const fill = b.dataset.color || themes[theme].seed;
      b.style.backgroundColor = fill;
      b.style.color = contrast(fill, '#ffffff') > 4.5 ? 'white' : 'black';
      b.setAttribute('aria-pressed', chosen === b.dataset.color);
    }
    for (const node of panel.querySelectorAll('[data-option]')) {
      const active = a[node.dataset.option];
      if (node.type === 'checkbox') node.checked = active;
      else node.setAttribute('aria-pressed', node.dataset.value === String(active));
    }
  }
  function showSample(value) {
    const { theme, appearance } = current();
    colors(document.documentElement, theme, { ...appearance, ...accentPatch(value) });
    picker.value = value;
  }
  picker.oninput = () => {
    hex.value = picker.value.toUpperCase();
    showSample(picker.value);
  };
  picker.onchange = () => choose(picker.value);
  picker.onblur = () => {
    // The native picker can close without a change event on cancellation.
    if (!hex.matches(':focus')) applyAppearance();
  };
  hex.oninput = () => {
    const valid = parseColor(hex.value);
    if (valid) showSample(valid);
    else colors(document.documentElement, current().theme, current().appearance);
    hex.removeAttribute('aria-invalid');
    help.textContent = hint;
  };
  function commitHex() {
    const valid = parseColor(hex.value);
    if (!valid) {
      applyAppearance();
      hex.setAttribute('aria-invalid', 'true');
      help.textContent = 'Enter a six-digit color such as #9964F7. Your saved color is unchanged.';
      return;
    }
    if (valid !== (current().appearance.accents[current().theme] || themes[current().theme].seed))
      choose(valid);
    else refresh();
  }
  hex.onchange = commitHex;
  hex.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      applyAppearance();
      hex.select();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitHex();
      hex.select();
    }
  };
  panel.addEventListener('appearance', refresh);
  refresh();
  return panel;
}
export function setupAppearance() {
  for (const nav of document.querySelectorAll('#sidebar [data-route]')) {
    const label = nav.textContent.trim();
    nav.title = label;
    nav.setAttribute('aria-label', label);
  }
  document.querySelector('#collapse-nav').onclick = () => {
    const collapsed = !state.library.preferences.collapsed;
    applyAppearance({ ...state.library.preferences, collapsed });
    setPreferences({ collapsed }).catch((error) => {
      applyAppearance();
      report(error);
    });
  };
  document.querySelector('#theme-picker').onclick = () => {
    const modal = openModal('Appearance');
    modal.append(
      palettes(true),
      button('Customize theme', 'filter', () => {
        closeModal();
        actions.navigate('settings');
        document.querySelector('#customization-title')?.focus({ preventScroll: true });
      }),
    );
  };
}
