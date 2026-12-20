import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  themes,
  defaultAppearance,
  swatches,
  mix,
  accentTokens,
  parseColor,
  colorPatch,
  colorValue,
  surfaceColors,
  contrast,
} from '../src/appearance.js';

test('custom colors accept hex in either case and reject arbitrary CSS', () => {
  assert.equal(parseColor(' #AA442e '), '#aa442e');
  assert.equal(parseColor('f77544'), '#f77544');
  for (const unsafe of [
    undefined,
    null,
    '#ff',
    '#efefef99',
    'var(--ink)',
    'red',
    'rgb(0,0,0)',
    'url(x)',
    'abcdef;',
  ])
    assert.equal(parseColor(unsafe), null);
});

test('changing accent applies only to the selected theme and reset is independent', () => {
  const options = defaultAppearance();
  options.accents.light = '#008080';
  assert.ok(accentTokens('light', options).accent);
  assert.deepEqual(accentTokens('sepia', options), {});
  assert.deepEqual(accentTokens('light', defaultAppearance()), {});
});

test('text and controls keep contrast on each theme for presets, custom colors and extremes', () => {
  const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
  const colors = swatches.map(([, color]) => color);
  for (let red = 0; red <= 255; red += 51)
    for (let green = 0; green <= 255; green += 51)
      for (let blue = 0; blue <= 255; blue += 51)
        colors.push('#' + [red, green, blue].map((c) => c.toString(16).padStart(2, '0')).join(''));
  for (const theme of Object.keys(themes)) {
    const body = css.split("[data-theme='" + theme + "']")[1].split('}')[0];
    const surfaces = [
      ...body.matchAll(/--(?:base|side|panel|raised|field|glow):\s*(#[a-f0-9]{6})/g),
    ].map((m) => m[1]);
    assert.equal(surfaces.length, 6);
    for (const color of colors)
      for (const highContrast of [false, true]) {
        const t = accentTokens(theme, { accents: { [theme]: color }, highContrast });
        const target = highContrast ? 7 : 4.5;
        for (const bg of surfaces) {
          assert.ok(contrast(t.accent, bg) >= target, theme + color + bg);
          assert.ok(
            contrast(t.accent, mix(bg, t.accent, 18 / 255)) >= 4.5,
            theme + color + ' selected',
          );
          assert.ok(contrast(t.blue, bg) >= 3);
        }
        for (const button of [t.button, t['button-end']])
          assert.ok(contrast(button, '#ffffff') >= target);
      }
  }
});

test('color overrides stay with one theme, and each color can be reset without changing the rest', () => {
  const a = defaultAppearance();
  const old = { accents: { obsidian: '#9964f7' } };
  assert.equal(colorValue('obsidian', old, 'accent'), '#9964f7');
  assert.equal(colorValue('obsidian', old, 'background'), '#070a10');
  for (const [role, color] of Object.entries({
    panels: '#220022',
    text: '#fffaaa',
    sidebar: '#661133',
    player: '#ffbbdd',
  }))
    Object.assign(a, colorPatch('obsidian', a, role, color));
  const saved = structuredClone(a);
  assert.equal(colorValue('light', a, 'sidebar'), themes.light.sidebar);
  assert.equal(colorValue('obsidian', a, 'player'), '#ffbbdd');
  const reset = { ...a, ...colorPatch('obsidian', a, 'player', null) };
  assert.deepEqual(a, saved);
  assert.equal(colorValue('obsidian', reset, 'player'), themes.obsidian.panels);
  assert.equal(colorValue('obsidian', reset, 'text'), '#fffaaa');
  for (const role of ['sidebar', 'text', 'panels'])
    Object.assign(reset, colorPatch('obsidian', reset, role, null));
  assert.deepEqual(reset, defaultAppearance());
});

test('default picker values match the CSS palettes', () => {
  const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
  for (const [theme, palette] of Object.entries(themes)) {
    const body = css.split("[data-theme='" + theme + "']")[1].split('}')[0];
    for (const [role, token] of Object.entries({
      background: 'base',
      panels: 'panel',
      sidebar: 'side',
      text: 'ink',
      secondary: 'muted',
      seed: 'blue',
    }))
      assert.ok(body.includes('--' + token + ': ' + palette[role] + ';'), theme + ' ' + role);
  }
});

test('mixed light and dark areas use the selected text wherever legible', () => {
  const a = defaultAppearance();
  a.colors.light = {
    background: '#fcf8ff',
    panels: '#200025',
    sidebar: '#fffabc',
    player: '#0a1110',
    text: '#511061',
    secondary: '#41230a',
  };
  const saved = structuredClone(a);
  for (const role of ['background', 'sidebar', 'panels', 'player']) {
    const t = surfaceColors('light', a, role);
    assert.equal(t.bg, a.colors.light[role]);
    if (role === 'background' || role === 'sidebar') {
      assert.equal(t.ink, '#511061');
      assert.equal(t.muted, '#41230a');
    } else {
      assert.ok(contrast(t.bg, t.ink) >= 4.5);
      assert.ok(contrast(t.bg, t.muted) >= 4.5);
    }
  }
  assert.deepEqual(a, saved);
});

test('text stays readable across arbitrary backgrounds and higher contrast preserves the saved shade', () => {
  const a = defaultAppearance();
  for (const highContrast of [true, false]) {
    a.highContrast = highContrast;
    for (let n = 0; n < 256; n++) {
      const gray = '#' + n.toString(16).padStart(2, '0').repeat(3);
      a.colors.sepia = { background: gray, text: gray, secondary: '#7f7ffe' };
      const t = surfaceColors('sepia', a, 'background');
      const min = highContrast ? 7 : 4.5;
      for (const key of ['ink', 'muted', 'accent', 'ring', 'danger']) {
        assert.ok(contrast(t.bg, t[key]) >= min, gray + ' ' + key);
      }
      assert.ok(contrast(t.blue, t.bg) >= 3);
      assert.equal(a.colors.sepia.background, gray);
      if (!highContrast) assert.equal(t.bg, gray);
    }
  }
});
