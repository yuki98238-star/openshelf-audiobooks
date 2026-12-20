import { call, asset } from './ipc.js';
import { state, speedFor } from './state.js';
import { report } from './ui.js';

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

// WebKitGTK opens a separate output for the first AudioContext. PipeWire
// may restore the paused stream's volume and mute onto that output. Let
// GStreamer finish applying unity gain to the already paused element first.
// No system mixer controls are touched.
let preparingOutput;
export async function prepareOutput(previous) {
  if (!processing() || context) return;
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
  if (!processing()) return;
  if (!context) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) throw new Error('This system WebView does not support voice processing.');
    context = new AudioContext();
  }
  if (context.state === 'suspended') context.resume().catch(report);
}
export function discardNext() {
  serial++;
  if (warmed) {
    warmed.audio.removeAttribute('src');
    warmed.audio.load();
  }
  warmed = preparing = missed = null;
}
function create(source) {
  const audio = document.createElement('audio');
  audio.preload = 'auto';
  if (processing()) audio.crossOrigin = 'anonymous';
  audio.src = source.kind === 'file' ? asset(source.src) : source.src;
  return audio;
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
    warmed = { key, source, audio: create(source) };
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
  return { source, audio: create(source) };
}
export function disconnect() {
  if (!graph) return;
  for (const node of graph.nodes) node.disconnect();
  graph = null;
}
export function connect(audio, muted) {
  disconnect();
  if (!processing()) return;
  wakeAudio();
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
  if (p.trimSilence) nodes.push(analyser);
  const output = context.createGain();
  output.gain.value = muted ? 0 : p.volume;
  nodes.push(output);
  const source = context.createMediaElementSource(audio);
  nodes.unshift(source);
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  nodes.at(-1).connect(context.destination);
  graph = {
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
  if (!p.trimSilence || audio.paused || audio.seeking || audio.readyState < 3) return;
  graph.analyser.getFloatTimeDomainData(graph.buffer);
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
