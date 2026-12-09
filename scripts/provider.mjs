import {spawn, execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {connect} from 'node:net';
import {createServer, request as httpRequest} from 'node:http';
import {fileURLToPath} from 'node:url';
import {zones, routeProviderRequest} from '../apps/provider/gateway/routing.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const command = process.argv[2];
const only = process.argv[3];
if (!['dev','build','bundle','deploy','check'].includes(command) || (only && !zones.some(zone=>zone.service===only))) {
  throw new Error('Usage: node scripts/provider.mjs dev|build|deploy|check [merchant|food|work|learn|car|rider|pharmacy|gas]');
}
const selected = only ? zones.filter(zone=>zone.service===only) : zones;
const shim = process.platform === 'win32' ? execFileSync('where.exe',['pnpm.cmd'],{encoding:'utf8'}).trim().split(/\r?\n/)[0] : null;
const pnpmScript = shim ? join(dirname(shim),'node_modules','pnpm','bin','pnpm.cjs') : null;
if (pnpmScript && !existsSync(pnpmScript)) throw new Error('Could not locate the installed pnpm CLI. Run this script using pnpm.');
function run(args, service, wait=true) {
  const child = spawn(pnpmScript ? process.execPath : 'pnpm',pnpmScript ? [pnpmScript,...args] : args,{cwd:root,stdio:'inherit',env:{...process.env,
    NEXT_PUBLIC_PROVIDER_SERVICE:service??'',NEXT_PUBLIC_API_URL:process.env.NEXT_PUBLIC_API_URL??(command==='dev'?'http://localhost:10000':'https://api.peebee.online')}});
  if (!wait) return child;
  return new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`${args.join(' ')} failed (${code})`)));});
}
if (command==='dev') {
  const children=[run(['--filter','provider','exec','next','dev','--webpack','-p','3013'],undefined,false)];
  for(const zone of selected) children.push(run(['--filter',zone.app,'exec','next','dev','--webpack','-p',String(zone.port)],zone.service,false));
  const server=createServer((req,res)=>{
    const origin='http://localhost:3014';
    const route=routeProviderRequest(new URL(req.url??'/',origin),req.headers.referer);
    const target=new URL(req.url??'/',origin);target.pathname=route.pathname;
    const upstream=httpRequest({hostname:'127.0.0.1',port:route.port,path:target.pathname+target.search,method:req.method,
      headers:{...req.headers,host:'localhost:3014','x-forwarded-host':'localhost:3014','x-forwarded-proto':'http'}},response=>{
        res.writeHead(response.statusCode??502,response.headers);response.pipe(res);
      });
    upstream.on('error',()=>{res.writeHead(503,{'Content-Type':'text/plain'});res.end('Workspace is starting. Please try again.');});
    req.pipe(upstream);
  });
  server.on('upgrade',(req,socket,head)=>{
    const route=routeProviderRequest(new URL(req.url??'/','http://localhost:3014'),req.headers.referer);
    const upstream=connect(route.port,'127.0.0.1',()=>{
      const headers={...req.headers,host:'localhost:3014'};
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([key,value])=>`${key}: ${value}`).join('\r\n')}\r\n\r\n`);
      if(head.length)upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());
  });
  server.listen(3014,'127.0.0.1',()=>console.log('Peebee Provider: http://localhost:3014'));
  const close=()=>{server.close();for(const child of children)child.kill();process.exit();};
  process.on('SIGINT',close);process.on('SIGTERM',close);
} else {
  if(command==='deploy') {
    const preflight=spawn(process.execPath,['scripts/preflight-deploy.mjs'],{cwd:root,stdio:'inherit'});
    await new Promise((resolve,reject)=>preflight.on('exit',code=>code===0?resolve():reject(Error('Deployment preflight failed'))));
  }
  for(const zone of selected) {
    console.log(`\nPeebee Provider — ${zone.service}`);
    await run(['--filter',zone.app,'build'],zone.service);
    if(command==='check') await run(['--filter',zone.app,'exec','tsc','--noEmit'],zone.service);
    if(command==='deploy' || command==='bundle') {
      await run(['--filter',zone.app,'exec','opennextjs-cloudflare','build','--config','wrangler.provider.jsonc','--skipNextBuild'],zone.service);
    }
    if(command==='deploy') {
      await run(['--filter',zone.app,'exec','wrangler','deploy','--config','wrangler.provider.jsonc'],zone.service);
    }
  }
  if(!only) {
    await run(['--filter','provider','build']);
    if(command==='deploy' || command==='bundle') {
      await run(['--filter','provider','exec','opennextjs-cloudflare','build','--skipNextBuild']);
    }
    if(command==='deploy') {
      await run(['--filter','provider','exec','wrangler','deploy']);
      await run(['--filter','provider','exec','wrangler','deploy','--config','wrangler.gateway.jsonc']);
    }
  }
}
