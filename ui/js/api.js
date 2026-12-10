// Ponte com o backend Rust (Tauri). No navegador puro (preview de design)
// cai num mock para a interface continuar funcionando.
const T = window.__TAURI__;
export const isNative = !!T;

const mock = {
  get_session: () => ({ assetsDir: '' }),
  recent_boards: () => [],
  get_recovery: () => null,
  take_launch_file: () => null,
  pick_media: () => [],
  pick_open: () => null,
  pick_save: () => null,
  import_files: () => [],
};

export function invoke(cmd, args, options) {
  if (T) return T.core.invoke(cmd, args, options);
  const fn = mock[cmd];
  return Promise.resolve(fn ? fn(args) : null);
}

export function fileSrc(path) {
  return T ? T.core.convertFileSrc(path) : path;
}

export function currentWindow() {
  return T?.window?.getCurrentWindow?.() ?? null;
}

export function onFileDrop(handler) {
  const wv = T?.webview?.getCurrentWebview?.();
  if (wv) wv.onDragDropEvent((e) => handler(e.payload));
}
