import test from 'node:test';
import assert from 'node:assert/strict';
import {
  progressPercent,
  duration,
  debounce,
  listeningProgress,
  bookmarkLabel,
} from '../src/utils.js';
test('progress counts earlier chapter durations and completed books', () => {
  const book = { tracks: [{ duration: 100 }, { duration: 300 }, { duration: 100 }] };
  assert.equal(progressPercent(book, { track: 1, position: 150, completed: false }), 50);
  assert.equal(progressPercent(book, { track: 2, position: 0, completed: true }), 100);
  assert.equal(progressPercent(book, { track: 0, position: -40 }), 0);
});
test('search debounce replaces superseded queries', async () => {
  const seen = [];
  const run = debounce((value) => seen.push(value), 20);
  run('pri');
  run('pride');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(seen, ['pride']);
  run('cancel');
  run.cancel();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(seen, ['pride']);
});
test('long recordings retain hours and invalid times remain usable', () => {
  assert.equal(duration(3661), '1:01:01');
  assert.equal(duration(NaN), '0:00');
  assert.equal(duration(7200, true), '2 hr 0 min');
});

test('chapter and card progress show consistent remaining time', () => {
  const book = { duration: 900, tracks: [{ duration: 300 }, { duration: 700 }] };
  assert.deepEqual(listeningProgress(book, { track: 1, position: 200 }), {
    percent: 50,
    label: '50% · 8 min left',
  });
  assert.equal(
    listeningProgress(book, { track: 1, position: 690 }).label,
    '99% · Under 1 min left',
  );
  assert.equal(listeningProgress(book, { track: 0, position: 1 }).label, '<1% · 16 min left');
  assert.equal(listeningProgress(book, { completed: true }).label, 'Finished');
});
test('long Unicode chapter names stay inside the bookmark byte limit with their time intact', () => {
  const label = bookmarkLabel('月🌙'.repeat(100), 3661);
  assert.ok(new TextEncoder().encode(label).length <= 200);
  assert.ok(label.endsWith('… · 1:01:01'));
  assert.equal(bookmarkLabel('The beginning', 67), 'The beginning · 1:07');
});
