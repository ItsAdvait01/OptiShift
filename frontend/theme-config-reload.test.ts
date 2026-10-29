import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ViteDevServer } from 'vite';
import { restartOnThemeConfigChange } from './theme-config-reload.ts';

describe('theme configuration reload', () => {
  it('restarts for palette/toolchain config changes, not ordinary CSS, and removes old listeners', () => {
    const root = resolve('theme-test-frontend');
    const watcher = Object.assign(new EventEmitter(), { add: vi.fn() });
    const httpServer = new EventEmitter();
    const restart = vi.fn().mockResolvedValue(undefined);
    restartOnThemeConfigChange({ config: { root }, watcher, httpServer, restart } as unknown as ViteDevServer);
    expect(watcher.add).toHaveBeenCalledWith([
      resolve(root, 'tailwind.config.js'), resolve(root, 'postcss.config.js'),
    ]);
    watcher.emit('change', resolve(root, 'src/index.css'));
    expect(restart).not.toHaveBeenCalled();
    watcher.emit('change', resolve(root, 'tailwind.config.js'));
    watcher.emit('change', resolve(root, 'postcss.config.js'));
    expect(restart).toHaveBeenCalledTimes(2);
    httpServer.emit('close');
    watcher.emit('change', resolve(root, 'tailwind.config.js'));
    expect(restart).toHaveBeenCalledTimes(2);
  });
});
