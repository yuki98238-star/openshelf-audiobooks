import test from 'node:test';
import assert from 'node:assert/strict';
import { outputMonitor } from '../src/playback.js';
import { state } from '../src/state.js';

const silence = new Float32Array(128);
const quiet = Float32Array.of(0, 0.000001);
const context = (time) => ({ state: 'running', currentTime: time / 1000 });

test('a running but silent processor retries from the first missed passage', () => {
  const monitor = outputMonitor();
  for (let ms = 0; ms < 6000; ms += 100)
    assert.equal(monitor.check(43 + ms / 1000, context(ms), silence, ms), undefined);
  assert.equal(monitor.check(49, context(6000), silence, 6000), 43);
});

test('quiet speech and dramatic pauses leave the processor connected', () => {
  const monitor = outputMonitor();
  for (let ms = 0; ms < 20000; ms += 100) {
    const samples = ms === 4000 ? quiet : silence;
    assert.equal(monitor.check(ms / 1000, context(ms), samples, ms), undefined);
  }
});

test('seeking, pausing or buffering clears the previous recovery position', () => {
  const monitor = outputMonitor();
  for (let ms = 0; ms < 5000; ms += 100)
    assert.equal(monitor.check(ms / 1000, context(ms), silence, ms), undefined);
  for (let ms = 5000; ms < 9500; ms += 100)
    assert.equal(monitor.check(88 + ms / 1000, context(ms), silence, ms), undefined);
  monitor.reset();
  for (let ms = 9500; ms < 15500; ms += 100)
    assert.equal(monitor.check(31, context(ms), silence, ms), undefined);
  assert.equal(monitor.check(31, context(15500), silence, 15500), 31);
});

test('a suspended or frozen context cannot keep reporting stale speech as playback', () => {
  for (const state of ['running', 'interrupted', 'suspended', 'closed']) {
    const monitor = outputMonitor();
    const output = { state, currentTime: 1 };
    monitor.check(42, context(0), quiet, 0);
    for (let ms = 100; ms < 3000; ms += 100) {
      if (monitor.check(42, output, quiet, ms) === 42) break;
      assert.ok(ms < 2900, state);
    }
  }
});

test('a preloaded chapter is routed once before loading and stays separate from the current one', async (t) => {
  const events = [];
  const inputs = new Set();
  const node = () => ({
    connect() {},
    disconnect() {},
    frequency: {},
    Q: {},
    gain: {},
  });
  class TestContext {
    state = 'running';
    createMediaElementSource(audio) {
      events.push('route');
      inputs.add(audio);
      return { ...node(), context: this };
    }
    createAnalyser = node;
    createBiquadFilter = node;
    createGain = node;
  }
  const prefs = state.library.preferences;
  t.after(() => {
    state.library.preferences = prefs;
    delete globalThis.isTauri;
    delete globalThis.window;
    delete globalThis.document;
  });
  state.library.preferences = { ...prefs, clarity: true, trimSilence: true };
  globalThis.isTauri = true;
  globalThis.window = {
    AudioContext: TestContext,
    __TAURI_INTERNALS__: {
      invoke: async (_, { track }) => ({ kind: 'stream', src: 'chapter-' + track }),
    },
  };
  globalThis.document = {
    createElement: () => ({
      set src(value) {
        events.push(value);
      },
      load: () => events.push('load'),
      removeAttribute: () => events.push('release'),
    }),
  };
  const engine = await import('../src/audioEngine.js');
  const current = await engine.loadSource('book', 5);
  engine.connect(current, false);
  await engine.prebuffer('book', 6);
  assert.deepEqual(events, ['route', 'chapter-5', 'route', 'chapter-6', 'load']);
  assert.equal(engine.routed(), true);
  const next = await engine.loadSource('book', 6);
  assert.equal(next.audio.crossOrigin, 'anonymous');
  assert.ok(inputs.has(next.audio) && inputs.has(current.audio));
  assert.notEqual(current.input, next.input);
  engine.connect(next, false);
  assert.equal(events.length, 5);
  const plain = engine.direct(next.source);
  engine.connect(plain, false);
  assert.notEqual(plain.audio, next.audio);
  assert.equal(plain.source, next.source);
  assert.equal(engine.routed(), false);
  assert.equal(state.library.preferences.clarity, true);
  assert.equal(events.at(-1), 'chapter-6');
  await engine.prebuffer('book', 7);
  engine.discardNext();
  assert.deepEqual(events.slice(-2), ['release', 'load']);
  // Linux clarity-only playback must go through one media element, even if
  // the preceding chapter was processed using Web Audio.
  state.library.preferences.trimSilence = false;
  window.__TAURI_INTERNALS__.invoke = async () => ({
    kind: 'stream',
    src: 'chapter-7',
    voiceSrc: 'chapter-7?voice',
  });
  await engine.prebuffer('book', 7);
  const voice = await engine.loadSource('book', 7);
  engine.connect(voice, false);
  assert.equal(voice.voice, true);
  assert.equal(engine.routed(), false);
  assert.deepEqual(events.slice(-2), ['chapter-7?voice', 'load']);
  engine.volume(voice.audio, 0.8, true);
  assert.equal(voice.audio.muted, true);
  engine.direct(voice.source);
  assert.equal(events.at(-1), 'chapter-7');
});
