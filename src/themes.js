import { state } from './state.js';
import { actions, button, openModal, closeModal, report, toast } from './ui.js';
import { el } from './utils.js';
import { icon } from './icons.js';
import { setPreferences } from './player.js';
import {
  themes,
  swatches,
  accentTokens,
  colorLabels,
  colorValue,
  colorPatch,
  surfaceColors,
  defaultAppearance,
  parseColor,
  contrast,
} from './appearance.js';

// Only remove inline tokens managed here. Layout and transport controls
// also keep live CSS variables on the document and player.
const applied = new WeakMap();
function setTokens(node, tokens) {
  for (const key of applied.get(node) || [])
    if (!(key in tokens)) node.style.removeProperty('--' + key);
  for (const [key, value] of Object.entries(tokens)) node.style.setProperty('--' + key, value);
  applied.set(node, Object.keys(tokens));
}
let preview;
let changes = 0;
function current() {
  const p = state.library.preferences;
  return (
    preview || { theme: p.theme || 'obsidian', appearance: p.appearance || defaultAppearance() }
  );
}
function colors(node, theme, appearance) {
  const overrides = appearance.colors?.[theme] || {};
  const changed = (role) =>
    Boolean(overrides[role] || overrides.background || overrides.text || overrides.secondary);
  const tokens = accentTokens(theme, appearance);
  const root = node === document.documentElement;
  const surface = (role) => surfaceColors(theme, appearance, role);
  const main = changed('background') && surface('background');
  const panel = changed('panels') && surface('panels');
  if (!root) {
    if (panel) Object.assign(tokens, panel, { panel: panel.bg });
    if (main) Object.assign(tokens, { 'sample-bg': main.bg, 'sample-text': main.ink });
    node.toggleAttribute('data-custom-colors', Boolean(main));
    setTokens(node, tokens);
    return;
  }
  node.toggleAttribute('data-custom-colors', Boolean(main));
  node.toggleAttribute(
    'data-custom-panels',
    Boolean(overrides.panels || overrides.text || overrides.secondary),
  );
  if (main) Object.assign(tokens, main);
  if (overrides.background) Object.assign(tokens, { base: main.bg, field: main.bg });
  node.toggleAttribute('data-custom-background', Boolean(overrides.background));
  if (panel) {
    for (const [key, value] of Object.entries(panel)) tokens['panels-' + key] = value;
  }
  setTokens(node, tokens);
  for (const role of ['sidebar', 'player']) {
    const section = document.getElementById(role);
    const local = changed(role) ? surface(role) : {};
    section.toggleAttribute('data-custom-colors', changed(role));
    section.toggleAttribute('data-custom-background', Boolean(overrides[role]));
    if (overrides[role])
      Object.assign(local, { side: local.bg, panel: local.bg, raised: local.bg, field: local.bg });
    setTokens(section, local);
  }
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
function colorEditor(role, label, choose) {
  const picker = el('input');
  picker.type = 'color';
  picker.id = role + '-picker';
  picker.title = 'Choose ' + label.toLowerCase();
  picker.setAttribute('aria-label', picker.title);
  const hex = el('input');
  hex.type = 'text';
  hex.id = role + '-hex';
  hex.spellcheck = false;
  hex.autocomplete = 'off';
  hex.maxLength = 7;
  hex.setAttribute('aria-label', label + ' in hexadecimal');
  const help = el('span', 'color-error');
  help.id = role + '-help';
  help.setAttribute('role', 'status');
  hex.setAttribute('aria-describedby', help.id);
  const combined = el('div', 'custom-color');
  combined.append(picker, hex);
  const reset = el('button', 'icon-button color-reset');
  reset.type = 'button';
  reset.id = 'reset-' + role;
  reset.title = 'Reset ' + label.toLowerCase();
  reset.setAttribute('aria-label', reset.title);
  reset.append(icon('reset'));
  reset.onclick = () => choose(role, null);
  const row = el('div', 'color-editor');
  const title = el('label', '', label);
  title.htmlFor = picker.id;
  if (role !== 'accent') row.append(title);
  row.append(combined, reset, help);
  function clearError() {
    hex.removeAttribute('aria-invalid');
    help.textContent = '';
  }
  function refresh() {
    const { theme, appearance } = current();
    const chosen =
      role === 'accent' ? appearance.accents[theme] : appearance.colors?.[theme]?.[role];
    reset.disabled = !chosen;
    const value = colorValue(theme, appearance, role);
    picker.value = value;
    hex.value = value.toUpperCase();
    clearError();
  }
  function previewColor(value) {
    const { theme, appearance } = current();
    const next = value
      ? { ...appearance, ...colorPatch(theme, appearance, role, value) }
      : appearance;
    colors(document.documentElement, theme, next);
    for (const chip of document.querySelectorAll('.palette[aria-pressed=true]'))
      colors(chip, theme, next);
    picker.value = value || colorValue(theme, appearance, role);
  }
  picker.oninput = () => {
    clearError();
    hex.value = picker.value.toUpperCase();
    previewColor(picker.value);
  };
  picker.onchange = () => choose(role, picker.value);
  picker.onblur = () => {
    if (!hex.matches(':focus')) applyAppearance();
  };
  hex.oninput = () => {
    clearError();
    previewColor(parseColor(hex.value));
  };
  function commitHex() {
    const valid = parseColor(hex.value);
    const { theme, appearance } = current();
    if (!valid) {
      applyAppearance();
      hex.setAttribute('aria-invalid', 'true');
      help.textContent = 'Enter six digits, such as #9964F7. Your saved color is unchanged.';
      return;
    }
    if (valid !== colorValue(theme, appearance, role)) choose(role, valid);
    else applyAppearance();
  }
  hex.onchange = commitHex;
  hex.onkeydown = (e) => {
    if (!['Enter', 'Escape'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') applyAppearance();
    else commitHex();
    hex.select();
  };
  return { row, refresh };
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
  const choose = (role, color) => {
    invalidateUndo();
    const { theme, appearance } = current();
    return patch(colorPatch(theme, appearance, role, color)).catch(report);
  };
  for (const [name, color] of [['Theme default', ''], ...swatches]) {
    const b = el('button', 'swatch');
    b.dataset.color = color;
    b.title = name;
    b.setAttribute('aria-label', name);
    b.append(icon('check'));
    b.onclick = () => choose('accent', color);
    swatchList.append(b);
  }
  const editors = [colorEditor('accent', 'Accent color', choose)];
  tools.append(swatchList, editors[0].row);
  const custom = el('div', 'theme-colors');
  for (const [role, label] of Object.entries(colorLabels)) {
    const editor = colorEditor(role, label, choose);
    editors.push(editor);
    custom.append(editor.row);
  }
  const help = el(
    'p',
    'accent-help',
    'Colors are saved for this theme. Text shades adjust on each background for readability.',
  );
  panel.append(group('Accent color', tools), custom, help);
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
    for (const editor of editors) editor.refresh();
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
