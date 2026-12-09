import { AsyncLocalStorage } from 'node:async_hooks';
import type { Context, Next } from 'hono';
const workspace = new AsyncLocalStorage<{service: string; id: string}>();
/** A requested account narrows domain ownership queries; it never replaces them. */
export function selectedProviderAccount(service: string): string | null {
  const current = workspace.getStore();
  return current?.service === service ? current.id : null;
}
/** Return from an external payment to the same installed provider app. */
export function providerReturnUrl(path: string, fallback: string): string {
  const service = workspace.getStore()?.service;
  if (!service || !path.startsWith('/') || path.startsWith('//')) return fallback;
  const root = process.env.PROVIDER_APP_URL ?? (process.env.ENVIRONMENT === 'development' ? 'http://localhost:3014' : 'https://provider.peebee.online');
  const destination = service === 'work' && path.startsWith('/wallet') ? path.replace('/wallet','/earnings')
    : service === 'learn' && path.startsWith('/wallet') ? path.replace('/wallet','/account') : path;
  return root.replace(/\/$/,'') + '/' + service + destination;
}
export async function providerWorkspaceScope(c: Context, next: Next) {
  const service = c.req.header('X-Provider-Service'), id = c.req.header('X-Provider-Account');
  if (!service) return next();
  if (!['merchant','food','work','learn','car','rider','pharmacy','gas'].includes(service) || (id?.length ?? 0) > 160) return c.json({error:'invalid_workspace'},400);
  return workspace.run({service,id:id ?? ''}, next);
}
