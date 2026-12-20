"""Native appearance regression test. Use an isolated Tauri driver and a disposable profile."""
from pathlib import Path
import json
import os
import time
from native_probe import ROOT, activate, command, js, screenshot, start, wait_for

data = Path(os.environ['XDG_DATA_HOME']).resolve()
assert data.is_relative_to((ROOT / 'test-results').resolve())
library = data / 'org.folio.audiobooks/library.json'
binary = ROOT / 'src-tauri/target/release/openshelf-audiobooks'


def saved():
    return json.loads(library.read_bytes())['preferences']


def expect(condition):
    wait_for(condition, timeout=8)


def choose(theme):
    activate(f'main .palette[data-theme="{theme}"]')
    expect(f'document.documentElement.dataset.theme==="{theme}"')


def check_width(route):
    time.sleep(.42)
    result = js("""return [...document.querySelectorAll('main,#sidebar,#titlebar,#player,.appearance,.appearance-options,.color-editor,.custom-color,.theme-colors,.key-grid,.palette,.settings-row,.segments')].filter(n=>n.scrollWidth > n.clientWidth+1).map(n=>[n.id || n.className,n.scrollWidth-n.clientWidth])""")
    print(route, 'overflow', result)
    assert not result, result
    # XWayland can report a smaller CSS viewport than the window size. Check
    # reachability as well as horizontal overflow on scaled desktops.
    assert js("""return ['#window-close', '#sidebar [data-route=settings]', '#play-pause']
        .every(selector => {
            const element = document.querySelector(selector);
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 &&
                element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        })"""), route


def enter_color(role, value, key="Enter"):
    js(f"""const input=document.getElementById({json.dumps(role + '-hex')});
        input.focus({{preventScroll:true}});
        input.value={json.dumps(value)};
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new KeyboardEvent('keydown',{{key:{json.dumps(key)},bubbles:true}}))""")


def token(selector, name):
    return js(f"""return getComputedStyle(document.querySelector({json.dumps(selector)}))
        .getPropertyValue({json.dumps('--' + name)}).trim().toLowerCase()""")


def close(pid):
    activate('#window-close')
    for _ in range(60):
        if not Path('/proc',str(pid)).exists():
            return
        time.sleep(.1)
    raise AssertionError('Window did not close')


