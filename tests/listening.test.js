import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  autoRewind,
  chapterOffset,
  sleepGain,
  rates,
  keyFor,
  defaultKeys,
} from '../src/playback.js';
import { listeningProgress } from '../src/utils.js';
test('auto rewind respects short pauses and bounds', () => {
  assert.deepEqual([0, 29, 30, 150, 630, 36000].map(autoRewind), [0, 0, 5, 7, 15, 15]);
});
test('fade reaches silence after ten seconds and never changes saved volume', () => {
  assert.deepEqual([20, 10, 5, 0, -1].map(sleepGain), [1, 1, 0.5, 0, 0]);
});
test('skip crosses several chapter boundaries and stops on unknown durations', () => {
  const ts = [10, 20, 30].map((duration) => ({ duration }));
  assert.deepEqual(chapterOffset(ts, 0, 37), { index: 2, position: 7 });
  assert.deepEqual(chapterOffset(ts, 2, -22), { index: 0, position: 8 });
  assert.deepEqual(chapterOffset(ts, 0, -2), { index: 0, position: 0 });
  assert.deepEqual(chapterOffset(ts, 2, 90), { index: 2, position: 30 });
  ts[1].duration = 0;
  assert.deepEqual(chapterOffset(ts, 2, -22), { index: 2, position: 0 });
});
test('speed choices and remaining time use actual playback speed', () => {
  assert.equal(rates.length, 51);
  assert.equal(rates[0], 0.5);
  assert.equal(rates[13], 1.15);
  assert.equal(rates.at(-1), 3);
  assert.equal(
    listeningProgress({ tracks: [{ duration: 600 }] }, { position: 0, track: 0 }, 2).label,
    '0% · 5 min left',
  );
});
test('keyboard bindings preserve system and search modifiers', () => {
  assert.equal(keyFor({ code: 'ArrowRight', shiftKey: true }), defaultKeys.next);
  assert.equal(keyFor({ code: 'KeyB' }), defaultKeys.bookmark);
  assert.equal(keyFor({ code: 'KeyK', ctrlKey: true }), '');
  assert.equal(keyFor({ code: 'ArrowLeft', altKey: true }), '');
  assert.equal(keyFor({ code: 'Space', metaKey: true }), '');
});
test('theme text, status, accent and primary actions meet AA against base surfaces', () => {
  const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
  function y(hex) {
    const components = hex
      .match(/../g)
      .map((c) => parseInt(c, 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722;
  }
  function ratio(a, b) {
    const l = y(a),
      r = y(b);
    return (Math.max(l, r) + 0.05) / (Math.min(l, r) + 0.05);
  }
  for (const name of ['obsidian', 'light', 'sepia']) {
    const body =
      css.split('[data-theme="' + name + '"]')[1]?.split('}')[0] ||
      css.split("[data-theme='" + name + "']")[1].split('}')[0];
    const colors = Object.fromEntries(
      [...body.matchAll(/--([\w-]+):\s*#([0-9a-f]{6});/g)].map((m) => m.slice(1, 3)),
    );
    for (const bg of ['base', 'side', 'panel', 'raised', 'field', 'glow'])
      for (const fg of ['ink', 'muted', 'dim', 'accent', 'danger']) {
        assert.ok(
          ratio(colors[fg], colors[bg]) >= 4.5,
          [name, fg, bg, ratio(colors[fg], colors[bg])].join(' '),
        );
      }
    assert.ok(ratio('ffffff', colors.button) >= 4.5);
  }
});
