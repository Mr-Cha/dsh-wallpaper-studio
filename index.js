import path from 'node:path';
import os from 'node:os';
import { WallpaperService } from './lib/service.js';
import { createHandler, ROUTE_PREFIX } from './lib/http.js';

export const name = 'wallpaper';
export const inject = ['webServer', 'credentials'];

/** Resolve the DSH home the same way core plugins do: $DSH_HOME or ~/.dsh. */
export function resolveDshHome(env = process.env) {
  if (typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim()) return env.DSH_HOME;
  const userHome = env.USERPROFILE || env.HOME || os.homedir();
  return path.join(userHome, '.dsh');
}

/** Private plugin data directory. Images and state never mix with other plugins. */
export function resolveDataRoot(env = process.env) {
  return path.join(resolveDshHome(env), 'dsh-wallpaper');
}

export function createWallpaperPlugin(ctx, overrides = {}) {
  const root = overrides.root ?? resolveDataRoot();
  const service = new WallpaperService({ root, credentials: ctx.credentials, fetchImpl: overrides.fetchImpl });
  const ready = service.init();
  const handler = createHandler(service, { ready, logger: ctx.logger });
  return { service, ready, handler };
}

export function apply(ctx) {
  const plugin = createWallpaperPlugin(ctx);
  plugin.ready.catch((error) => {
    try { ctx.logger?.warn?.(`[dsh-wallpaper] initialization failed: ${error?.message ?? error}`); } catch { /* best effort */ }
  });
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler: plugin.handler }),
    'dsh-wallpaper HTTP routes',
  );
  ctx.effect(() => () => plugin.service.dispose(), 'dsh-wallpaper resources');
}