def run():
    before=saved()
    pid=start(binary)['capabilities']['webkit:processID']
    try:
        expect('document.querySelector(".hero-time")')
        activate('#mute')
        activate('#play-pause')
        expect("audio.readyState >= 3 && !audio.paused && audio.muted")
        original_source=js('return audio.currentSrc')
        started=js('return audio.currentTime')
        activate('#theme-picker')
        activate('dialog .secondary')
        expect('document.querySelector("#customization")')
        activate('.swatch[title="Iris"]')
        expect("document.querySelector('#accent-hex').value==='#9964F7'")
        activate('[data-value="large"]')
        activate('#appearance-reduceMotion')
        enter_color('panels','#faf7ff')
        assert token('html','base')=='#070a10'
        assert token('#customization','ink')!=token('html','ink')
        assert js("return getComputedStyle(document.querySelector('#player')).backgroundImage.includes('gradient')")
        activate('#reset-panels')
        enter_color('background','#faf7ff')
        assert token('#customization','ink')!=token('html','ink')
        assert token('#sidebar','side')=='#0b101a'
        assert js("return getComputedStyle(document.body).backgroundColor==='rgb(250, 247, 255)'")
        activate('#reset-background')
        values={'background':'#110d1d','sidebar':'#171127','panels':'#221933',
                'player':'#312445','text':'#ffeede','secondary':'#ded1f7'}
        for role, value in values.items():
            enter_color(role, value)
        expect("getComputedStyle(document.querySelector('#player')).backgroundColor==='rgb(49, 36, 69)'")
        assert token('html','base')==values['background']
        assert token('#customization','ink')==values['text']
        assert token('#sidebar','side')==values['sidebar']
        assert token('#customization','muted')==values['secondary']
        assert js("return getComputedStyle(document.querySelector('#customization')).backgroundColor==='rgb(34, 25, 51)'")
        assert js("return getComputedStyle(document.querySelector('#customization-title')).color==='rgb(255, 238, 222)'")
        assert js("return getComputedStyle(document.querySelector('#player-subtitle')).color==='rgb(222, 209, 247)'")
        enter_color('text', '222222', 'Escape')
        assert token('html','ink')==values['text']
        enter_color('panels', 'bad')
        assert js("return document.querySelector('#panels-hex').getAttribute('aria-invalid')==='true'")
        activate('#reset-player')
        assert token('#player','bg')=='#101725'
        enter_color('player',values['player'])
        expect(f"audio.currentTime>{started+1} && !audio.paused && audio.muted")
        assert js('return audio.currentSrc')==original_source
        activate('#play-pause')
        expect("audio.paused")
        activate('#mute')
        time.sleep(.5)
        check_width('Settings')
        screenshot('theme-settings.png')
        assert saved()['appearance']['colors']['obsidian']==values
        choose('light')
        assert token('html','base')=='#f6f8fc'
        assert not js("return document.documentElement.hasAttribute('data-custom-colors')")
        assert js("return document.querySelector('#text-hex').value==='#132238'")
        js("const input=document.querySelector('#sidebar-picker');input.value='#141728';input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));")
        assert token('#sidebar','side')=='#141728'
        assert token('html','glow')=='#e5edfb'
        assert not js("return document.documentElement.hasAttribute('data-custom-panels')")
        assert js("return getComputedStyle(document.querySelector('#player')).backgroundImage.includes('gradient')")
        assert token('#sidebar','ink')!=token('html','ink')
        assert token('html','ink')=='#132238'
        assert js("return document.querySelector('#accent-hex').value==='#2361CF'")
        js("""const input=document.querySelector('#accent-hex');input.focus();input.value='099baa';input.dispatchEvent(new Event('input'));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));""")
        expect("document.querySelector('#accent-hex').value==='#099BAA'")
        time.sleep(.5)
        js("const input=document.querySelector('#accent-hex');input.value='invalid';input.dispatchEvent(new Event('change'));")
        assert js("return document.querySelector('#accent-hex').getAttribute('aria-invalid')==='true'")
        assert saved()['appearance']['accents']['light']=='#099baa'
        choose('sepia')
        js("const input=document.querySelector('#accent-picker');input.value='#000000';input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));")
        enter_color('background','#ffefdc')
        activate('[data-value="larger"]')
        activate('[data-option="sansTitles"][data-value="true"]')
        activate('#appearance-highContrast')
        activate('#appearance-quietBackgrounds')
        time.sleep(.75)
        chosen = saved()['appearance']
        assert chosen['accents']=={'obsidian':'#9964f7','light':'#099baa','sepia':'#000000'}, chosen
        assert chosen['colors']=={'obsidian':values,'light':{'sidebar':'#141728'},'sepia':{'background':'#ffefdc'}}
        assert all(chosen[k] for k in ('sansTitles','highContrast','quietBackgrounds','reduceMotion'))
        assert chosen['textSize']=='larger'
        assert js('return getComputedStyle(document.documentElement).fontSize==="18px"')
        assert js("""return getComputedStyle(document.querySelector('.settings-section h2')).fontFamily.includes('DM Sans')""")
        activate('#reset-appearance')
        expect("document.querySelector('#reset-appearance').innerText.includes('Undo')")
        assert saved()['theme']=='obsidian' and not saved()['appearance']['accents']
        assert not saved()['appearance']['colors']
        activate('#reset-appearance')
        expect("document.querySelector('#reset-appearance').innerText.includes('Reset')")
        assert chosen==saved()['appearance']
        command('/window/rect',{'width':1040,'height':700})
        check_width('Compact settings')
        screenshot('theme-compact.png')
        for route in ['discover','library','explore','downloads','bookmarks','history']:
            activate(f'[data-route="{route}"]')
            check_width(route)
            if route=='discover':
                assert js("""return getComputedStyle(document.querySelector('.hero'),'::before').display==='none'""")
                screenshot('theme-home.png')
        activate('#expand-player')
        check_width('Now Playing')
        screenshot('theme-focus.png')
        assert not js("return !!document.querySelector('.toast.error')")
    except BaseException:
        screenshot('theme-failure.png')
        raise
    finally:
        close(pid)
    for key in ('rate','volume','autoplay','offline'):
        assert saved()[key]==before[key]
    time.sleep(.45)
    pid=start(binary)['capabilities']['webkit:processID']
    try:
        expect("document.documentElement.dataset.theme==='sepia' && document.querySelector('.hero-time')")
        activate('[data-route="settings"]')
        expect("document.querySelector('#accent-hex')?.value==='#000000'")
        assert chosen==saved()['appearance']
        assert token('html','base')=='#ffefdc'
        choose('obsidian')
        assert token('html','ink')==values['text']
        assert token('#player','bg')==values['player']
        assert token('#sidebar','side')==values['sidebar']
        assert js("return document.querySelector('#panels-hex').value==='#221933'")
        assert js("return document.querySelector('#accent-hex').value==='#9964F7'")
        activate('[title="Theme default"]')
        time.sleep(.5)
        assert saved()['appearance']['accents']=={'light':'#099baa','sepia':'#000000'}
        print('Restart restored preferences and per-theme colors. Listening settings unchanged.')
    finally:
        close(pid)


if __name__=='__main__':
    run()
