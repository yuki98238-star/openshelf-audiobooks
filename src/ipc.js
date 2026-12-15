import { invoke, convertFileSrc, isTauri } from '@tauri-apps/api/core';
export const native = isTauri();
export const asset = (path) => convertFileSrc(path);
export async function call(command, args = {}) {
  if (!native)
    throw Object.assign(
      new Error('Launch OpenShelf on your desktop to connect to your audiobook library.'),
      { code: 'desktop' },
    );
  try {
    return await invoke(command, args);
  } catch (error) {
    throw Object.assign(new Error(error?.message || String(error)), {
      code: error?.code || 'unknown',
    });
  }
}
