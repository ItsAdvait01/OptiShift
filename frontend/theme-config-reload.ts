import { resolve } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';

// A warm PostCSS/Tailwind process can retain the previous palette. Restart the
// dev server on configuration changes rather than mixing old utilities with
// new CSS variables. Ordinary CSS edits still use normal HMR.
export function restartOnThemeConfigChange(server: ViteDevServer): () => void {
  const files = ['tailwind.config.js', 'postcss.config.js'].map((file) => resolve(server.config.root, file));
  const onChange = (file: string) => {
    if (files.includes(resolve(file))) void server.restart();
  };
  server.watcher.add(files);
  server.watcher.on('change', onChange);
  const cleanup = () => { server.watcher.off('change', onChange); };
  server.httpServer?.once('close', cleanup);
  return cleanup;
}

export function themeConfigReload(): Plugin {
  return {
    name: 'optishift-theme-config-reload',
    configureServer(server) { restartOnThemeConfigChange(server); },
  };
}
