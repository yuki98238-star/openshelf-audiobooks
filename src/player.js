import { listen } from '@tauri-apps/api/event';
import * as engine from './audioEngine.js';
import { autoRewind, chapterOffset, sleepGain, defaultKeys, keyFor, rates } from './playback.js';
import { changeCollections } from './organization.js';
import { call, native } from './ipc.js';
import { state, remember, speedFor } from './state.js';
import { duration, el, bookmarkLabel } from './utils.js';
import { icon } from './icons.js';
import {
  artwork,
  report,
  toast,
  openModal,
  closeModal,
  clearCover,
  button,
  actions,
} from './ui.js';
export const player = {
  book: null,
  track: 0,
  generation: 0,
  loading: false,
  completed: false,
  sleepAt: 0,
  sleepChapter: false,
  pendingSeek: null,
  source: null,
};
let audio = document.querySelector('#audio');
let muted = false;
let pausedAt = 0,
  suppressRewind = false,
  mediaFailed = false,
  preferenceChain = Promise.resolve();
let listeners;
export function mediaStatus() {
  if (!native || !player.book || mediaFailed) return;
  call('media_status', {
    id: player.book.id,
    track: player.track,
    playing: !audio.paused,
    position: position(),
    volume: muted ? 0 : state.library.preferences.volume,
  }).catch((error) => {
    if (!mediaFailed) report(error);
    mediaFailed = true;
  });
}
function rewindTime(position, elapsed) {
  return Math.max(0, position - (state.library.preferences.smartRewind ? autoRewind(elapsed) : 0));
}
let fade = 1;
function showVolume(value = state.library.preferences.volume) {
  const silent = muted || !value;
  const control = $('#mute');
  control.replaceChildren(icon(silent ? 'mute' : 'volume'));
  control.title = silent ? 'Unmute' : 'Mute';
  control.setAttribute('aria-label', control.title);
  $('#volume').classList.toggle('muted', muted);
}
function setMute(value) {
  muted = value;
  engine.volume(audio, state.library.preferences.volume, muted, fade);
  showVolume();
  mediaStatus();
}
function install(prepared, seek, autoplay) {
  const old = audio;
  listeners?.abort();
  old.pause();
  try {
    engine.connect(prepared, muted);
  } catch {
    engine.release(prepared);
    prepared = engine.direct(prepared.source);
  }
  const p = state.library.preferences;
  if (!prepared.voice && !engine.routed() && (p.clarity || p.leveling || p.trimSilence)) {
    toast('Sound processing was unavailable. Playing this chapter without effects.');
  }
  audio = prepared.audio;
  audio.id = 'audio';
  old.replaceWith(audio);
  old.removeAttribute('src');
  old.load();
  player.source = prepared.source.kind;
  player.pendingSeek = seek;
  engine.speed(audio, player.book.id);
  bindAudio(prepared, autoplay);
  engine.volume(audio, p.volume, muted, fade);
  showVolume();
  if (audio.readyState >= 1) metadataReady();
}

const $ = (selector) => document.querySelector(selector);
let lastSaved = 0,
  saveChain = Promise.resolve(),
  seekDragging = false,
  showRemaining = false;
