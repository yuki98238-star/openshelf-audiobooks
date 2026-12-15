"""Opt-in smoke check for an isolated Linux Tauri driver and a populated test profile.

Start the driver on a separate session bus with XDG_DATA_HOME pointing to
test-results/qa/data. The copied profile needs a book in progress and a
completed download. This test changes only the test profile.
"""
from pathlib import Path
import json
import time

from native_probe import ROOT, activate, command, js, screenshot, start, wait_for


def run():
    binary = ROOT / 'src-tauri/target/release/openshelf-audiobooks'
    root = ROOT / 'test-results/qa/data/org.folio.audiobooks'
    data = json.loads((root / 'library.json').read_text())
    saved = data['progress'][data['lastBook']]
    pid = start(binary)['capabilities']['webkit:processID']
    wait_for("document.querySelector('.hero-time')")
    activate('[data-route="settings"]')
    assert js("return document.querySelector('main').innerText").find(str(root)) >= 0
    activate('[data-route="discover"]')
    wait_for("document.querySelectorAll('.has-art').length>=8")
    assert not js("return audio.getAttribute('src')")
    assert abs(float(js("return document.querySelector('#seek').value")) - saved['position']) < 0.11
    assert int(js("return document.querySelector('#library-count').textContent")) == len(data['saved'])
    time.sleep(1)
    screenshot("Home.png")
    activate('.hero-controls .glass')
    wait_for("document.querySelector('#chapters-panel .active')")
    assert js("return document.querySelector('#queue-button').getAttribute('aria-expanded')") == 'true'
    activate('#queue-button')
    activate('#duration')
    assert js("return document.querySelector('#duration').textContent").startswith('−')
    activate('#duration')
    for route, name in [('explore','Discover'),('library','My-books'),('downloads','Downloads'),
                        ('bookmarks','Bookmarks'),('history','History')]:
        activate('[data-route="'+route+'"]')
        wait_for("document.querySelector('main').dataset.route==='"+route+"'")
        assert js("return document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth")
        time.sleep(.4)
        screenshot(name+'.png')
    activate('#navigate-back')
    assert js("return document.querySelector('main').dataset.route") == 'bookmarks'
    activate('#navigate-forward')
    assert js("return document.querySelector('main').dataset.route") == 'history'
    activate('#expand-player')
    wait_for("document.querySelector('.playing-chapters .active')")
    time.sleep(.4)
    screenshot("Now-playing.png")
    command('/window/rect',{'width':1040,'height':700})
    activate('[data-route="discover"]')
    time.sleep(.7)
    assert js("return document.querySelector('#player').scrollWidth<=innerWidth && innerWidth===1040")
    screenshot("Compact.png")
    activate('[data-route="settings"]')
    if not js("return document.querySelector('[aria-label=\"Offline mode\"]').checked"):
        activate('[aria-label="Offline mode"]')
    wait_for("document.querySelector('#connection-label').innerText==='Offline mode'")
    js("audio.muted=true")
    activate('[data-route="downloads"]')
    activate('.download-actions .button')
    wait_for("audio.readyState>=3 && !audio.paused")
    start_at = js('return audio.currentTime')
    wait_for(f"audio.currentTime>{start_at+1}")
    activate('#play-pause')
    wait_for('audio.paused')
    paused_at = js('return audio.currentTime')
    assert paused_at>start_at
    print('Advanced downloaded audio while muted and offline',start_at,paused_at)
    assert not js("return document.querySelector('.toast.error')?.innerText")
    activate('#window-close')
    for _ in range(40):
        if not Path('/proc',str(pid)).exists():
            break
        time.sleep(.1)
    assert not Path('/proc',str(pid)).exists()
    updated = json.loads((root / 'library.json').read_text())
    assert abs(updated['progress'][updated['lastBook']]['position']-paused_at)<.15
    print('Closed and saved',updated['lastBook'],paused_at)


if __name__ == '__main__':
    run()
