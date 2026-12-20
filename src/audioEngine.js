import { call, asset } from './ipc.js';
import { state, speedFor } from './state.js';
import { outputMonitor } from './playback.js';

let context,
  graph,
  warmed,
  preparing,
  missed,
  serial = 0;
const processing = () => {
  const p = state.library.preferences;
  return p.clarity || p.leveling || p.trimSilence;
};
function useWebAudio() {
  const { clarity, leveling, trimSilence } = state.library.preferences;
  return leveling || trimSilence || (clarity && !navigator.platform.includes('Linux'));
}

// WebKitGTK opens a separate output for the first AudioContext. PipeWire
// may restore the paused stream's volume and mute onto that output. Let
// GStreamer finish applying unity gain to the already paused element first.
// No system mixer controls are touched.
let preparingOutput;
export async function prepareOutput(previous) {
  if (!useWebAudio() || context) return;
  if (previous.paused && previous.currentSrc && navigator.platform.includes('Linux')) {
    preparingOutput = previous;
    try {
      previous.muted = false;
      previous.volume = 1;
      await new Promise((resolve) => setTimeout(resolve, 150));
    } finally {
      preparingOutput = null;
    }
  }
  wakeAudio();
}
export function wakeAudio() {
  if (!useWebAudio()) return;
  try {
    if (!context || context.state === 'closed') {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      context = new AudioContext();
    }
    if (context.state !== 'running') {
      // A rejected or indefinitely pending resume must not block audio.play().
      // processFrame switches to native playback if the context stays suspended.
      context.resume().catch(() => {});
    }
    return context;
  } catch {
    // The system WebView may have no usable Web Audio output.
    return undefined;
  }
}
export function release(prepared) {
  prepared.input?.disconnect();
  prepared.audio.removeAttribute('src');
  prepared.audio.load();
}
export function discardNext() {
  serial++;
  if (warmed) release(warmed);
  warmed = preparing = missed = null;
}
function create(source, process = processing()) {
  const audio = document.createElement('audio');
  audio.preload = 'auto';
  if (process && source.voiceSrc) {
    // The Linux proxy applies the filter before the media element, so there
    // is no second audio stream and the element owns mute, fade and volume.
    audio.src = source.voiceSrc;
    return { source, audio, voice: true };
  }
  let input;
  if (process) {
    // WebKitGTK can leave an already buffered element silent after rerouting it
    // to Web Audio. Bind it once, before assigning src, even for the next track.
    audio.crossOrigin = 'anonymous';
    try {
      input = wakeAudio()?.createMediaElementSource(audio);
    } catch {
      return create(source, false);
    }
    if (!input) return create(source, false);
  }
  audio.src = source.kind === 'file' ? asset(source.src) : source.src;
  return { source, audio, input };
}
export async function prebuffer(id, track) {
  const key = id + '/' + track;
  if (missed === key || warmed?.key === key || preparing === key) return;
  discardNext();
  const request = serial;
  preparing = key;
  try {
    const source = await call('prepare_track', { id, track, processing: processing() });
    if (request !== serial || (source.kind === 'stream' && state.library.preferences.offline))
      return;
    warmed = { key, ...create(source) };
    warmed.audio.load();
  } catch {
    // Foreground playback retries with the current local/offline state.
    if (request === serial) missed = key;
  } finally {
    if (request === serial) preparing = null;
  }
}
export async function loadSource(id, track) {
  if (warmed?.key === id + '/' + track && !warmed.audio.error) {
    const ready = warmed;
    warmed = null;
    discardNext();
    return ready;
  }
  discardNext();
  const source = await call('prepare_track', { id, track, processing: processing() });
  return create(source);
}
export function disconnect() {
  if (!graph) return;
  for (const node of graph.nodes) node.disconnect();
  graph = null;
}
export function direct(source) {
  // A MediaElementAudioSourceNode owns its element for life. Disconnecting
  // its filters alone cannot restore the element's native audio output.
  return create(source, false);
}
export function connect(prepared, muted) {
  disconnect();
  if (!prepared.input) return;
  const { input } = prepared;
  if (input.context !== context || context.state === 'closed')
    throw new Error('The audio processor was closed.');
  const p = state.library.preferences;
  const nodes = [];
  if (p.clarity) {
    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 80;
    highPass.Q.value = 0.65;
    const presence = context.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2700;
    presence.gain.value = 3;
    presence.Q.value = 0.8;
    nodes.push(highPass, presence);
  }
  if (p.leveling) {
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -23;
    compressor.knee.value = 14;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.32;
    const gain = context.createGain();
    gain.gain.value = 1.35;
    nodes.push(compressor, gain);
  }
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  nodes.push(analyser);
  const output = context.createGain();
  output.gain.value = muted ? 0 : p.volume;
  nodes.push(output);
  nodes.unshift(input);
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  nodes.at(-1).connect(context.destination);
  graph = {
    prepared,
    monitor: outputMonitor(),
    nodes,
    analyser,
    output,
    level: output.gain.value,
    buffer: new Float32Array(analyser.fftSize),
    quietSince: 0,
    heard: false,
  };
}
export function speed(audio, id) {
  const rate = speedFor(id);
  audio.preservesPitch = true;
  if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}
export function routed() {
  return Boolean(graph);
}
// WebKitGTK can report the internal media stream as muted after routing it
// into a MediaElementAudioSourceNode. Control the final output in one place.
export function volume(audio, value, muted, fade = 1) {
  if (audio === preparingOutput && audio.paused) return;
  if (!graph) {
    if (audio.muted !== muted) audio.muted = muted;
    const next = value * fade;
    if (Math.abs(audio.volume - next) > 0.00002) audio.volume = next;
    return;
  }
  const level = muted ? 0 : fade * value;
  if (graph.level === level) return;
  const gain = graph.output.gain;
  gain.cancelScheduledValues(context.currentTime);
  if (muted) gain.setValueAtTime(0, context.currentTime);
  else gain.setTargetAtTime(level, context.currentTime, 0.025);
  graph.level = level;
}
export function processFrame(audio, id) {
  const p = state.library.preferences;
  if (!graph) return;
  if (audio.paused || audio.ended || audio.seeking || audio.readyState < 3 || !graph.level) {
    graph.monitor.reset();
    graph.quietSince = 0;
    return;
  }
  graph.analyser.getFloatTimeDomainData(graph.buffer);
  const retryAt = graph.monitor.check(audio.currentTime, context, graph.buffer);
  if (retryAt !== undefined) return { prepared: graph.prepared, retryAt };
  if (!p.trimSilence) return;
  let energy = 0;
  for (const value of graph.buffer) energy += value * value;
  const quiet = Math.sqrt(energy / graph.buffer.length) < 0.003;
  if (!quiet) {
    graph.heard = true;
    graph.quietSince = 0;
  } else if (!graph.quietSince) graph.quietSince = performance.now();
  // Compress long pauses continuously, without blind seeks across soft consonants.
  const trim = graph.heard && quiet && performance.now() - graph.quietSince > 450;
  const rate = trim ? 3 : speedFor(id);
  if (Math.abs(audio.playbackRate - rate) > 0.001) audio.playbackRate = rate;
}
