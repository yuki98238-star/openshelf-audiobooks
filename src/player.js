import { call, asset } from './ipc.js';
import { state, remember } from './state.js';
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
const audio = document.querySelector('#audio');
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
    await persistProgress();
    if (generation !== player.generation) return;
    audio.pause();
    player.loading = true;
    syncButtons();
    const book = remember(await call('get_book', { id }));
    if (generation !== player.generation) return;
    const resume = state.library.progress[id];
    const track = index ?? (resume?.completed ? 0 : resume?.track || 0);
    const seek =
      position ?? (index === undefined && !resume?.completed ? resume?.position || 0 : 0);
    if (!book.tracks[track]) throw new Error('This chapter is not available.');
    const source = await call('prepare_track', { id, track });
    if (generation !== player.generation) return;
    player.book = book;
    player.track = track;
    player.source = source.kind;
    player.pendingSeek = seek;
    player.loading = false;
    player.completed = !!resume?.completed && index === undefined && !autoplay;
    audio.src = source.kind === 'file' ? asset(source.src) : source.src;
    audio.defaultPlaybackRate = state.library.preferences.rate;
    audio.volume = state.library.preferences.volume;
    audio.load();
    audio.playbackRate = state.library.preferences.rate;
    syncTime();
    syncMetadata();
    syncButtons();
    if (state.route !== 'discover') actions.playerChanged?.();
    if (autoplay) await audio.play();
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
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: book.tracks[track].title,
      artist: book.author,
      album: book.title,
    });
  }
  $('#expand-player').disabled = false;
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
    $('#next-track').disabled = player.track >= player.book.tracks.length - 1;
  }
  $('#speed-button').textContent = `${state.library.preferences.rate}×`;
}
function position() {
  return player.pendingSeek ?? audio.currentTime;
}
function syncTime() {
  const total = Number.isFinite(audio.duration)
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
    ? '−' + duration(Math.max(0, total - position()))
    : duration(total);
  $('#seek').setAttribute('aria-valuetext', duration(position()) + ' of ' + duration(total));
  $('#duration').disabled = !player.book;
}
export async function setPreferences(patch) {
  const wasOffline = state.library.preferences.offline;
  const next = { ...state.library.preferences, ...patch };
  if (next.offline && !wasOffline && player.source === 'stream') {
    audio.pause();
    await persistProgress();
    player.pendingSeek = position();
    player.source = null;
    audio.removeAttribute('src');
    audio.load();
    syncTime();
  }
  await call('set_preferences', { preferences: next });
  state.library.preferences = next;
  if (wasOffline && !next.offline) state.books.forEach((book) => clearCover(book.id));
  audio.volume = next.volume;
  audio.defaultPlaybackRate = next.rate;
  audio.playbackRate = next.rate;
  $('#volume').value = next.volume;
  $('#volume').style.setProperty('--fill', `${next.volume * 100}%`);
  syncButtons();
  actions.preferencesChanged?.();
}
export function pause() {
  audio.pause();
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
    await playBook(player.book.id, player.track, position());
    return;
  }
  if (audio.paused) {
    try {
      await audio.play();
    } catch (error) {
      report(error);
    }
  } else audio.pause();
}
function seekBy(seconds) {
  if (!player.book || player.loading) return;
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
  modal.append(el('p', '', 'Choose a playback speed. Your preference is saved for every book.'));
  const menu = el('div', 'modal-menu');
  for (const rate of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    const choice = el(
      'button',
      rate === state.library.preferences.rate ? 'selected' : '',
      `${rate}×${rate === 1 ? ' · Original speed' : ''}`,
    );
    choice.onclick = async () => {
      try {
        await setPreferences({ rate });
        closeModal();
      } catch (error) {
        report(error);
      }
    };
    menu.append(choice);
  }
  modal.append(menu);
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
}
export function setupPlayer() {
  $('#play-pause').onclick = togglePlay;
  $('#rewind').onclick = () => seekBy(-15);
  $('#forward').onclick = () => seekBy(30);
  $('#previous-track').onclick = () =>
    position() > 3 ? seekBy(-position()) : playBook(player.book.id, Math.max(0, player.track - 1));
  $('#next-track').onclick = () => playBook(player.book.id, player.track + 1);
  $('#player-book').onclick = $('#expand-player').onclick = () => actions.expand();
  $('#queue-button').onclick = () => actions.showChapters();
  audio.addEventListener('volumechange', () => {
    const muted = audio.muted || !audio.volume;
    $('#mute').replaceChildren(icon(muted ? 'mute' : 'volume'));
    $('#mute').title = muted ? 'Unmute' : 'Mute';
    $('#mute').setAttribute('aria-label', $('#mute').title);
    $('#volume').classList.toggle('muted', audio.muted);
  });
  $('#mute').onclick = () => {
    if (!audio.volume) {
      audio.muted = false;
      setPreferences({ volume: 0.5 }).catch(report);
    } else audio.muted = !audio.muted;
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
    seekBy(Number($('#seek').value) - position());
  });
  $('#volume').addEventListener('input', () => {
    audio.muted = false;
    audio.volume = Number($('#volume').value);
    $('#volume').style.setProperty('--fill', `${audio.volume * 100}%`);
  });
  $('#volume').addEventListener('change', () =>
    setPreferences({ volume: audio.volume }).catch(report),
  );
  audio.addEventListener('loadedmetadata', () => {
    if (!player.source) return;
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
  });
  audio.addEventListener('timeupdate', () => {
    syncTime();
    if (Date.now() - lastSaved > 10000 && !audio.paused && !player.loading) {
      lastSaved = Date.now();
      persistProgress().catch(report);
    }
  });
  audio.addEventListener('play', () => {
    player.completed = false;
    syncButtons();
    navigator.mediaSession && (navigator.mediaSession.playbackState = 'playing');
  });
  audio.addEventListener('pause', () => {
    syncButtons();
    persistProgress().catch(report);
    navigator.mediaSession && (navigator.mediaSession.playbackState = 'paused');
  });
  audio.addEventListener('waiting', () => $('#play-pause').classList.add('loading'));
  audio.addEventListener('playing', () => $('#play-pause').classList.remove('loading'));
  audio.addEventListener('error', () => {
    if (!player.source || player.loading) return;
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
  audio.addEventListener('ended', async () => {
    const generation = player.generation;
    const final = player.track === player.book.tracks.length - 1;
    player.completed = final;
    await persistProgress(final).catch(report);
    if (generation !== player.generation) return;
    if (player.sleepChapter) {
      player.sleepChapter = false;
      $('#sleep-button').classList.remove('active');
      actions.playerChanged?.();
      return;
    }
    if (!final && state.library.preferences.autoplay) playBook(player.book.id, player.track + 1);
    else if (final) toast('You’ve reached the end of this book.');
    actions.playerChanged?.();
  });
  setInterval(() => {
    const timer = $('#sleep-button .timer');
    timer.textContent = player.sleepAt ? duration((player.sleepAt - Date.now()) / 1000) : '';
    $('#sleep-button').title = player.sleepAt
      ? 'Sleep in ' + duration((player.sleepAt - Date.now()) / 1000)
      : player.sleepChapter
        ? 'Sleep after this chapter'
        : 'Sleep timer';
    if (player.sleepAt && Date.now() >= player.sleepAt) {
      audio.pause();
      player.sleepAt = 0;
      $('#sleep-button').classList.remove('active');
      timer.textContent = '';
      toast('Your sleep timer has ended.');
    }
  }, 1000);
  document.addEventListener('keydown', (event) => {
    const editing = event.target.closest('input,textarea,select,[contenteditable]');
    if (
      editing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      document.querySelector('dialog[open]')
    )
      return;
    if (event.code === 'Space') {
      if (event.target.matches('button:focus-visible')) return;
      event.preventDefault();
      togglePlay();
    }
    if (event.code === 'ArrowLeft') {
      event.preventDefault();
      seekBy(-15);
    }
    if (event.code === 'ArrowRight') {
      event.preventDefault();
      seekBy(30);
    }
  });
  if ('mediaSession' in navigator) {
    for (const [name, handler] of Object.entries({
      play: () => {
        if (audio.paused) togglePlay();
      },
      pause: () => audio.pause(),
      previoustrack: () => $('#previous-track').click(),
      nexttrack: () => $('#next-track').click(),
      seekbackward: () => seekBy(-15),
      seekforward: () => seekBy(30),
      seekto: (event) => {
        if (Number.isFinite(event.seekTime)) seekBy(event.seekTime - audio.currentTime);
      },
    })) {
      try {
        navigator.mediaSession.setActionHandler(name, handler);
      } catch {}
    }
  }
  syncButtons();
}
export function restorePlayer() {
  const { preferences, lastBook, progress } = state.library;
  audio.volume = preferences.volume;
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
