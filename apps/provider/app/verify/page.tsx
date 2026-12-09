"use client";
import {useEffect,useState} from 'react';
import {AccountVerification} from '@peebee/shared/account-verification';
import {isUserVerified,type AuthUser} from '@peebee/shared';
import {api,TOKEN_KEY} from '../../lib/api';
import {useRouter} from 'next/navigation';
export default function VerifyPage(){
  const router=useRouter();
  const [user,setUser]=useState<AuthUser|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{let active=true;void api.me().then(result=>{
    if(!active)return;if(isUserVerified(result.user)){router.replace('/');return;}setUser(result.user);
  }).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Could not load your account.');});return()=>{active=false;};},[router]);
  if(!user)return <main className="provider-bridge"><p role={error?'alert':'status'}>{error||'Loading your account…'}</p></main>;
  return <AccountVerification api={api} user={user} updateUser={()=>router.replace('/')}
    logout={()=>{void api.logout().finally(()=>{localStorage.removeItem(TOKEN_KEY);router.replace('/login');});}}/>;
}
