"""Native Tauri WebDriver helpers; requires tauri-driver on port 4446.

Uses the actual WebKitGTK window and Rust IPC without a browser preview or mocks.
Wayland WebDriver clicks can report unsupported operation after dispatch.
activate() explicitly uses DOM activation; physical input is verified separately.
"""
import base64
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / 'test-results'
SESSION_FILE = RESULTS / 'native-session.json'


def request(path, payload=None, method=None):
    req = urllib.request.Request(
        'http://127.0.0.1:4446' + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={'Content-Type': 'application/json'}, method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            result = json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(error.read().decode()) from error
    value = result.get('value')
    if isinstance(value, dict) and isinstance(value.get('error'), str):
        raise RuntimeError(value)
    return value


def session():
    return json.loads(SESSION_FILE.read_text())['value']['sessionId']


def start(binary=None):
    if SESSION_FILE.exists():
        try:
            command('', method='DELETE')
        except RuntimeError:
            pass
    value = request('/session', {'capabilities': {'alwaysMatch': {
        'tauri:options': {'application': str(binary or ROOT / 'src-tauri/target/debug/openshelf-audiobooks')}
    }}})
    RESULTS.mkdir(exist_ok=True)
    SESSION_FILE.write_text(json.dumps({'value': value}))
    return value


def command(path, payload=None, method=None):
    return request('/session/' + session() + path, payload, method)


def js(script):
    return command('/execute/sync', {'script': script, 'args': []})


def async_js(script):
    return command('/execute/async', {'script': script, 'args': []})


def activate(css):
    return js(f'document.querySelector({json.dumps(css)}).click();')


def wait_for(expression, timeout=40):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = js('return (' + expression + ');')
        if value:
            return value
        time.sleep(0.25)
    raise AssertionError('Timed out waiting for: ' + expression)


def screenshot(name):
    path = RESULTS / name
    path.write_bytes(base64.b64decode(command('/screenshot')))
    return str(path)


if __name__ == '__main__':
    print(json.dumps(js("return {title:document.title, text:document.querySelector('main').innerText.slice(0,3000), cards:document.querySelectorAll('.book-card').length, artwork:document.querySelectorAll('.has-art').length, size:[innerWidth,innerHeight]};"), indent=2))
    print(screenshot('native-current.png'))
