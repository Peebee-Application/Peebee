// A boarding code is deliberately short. It must never be a public read key.
// Domain-separated HMAC capabilities need no schema migration and are bound to
// the current booking/code/recipient, so reassignment invalidates old links.
const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decode = (value: string) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const recipient = (phone: string | null | undefined) => (phone || '').replace(/\D/g, '');
const input = (id: string, code: string, phone?: string | null) => encoder.encode(JSON.stringify(['peebee:taxipress:public-view:v1', id, code, recipient(phone)]));
async function key() {
  if (!process.env.JWT_SECRET) throw new Error('Ticket signing is unavailable');
  return crypto.subtle.importKey('raw', encoder.encode(process.env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export function ticketViewId(token: string): string | null {
  if (!/^v1\.[A-Za-z0-9_-]{1,172}\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  try {
    const part = token.split('.')[1];
    const id = new TextDecoder().decode(decode(part));
    return /^[A-Za-z0-9_-]{1,128}$/.test(id) && encode(encoder.encode(id)) === part ? id : null;
  } catch { return null; }
}
export async function ticketViewToken(id: string, code: string, phone?: string | null): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await key(), input(id, code, phone));
  return `v1.${encode(encoder.encode(id))}.${encode(new Uint8Array(signature))}`;
}
export async function verifyTicketView(token: string, id: string, code: string, phone?: string | null): Promise<boolean> {
  if (ticketViewId(token) !== id) return false;
  try {
    const signature = decode(token.split('.')[2]);
    if (encode(signature) !== token.split('.')[2]) return false;
    return await crypto.subtle.verify('HMAC', await key(), signature, input(id, code, phone));
  } catch { return false; }
}
