"use client";
import {useState} from 'react';
import {createApiClient,friendlyErrorMessage} from '@peebee/shared';
import {providerHosted,PROVIDER_TOKEN_KEY} from '@peebee/shared/provider-path';
import {getStoredToken} from '../lib/api';
const identity=createApiClient({baseUrl:process.env.NEXT_PUBLIC_API_URL??'http://localhost:10000',getToken:()=>localStorage.getItem(PROVIDER_TOKEN_KEY)});
export function ProviderConnection(){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  if(!providerHosted)return null;
  return <section className="home-card space-y-3 p-4"><h2 className="font-bold">Connect your station account</h2>
    <p className="text-sm text-ink-500">After signing in with your station code and PIN, connect this role to your Peebee identity so you can select it alongside your other services.</p>
    <button className="min-h-11 rounded-xl bg-gold px-4 font-bold text-ink-gold" disabled={busy} onClick={async()=>{
      const token=getStoredToken();if(!token)return;setBusy(true);setMessage('');
      try{await identity.providerConnectFuel(token);setMessage('Station account connected. You can now select it from your provider services.');}
      catch(cause){setMessage(friendlyErrorMessage(cause));}finally{setBusy(false);}
    }}>{busy?'Connecting…':'Connect this station to my Peebee account'}</button>
    {message&&<p role="status" className="text-sm">{message}</p>}
  </section>;
}
