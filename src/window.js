import { getCurrentWindow } from '@tauri-apps/api/window';
import { icon } from './icons.js';
import { state } from './state.js';
import { native, call } from './ipc.js';
export function setupWindow(onClose, report) {
  if (!native) return;
  const window = getCurrentWindow();
  let closing = false;
  document.querySelector('#window-minimize').onclick = () =>
    state.library.preferences.tray
      ? call('minimize_to_tray').catch((error) => {
          report(error);
          window.minimize().catch(report);
        })
      : window.minimize().catch(report);
  const maximize = document.querySelector('#window-maximize');
  async function updateMaximize() {
    const full = await window.isMaximized();
    maximize.title = full ? 'Restore' : 'Maximize';
    maximize.setAttribute('aria-label', maximize.title);
    maximize.replaceChildren(icon(full ? 'restore' : 'maximize'));
  }
  maximize.onclick = () => window.toggleMaximize().catch(report);
  window.onResized(() => updateMaximize().catch(report)).catch(report);
  updateMaximize().catch(report);
  document.querySelector('#window-close').onclick = () => window.close().catch(report);
  window
    .onCloseRequested(async (event) => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      try {
        await onClose();
        await window.destroy();
      } catch (error) {
        closing = false;
        report(error);
      }
    })
    .catch(report);
}
