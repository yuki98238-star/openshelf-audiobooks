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
