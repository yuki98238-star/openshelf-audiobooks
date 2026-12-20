"""Opt-in Linux playback check. See docs/native-validation.md for setup."""
from array import array
import json
import os
from pathlib import Path
import subprocess
import time

from native_probe import ROOT, activate, js, start, wait_for


def peak(sink):
    # Only capture the disposable sink. Never default to a microphone.
    result = subprocess.run([
        'timeout', '2', 'parec', '--device=' + sink + '.monitor',
        '--latency-msec=35', '--format=s16le', '--rate=22050', '--channels=1', '--raw',
    ], stdout=subprocess.PIPE, check=False)
    samples = array('h', result.stdout)
    assert result.returncode == 124 and len(samples) > 22050, 'No audio monitor data'
    return max(map(abs, samples))


def run():
    sink = os.environ['PULSE_SINK']
    assert sink.startswith('openshelf_qa_')
    sinks = json.loads(subprocess.check_output(['pactl', '-f', 'json', 'list', 'sinks']))
    assert any(s['name'] == sink for s in sinks)
    data = Path(os.environ['XDG_DATA_HOME']).resolve()
    assert data.is_relative_to((ROOT / 'test-results').resolve())
    library = data / 'org.folio.audiobooks' / 'library.json'
    saved = json.loads(library.read_bytes())
    prefs = saved['preferences']
    assert prefs['offline'] and prefs['autoplay'] and prefs['volume'] > 0
    assert not prefs.get('leveling', False) and not prefs.get('trimSilence', False)
    book = saved['lastBook']
    track = saved['progress'][book]['track']
    assert track + 1 < len(saved['books'][book]['tracks'])
    pid = start(ROOT / 'src-tauri/target/release/openshelf-audiobooks')['capabilities']['webkit:processID']
    try:
        wait_for('document.querySelector(".hero-time")')
        activate('[data-route="settings"]')
        wait_for("document.querySelector('main').innerText.includes(" + json.dumps(str(data)) + ")")
        if not js("return document.querySelector('#pref-clarity').checked"):
            activate('#pref-clarity')
        wait_for("document.querySelector('#pref-clarity:checked:enabled')")
        activate('#play-pause')
        wait_for("audio.readyState >= 3 && !audio.paused && !audio.seeking && audio.duration > 20")
        js("""
            window.previousChapter = audio;
            const seek = document.querySelector('#seek');
            seek.value = audio.duration - 8;
            seek.dispatchEvent(new Event('input'));
            seek.dispatchEvent(new Event('change'));
        """)
        wait_for('audio !== window.previousChapter && audio.readyState >= 3 && !audio.paused')
        wait_for('audio.currentTime > 0.25', timeout=5)
        assert peak(sink) > 100, 'Silent chapter after autoplay'
        assert js("return audio.currentSrc.endsWith('?voice')"), 'Effects were bypassed'
        activate('#mute')
        time.sleep(.4)
        assert peak(sink) == 0, 'Mute leaked audio'
        activate('#mute')
        assert peak(sink) > 100, 'Unmute did not restore audio'
        activate('#play-pause')
        wait_for('audio.paused')
        position = js('return audio.currentTime')
    finally:
        activate('#window-close')
        for _ in range(60):
            if not Path('/proc', str(pid)).exists():
                break
            time.sleep(.1)
        assert not Path('/proc', str(pid)).exists(), 'App failed to exit'
    progress = json.loads(library.read_bytes())['progress'][book]
    assert progress['track'] == track + 1 and abs(progress['position'] - position) < .2
    print('Voice clarity, autoplay, signal, mute, unmute and saved position passed.')


if __name__ == '__main__':
    run()