export async function persistProgress(completed) {
  if (
    !player.book ||
    !player.source ||
    !!audio.error ||
    player.loading ||
    player.pendingSeek !== null ||
    !Number.isFinite(audio.currentTime)
  )
    return saveChain;
  completed ??= player.completed || (audio.ended && player.track === player.book.tracks.length - 1);
  const id = player.book.id,
    progress = {
      track: player.track,
      position: audio.currentTime,
      updatedAt: Math.floor(Date.now() / 1000),
      completed,
    };
  state.library.progress[id] = progress;
  state.library.lastBook = id;
  actions.updateProgress?.(player.book);
  saveChain = saveChain.catch(() => {}).then(() => call('update_progress', { id, progress }));
  await saveChain;
  lastSaved = Date.now();
}
export async function playBook(id, index, position, autoplay = true) {
  const generation = ++player.generation;
  try {
    if (autoplay) engine.wakeAudio();
    if (!audio.ended) await persistProgress();
    if (generation !== player.generation) return;
    player.loading = true;
    audio.pause();
    syncButtons();
    const book = state.books.get(id)?.detailed
      ? state.books.get(id)
      : remember(await call('get_book', { id }));
    if (generation !== player.generation) return;
    const resume = state.library.progress[id];
    const track = index ?? (resume?.completed ? 0 : resume?.track || 0);
    const seek =
      position ?? (index === undefined && !resume?.completed ? resume?.position || 0 : 0);
    if (!book.tracks[track]) throw new Error('This chapter is not available.');
    const prepared = await engine.loadSource(id, track);
    if (generation !== player.generation) {
      engine.release(prepared);
      return;
    }
    if (prepared.source.kind === 'stream' && state.library.preferences.offline) {
      engine.release(prepared);
      throw new Error('This chapter is unavailable offline.');
    }
    player.book = book;
    player.track = track;
    player.loading = false;
    player.completed = !!resume?.completed && index === undefined && !autoplay;
    const target =
      autoplay && index === undefined && resume
        ? rewindTime(seek, Date.now() / 1000 - resume.updatedAt)
        : seek;
    pausedAt = 0;
    install(prepared, target, autoplay);
    syncTime();
    syncMetadata();
    syncButtons();
    if (state.route !== 'discover') actions.playerChanged?.();
    if (autoplay) {
      suppressRewind = false;
      await playCurrent();
      if (generation === player.generation && state.library.queue.includes(id)) {
        await changeCollections((c) => {
          c.queue = c.queue.filter((item) => item !== id);
        });
        actions.playerChanged?.();
      }
    }
  } catch (error) {
    if (generation === player.generation) {
      player.loading = false;
      syncButtons();
      if (error.name !== 'AbortError') report(error);
    }
  }
}
export function syncMetadata() {
  if (!player.book) return;
  const book = state.books.get(player.book.id) || player.book;
  const track = player.track;
  if (!book.tracks[track]) return;
  player.book = book;
  $('#player-title').textContent = book.title;
  $('#player-title').title = book.title;
  $('#player-subtitle').textContent = `${book.tracks[track].title} · ${book.author}`;
  $('#player-subtitle').title = book.tracks[track].title;
  $('#player-art').replaceChildren(artwork(book));
  $('#player-book').disabled = false;
  if (!native && 'mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: book.tracks[track].title,
      artist: book.author,
      album: book.title,
    });
  }
  $('#expand-player').disabled = false;
  mediaStatus();
}
export function syncButtons() {
  const paused = audio.paused || !!audio.error;
  const play = $('#play-pause');
  play.replaceChildren(icon(paused ? 'play' : 'pause'));
  play.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  play.classList.toggle('loading', player.loading);
  play.disabled = player.loading;
  play.title = paused ? 'Play' : 'Pause';
  actions.syncPlaying?.();
  for (const id of [
    'previous-track',
    'rewind',
    'forward',
    'next-track',
    'seek',
    'add-bookmark',
    'queue-button',
  ])
    $(`#${id}`).disabled = !player.book || player.loading;
  if (player.book && !player.loading) {
    $('#previous-track').disabled = player.track === 0 && position() < 3;
    $('#next-track').disabled =
      player.track >= player.book.tracks.length - 1 && !state.library.queue.length;
  }
  $('#speed-button').textContent = speedFor(player.book?.id) + '×';
  for (const [key, label] of [
    ['rewind', 'Back'],
    ['forward', 'Forward'],
  ]) {
    const button = $('#' + key),
      seconds = state.library.preferences[key] || (key === 'rewind' ? 15 : 30);
    button.querySelector('text').textContent = seconds;
    button.title = label + ' ' + seconds + ' seconds';
    button.setAttribute('aria-label', button.title);
  }
}
function position() {
  return player.pendingSeek ?? audio.currentTime;
}
function syncTime() {
  const total =
    player.source && Number.isFinite(audio.duration)
      ? audio.duration
      : player.book?.tracks[player.track]?.duration || 0;
  if (!seekDragging) {
    $('#seek').max = total || 100;
    $('#seek').value = position();
    $('#seek').style.setProperty('--fill', `${total ? (position() / total) * 100 : 0}%`);
  }
  if (!seekDragging) $('#elapsed').textContent = duration(position());
  if (player.book && !player.loading) {
    $('#previous-track').disabled = player.track === 0 && position() < 3;
    actions.updateProgress?.(player.book, position(), player.track);
  }
  $('#duration').textContent = showRemaining
    ? '−' + duration(Math.max(0, total - position()) / speedFor(player.book?.id))
    : duration(total);
  $('#seek').setAttribute('aria-valuetext', duration(position()) + ' of ' + duration(total));
  $('#duration').disabled = !player.book;
}
export function setPreferences(patch) {
  const update = preferenceChain.then(() => savePreferences(patch));
  preferenceChain = update.catch(() => {});
  return update;
}
async function savePreferences(patch) {
  const previous = state.library.preferences;
  const rebuild = ['clarity', 'leveling', 'trimSilence'].some(
    (k) => k in patch && patch[k] !== previous[k],
  );
  const playing = !audio.paused;
  let localReady = false;
  if ('offline' in patch || rebuild || 'autoplay' in patch) engine.discardNext();
  const wasOffline = state.library.preferences.offline;
  const next = { ...state.library.preferences, ...patch };
  if (next.offline && !wasOffline && player.source === 'stream') {
    audio.pause();
    await persistProgress();
    player.pendingSeek = position();
    localReady = downloaded();
    player.source = null;
    engine.disconnect();
    audio.removeAttribute('src');
    audio.load();
    syncTime();
  }
  await call('set_preferences', { preferences: next });
  state.library.preferences = next;
  if ('appearance' in patch) {
    actions.preferencesChanged?.(patch);
    return;
  }
  if (wasOffline && !next.offline) state.books.forEach((book) => clearCover(book.id));
  engine.volume(audio, next.volume, muted, fade);
  showVolume();
  engine.speed(audio, player.book?.id);
  if (localReady || (rebuild && player.book && player.source)) {
    if (rebuild && !engine.routed()) {
      audio.pause();
      const generation = player.generation;
      player.loading = true;
      syncButtons();
      try {
        await engine.prepareOutput(audio);
      } finally {
        if (generation === player.generation) {
          player.loading = false;
          syncButtons();
        }
      }
      if (generation !== player.generation) return;
    }
    await playBook(player.book.id, player.track, position(), playing);
  }
  if ('offline' in patch) state.editions.clear();
  if ('globalKeys' in patch || ('shortcuts' in patch && next.globalKeys)) {
    try {
      await call('configure_keys');
    } catch (error) {
      state.library.preferences = { ...next, globalKeys: false };
      await call('set_preferences', { preferences: state.library.preferences });
      actions.preferencesChanged?.();
      throw error;
    }
  }
  $('#volume').value = next.volume;
  $('#volume').style.setProperty('--fill', `${next.volume * 100}%`);
  syncButtons();
  actions.preferencesChanged?.(patch);
  syncTime();
  mediaStatus();
}
export function pause() {
  audio.pause();
}
async function playCurrent() {
  const current = audio;
  try {
    await current.play();
  } catch (error) {
    // A failed media request also fires 'error', which handles the fallback.
    if (current === audio && !current.error && error.name !== 'AbortError') throw error;
  }
}
export async function togglePlay() {
  if (!player.book) {
    if (state.route === 'discover' && document.querySelector('.hero [data-play-id]')) {
      document.querySelector('.hero [data-play-id]').click();
      return;
    }
    actions.navigate('discover');
    toast('Choose a book to begin listening.');
    return;
  }
  if (player.loading) return;
  if (player.completed) return playBook(player.book.id, 0, 0);
  if (audio.ended && player.track < player.book.tracks.length - 1)
    return playBook(player.book.id, player.track + 1);
  if (!player.source || audio.error) {
    const time = suppressRewind
      ? position()
      : rewindTime(
          position(),
          Date.now() / 1000 -
            (state.library.progress[player.book.id]?.updatedAt || Date.now() / 1000),
        );
    suppressRewind = false;
    await playBook(player.book.id, player.track, time);
    return;
  }
  if (audio.paused) {
    try {
      engine.wakeAudio();
      if (pausedAt && !suppressRewind)
        audio.currentTime = rewindTime(position(), (Date.now() - pausedAt) / 1000);
      suppressRewind = false;
      await playCurrent();
    } catch (error) {
      report(error);
    }
  } else audio.pause();
}
function seekBy(seconds, cross = true) {
  if (!player.book || player.loading) return;
  suppressRewind = true;
  if (cross && (position() + seconds < 0 || position() + seconds > Number($('#seek').max))) {
    const next = chapterOffset(player.book.tracks, player.track, position() + seconds);
    if (next.index !== player.track)
      return playBook(player.book.id, next.index, next.position, !audio.paused);
  }
  const value = Math.min(Number($('#seek').max), Math.max(0, position() + seconds));
  player.completed = false;
  if (!player.source || player.pendingSeek !== null || audio.error) {
    player.pendingSeek = value;
    syncTime();
    const id = player.book.id;
    const progress = {
      track: player.track,
      position: value,
      updatedAt: Math.floor(Date.now() / 1000),
      completed: false,
    };
    state.library.progress[id] = progress;
    saveChain = saveChain.catch(() => {}).then(() => call('update_progress', { id, progress }));
    saveChain.catch(report);
  } else {
    audio.currentTime = value;
    syncTime();
    persistProgress().catch(report);
  }
}
export async function bookmark() {
  if (!player.book) return;
  try {
    const mark = await call('set_bookmark', {
      bookmark: {
        id: '',
        bookId: player.book.id,
        track: player.track,
        position: position(),
        label: bookmarkLabel(player.book.tracks[player.track].title, position()),
      },
    });
    state.library.bookmarks.push(mark);
    toast('This moment is bookmarked.');
    actions.bookmarksChanged?.();
  } catch (error) {
    report(error);
  }
}
function chooseSpeed() {
  const modal = openModal('Playback speed');
  const id = player.book?.id;
  const current = speedFor(id);
  const slider = el('input');
  slider.type = 'range';
  slider.min = rates[0];
  slider.max = 3;
  slider.step = 0.05;
  slider.value = current;
  slider.setAttribute('aria-label', 'Playback speed');
  const value = el('output', 'speed-readout');
  const choices = el('div', 'modal-menu');
  const local = el('input');
  local.type = 'checkbox';
  local.checked = !!state.library.rates[id];
  slider.oninput = () => {
    value.textContent = Number(slider.value) + '×';
    slider.style.setProperty('--fill', (Number(slider.value) - 0.5) * 40 + '%');
    for (const choice of choices.children)
      choice.classList.toggle('selected', choice.textContent === value.textContent);
  };
  for (const rate of [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    const item = el('button', '', rate + '×');
    item.onclick = () => {
      slider.value = rate;
      slider.oninput();
    };
    choices.append(item);
  }
  slider.oninput();
  modal.append(value, slider, choices);
  if (id) {
    const label = el('label', 'check-label');
    label.append(local, document.createTextNode('Remember this speed for this book only'));
    modal.append(label);
  }
  const buttons = el('div', 'modal-actions');
  async function apply(reset = false) {
    const rate = Number(slider.value);
    if (id && (local.checked || state.library.rates[id])) {
      await changeCollections((c) => {
        if (local.checked && !reset) c.rates[id] = rate;
        else delete c.rates[id];
      });
    }
    if (!local.checked && !reset) await setPreferences({ rate });
    engine.speed(audio, id);
    syncButtons();
    syncTime();
    actions.playerChanged?.();
    closeModal();
  }
  if (state.library.rates[id]) buttons.append(button('Use default', 'reset', () => apply(true)));
  buttons.append(button('Apply', 'check', () => apply(), 'primary'));
  modal.append(buttons);
}
function sleepMenu() {
  const modal = openModal('Sleep timer');
  modal.append(
    el(
      'p',
      '',
      player.sleepAt
        ? duration((player.sleepAt - Date.now()) / 1000) + ' remaining'
        : player.sleepChapter
          ? 'Playback will pause at the end of this chapter.'
          : 'Choose when to pause playback.',
    ),
  );

  const menu = el('div', 'modal-menu');
  for (const minutes of [0, 15, 30, 45, 60]) {
    const choice = el('button', '', minutes ? `After ${minutes} minutes` : 'Turn off sleep timer');
    choice.classList.toggle('selected', !minutes && !player.sleepChapter && !player.sleepAt);
    choice.onclick = () => {
      player.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
      player.sleepChapter = false;
      $('#sleep-button').classList.toggle('active', !!minutes);
      toast(minutes ? `Sleep timer set for ${minutes} minutes.` : 'Sleep timer turned off.');
      closeModal();
    };
    menu.append(choice);
  }
  const chapter = el('button', '', 'At the end of this chapter');
  chapter.classList.toggle('selected', player.sleepChapter);
  chapter.onclick = () => {
    player.sleepAt = 0;
    player.sleepChapter = true;
    $('#sleep-button').classList.add('active');
    toast('Playback will pause after this chapter.');
    closeModal();
  };
  menu.append(chapter);
  modal.append(menu);
  const custom = el('form', 'modal-actions');
  const input = el('input');
  input.type = 'number';
  input.min = 1;
  input.max = 1440;
  input.required = true;
  input.placeholder = 'Custom minutes';
  input.setAttribute('aria-label', 'Custom minutes');
  const start = el('button', 'button secondary', 'Set timer');
  start.type = 'submit';
  custom.append(input, start);
  custom.onsubmit = (e) => {
    e.preventDefault();
    player.sleepAt = Date.now() + Number(input.value) * 60000;
    player.sleepChapter = false;
    $('#sleep-button').classList.add('active');
    closeModal();
  };
  modal.append(custom, el('p', 'timer-hint', 'Volume fades over the last 10 seconds.'));
}
function downloaded() {
  return state.downloads.some(
    (job) => job.bookId === player.book?.id && job.chapters[player.track]?.complete,
  );
}
export function downloadsChanged() {
  engine.discardNext();
  if (!player.loading && player.source === 'stream' && downloaded()) {
    playBook(player.book.id, player.track, position(), !audio.paused);
  }
}
function advance() {
  if (!player.book) return;
  if (player.track + 1 < player.book.tracks.length)
    return playBook(player.book.id, player.track + 1);
  if (state.library.queue.length) return playBook(state.library.queue[0]);
}
export function setupPlayer() {
  $('#play-pause').onclick = togglePlay;
  $('#rewind').onclick = () => seekBy(-state.library.preferences.rewind);
  $('#forward').onclick = () => seekBy(state.library.preferences.forward);
  $('#previous-track').onclick = () =>
    position() > 3 ? seekBy(-position()) : playBook(player.book.id, Math.max(0, player.track - 1));
  $('#next-track').onclick = advance;
  $('#player-book').onclick = $('#expand-player').onclick = () => actions.expand();
  $('#queue-button').onclick = () => actions.showChapters();
  $('#mute').onclick = () => {
    if (!state.library.preferences.volume) {
      setMute(false);
      setPreferences({ volume: 0.5 }).catch(report);
    } else setMute(!muted);
  };
  $('#speed-button').onclick = chooseSpeed;
  $('#sleep-button').onclick = sleepMenu;
  $('#add-bookmark').onclick = bookmark;
  $('#duration').onclick = () => {
    showRemaining = !showRemaining;
    $('#duration').title = showRemaining ? 'Show chapter duration' : 'Show time remaining';
    $('#duration').setAttribute('aria-label', $('#duration').title);
    syncTime();
  };
  $('#seek').onpointermove = (event) => {
    if (!player.book || player.loading) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = Math.min(rect.width, Math.max(0, event.clientX - rect.left));
    const bubble = $('#seek-preview');
    bubble.textContent = duration((offset / rect.width) * Number(event.currentTarget.max));
    bubble.style.left = offset + 'px';
    bubble.hidden = false;
  };
  $('#seek').onpointerleave = () => ($('#seek-preview').hidden = true);
  $('#seek').addEventListener('input', () => {
    seekDragging = true;
    $('#elapsed').textContent = duration(Number($('#seek').value));
    $('#seek').style.setProperty('--fill', `${($('#seek').value / $('#seek').max) * 100}%`);
  });
  $('#seek').addEventListener('change', () => {
    seekDragging = false;
    seekBy(Number($('#seek').value) - position(), false);
  });
  $('#volume').addEventListener('input', () => {
    muted = false;
    const value = Number($('#volume').value);
    engine.volume(audio, value, muted, fade);
    showVolume(value);
    $('#volume').style.setProperty('--fill', value * 100 + '%');
  });
  $('#volume').addEventListener('change', () =>
    setPreferences({ volume: Number($('#volume').value) }).catch(report),
  );
  bindAudio();
  setInterval(tick, 100);
  document.addEventListener('keydown', (event) => {
    if (
      event.defaultPrevented ||
      event.target.closest?.('input,textarea,select,[contenteditable],dialog') ||
      $('#modal').open
    )
      return;
    const code = keyFor(event);
    if (!code || (code === 'Space' && event.target.matches?.('button:focus-visible,summary')))
      return;
    const action = Object.entries({ ...defaultKeys, ...state.library.preferences.shortcuts }).find(
      ([, key]) => key === code,
    )?.[0];
    if (!action) return;
    event.preventDefault();
    if (!event.repeat || ['back', 'forward', 'up', 'down'].includes(action)) dispatch(action);
  });
  if (native)
    listen('media-action', ({ payload: [name, value] }) => dispatch(name, value)).catch(report);
  actions.coverReady = mediaStatus;
  syncButtons();
}
function dispatch(action, value) {
  if (!state.initialized) return;
  const volume = (v) => {
    setMute(false);
    setPreferences({ volume: Math.min(1, Math.max(0, v)) }).catch(report);
  };
  const commands = {
    play: () => {
      if (audio.paused) togglePlay();
    },
    pause,
    toggle: togglePlay,
    back: () => $('#rewind').click(),
    forward: () => $('#forward').click(),
    up: () => volume(state.library.preferences.volume + 0.05),
    down: () => volume(state.library.preferences.volume - 0.05),
    next: advance,
    previous: () => {
      if (player.book) playBook(player.book.id, Math.max(0, player.track - 1));
    },
    volume: () => volume(value),
    bookmark,
    seek: () => seekBy(value),
    position: () => seekBy(value - position(), false),
    notificationError: () => toast('Desktop notifications are unavailable.', true),
  };
  commands[action]?.();
}
function metadataReady() {
  if (!player.source) return;
  engine.volume(audio, state.library.preferences.volume, muted, fade);
  if (player.pendingSeek !== null) {
    audio.currentTime = Math.min(
      player.pendingSeek,
      Number.isFinite(audio.duration) ? Math.max(0, audio.duration - 0.1) : player.pendingSeek,
    );
    player.pendingSeek = null;
  }
  syncTime();
  persistProgress().catch(report);
  if (state.route === 'discover') actions.playerChanged?.();
}
function bindAudio(prepared, autoplay = false) {
  listeners = new AbortController();
  const on = (event, handler) =>
    audio.addEventListener(event, handler, { signal: listeners.signal });
  on('loadedmetadata', metadataReady);
  on('seeked', mediaStatus);
  on('timeupdate', () => {
    syncTime();
    if (
      player.book &&
      !audio.paused &&
      !player.sleepChapter &&
      state.library.preferences.autoplay &&
      audio.duration - position() < 20 &&
      player.book.tracks[player.track + 1]
    )
      engine.prebuffer(player.book.id, player.track + 1);
    if (Date.now() - lastSaved > 10000 && !audio.paused && !player.loading) {
      lastSaved = Date.now();
      persistProgress().catch(report);
    }
  });
  on('play', () => {
    autoplay = true;
    engine.volume(audio, state.library.preferences.volume, muted, fade);
    player.completed = false;
    syncButtons();
    pausedAt = 0;
    mediaStatus();
  });
  on('pause', () => {
    if (!audio.error) autoplay = false;
    syncButtons();
    persistProgress().catch(report);
    pausedAt = Date.now();
    suppressRewind = false;
    mediaStatus();
  });
  on('waiting', () => $('#play-pause').classList.add('loading'));
  on('playing', () => {
    engine.volume(audio, state.library.preferences.volume, muted, fade);
    $('#play-pause').classList.remove('loading');
  });
  on('error', () => {
    if (!player.source || player.loading) return;
    if (prepared?.voice) {
      // No retry loop: the new element uses the original, unfiltered MP3.
      const target = position();
      install(engine.direct(prepared.source), target, autoplay);
      syncTime();
      syncButtons();
      if (autoplay) playCurrent().catch(report);
      return;
    }
    player.loading = false;
    audio.pause();
    syncButtons();
    if (audio.getAttribute('src'))
      report(
        new Error(
          'This chapter could not be played. Check your connection, then choose Play to retry, or use a completed download.',
        ),
      );
  });
  on('ended', async () => {
    const generation = player.generation;
    const final = player.track === player.book.tracks.length - 1;
    player.completed = final;
    persistProgress(final).catch(report);
    if (generation !== player.generation) return;
    if (player.sleepChapter) {
      player.sleepChapter = false;
      $('#sleep-button').classList.remove('active');
      actions.playerChanged?.();
      return;
    }
    if (state.library.preferences.autoplay && (!final || state.library.queue.length))
      await advance();
    else if (final) toast('You’ve reached the end of this book.');
    actions.playerChanged?.();
  });
}
function tick() {
  if (!state.initialized) return;
  const timer = $('#sleep-button .timer');
  const left = player.sleepAt
    ? (player.sleepAt - Date.now()) / 1000
    : player.sleepChapter && Number.isFinite(audio.duration)
      ? (audio.duration - audio.currentTime) / audio.playbackRate
      : Infinity;
  const label = player.sleepAt ? duration(Math.max(0, left)) : '';
  if (timer.textContent !== label) timer.textContent = label;
  const hint = player.sleepAt
    ? 'Sleep in ' + label
    : player.sleepChapter
      ? 'Sleep after this chapter'
      : 'Sleep timer';
  if ($('#sleep-button').title !== hint) {
    $('#sleep-button').title = hint;
    $('#sleep-button').setAttribute('aria-label', hint);
  }
  if (player.sleepAt && left <= 0) {
    audio.pause();
    player.sleepAt = 0;
    $('#sleep-button').classList.remove('active');
    toast('Your sleep timer has ended.');
  }
  fade = player.sleepAt || player.sleepChapter ? sleepGain(left) : 1;
  if (!$('#volume').matches(':active'))
    engine.volume(audio, state.library.preferences.volume, muted, fade);
  if (!player.source || player.loading || player.pendingSeek !== null) return;
  const recovery = engine.processFrame(audio, player.book.id);
  if (recovery) {
    // Reuse this chapter's protected URL. The new element has no processing
    // graph, so it cannot re-enter recovery or change the saved preferences.
    install(engine.direct(recovery.prepared.source), recovery.retryAt, true);
    syncTime();
    playCurrent().catch(report);
  }
}
export async function settle() {
  await preferenceChain;
  await persistProgress();
  await saveChain;
}
export async function setFinished(book, finished) {
  if (player.book?.id === book.id) {
    ++player.generation;
    audio.pause();
    listeners?.abort();
    engine.discardNext();
    engine.disconnect();
    player.source = null;
    player.loading = false;
    audio.removeAttribute('src');
    audio.load();
    player.pendingSeek = 0;
    player.track = 0;
    player.completed = finished;
    syncMetadata();
    syncButtons();
    syncTime();
  }
  await saveChain.catch(() => {});
  if (finished) {
    const track = book.tracks.length - 1;
    const progress = {
      track,
      position: book.tracks[track].duration || 0,
      updatedAt: Math.floor(Date.now() / 1000),
      completed: true,
    };
    await call('update_progress', { id: book.id, progress, manual: true });
    state.library.progress[book.id] = progress;
  } else {
    await call('reset_progress', { id: book.id });
    delete state.library.progress[book.id];
  }
  actions.render();
  toast(finished ? 'Marked as finished.' : 'Progress reset.');
}
export function restorePlayer() {
  const { preferences, lastBook, progress } = state.library;
  if (native) call('configure_keys').catch(report);
  engine.volume(audio, preferences.volume, muted);
  showVolume();
  audio.defaultPlaybackRate = preferences.rate;
  $('#volume').value = preferences.volume;
  $('#volume').style.setProperty('--fill', preferences.volume * 100 + '%');
  const book = state.books.get(lastBook);
  const saved = progress[lastBook];
  if (book?.tracks[saved?.track]) {
    player.book = book;
    player.track = saved.track;
    player.completed = saved.completed;
    player.pendingSeek = saved.position;
    syncMetadata();
    syncTime();
  }
  syncButtons();
}
