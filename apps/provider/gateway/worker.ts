import {routeProviderRequest} from './routing.mjs';
type Binding = {fetch: (request: Request) => Promise<Response>};
type Env = Record<'ROOT'|'MERCHANT'|'FOOD'|'WORK'|'LEARN'|'CAR'|'RIDER'|'PHARMACY'|'GAS', Binding>;

const gateway = {async fetch(request: Request, env: Env): Promise<Response> {
  const route = routeProviderRequest(request.url, request.headers.get('Referer'));
  const target = env[route.binding as keyof Env];
  if (!target) return new Response('This provider workspace is temporarily unavailable.', {status:503});
  const url = new URL(request.url); url.pathname = route.pathname;
  return target.fetch(new Request(url, request));
}};
export default gateway;
