"use client";
import {useEffect,useState} from 'react';
import {AccountVerification} from '@peebee/shared/account-verification';
import {isUserVerified,type AuthUser} from '@peebee/shared';
import {api,TOKEN_KEY} from '../../lib/api';
import {PROVIDER_TYPES} from '@peebee/shared/provider-workspaces';
import {useRouter} from 'next/navigation';
import {BackLink, ProviderShell} from '../components/ProviderShell';
import {SkeletonRows} from '../components/ui';
function returnToRegistration() {
  const service = new URLSearchParams(window.location.search).get('service');
  return PROVIDER_TYPES.some(provider => provider.key === service) ? `/onboarding?service=${service}` : '/';
}

export default function VerifyPage(){
  const router=useRouter();
  const [user,setUser]=useState<AuthUser|null>(null);
  const [error,setError]=useState('');
  useEffect(() => {
    let active = true;
    async function checkAccount() {
      try {
        const result = await api.me();
        if (!active) return;
        if (isUserVerified(result.user)) router.replace(returnToRegistration());
        else setUser(result.user);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load your account.');
      }
    }
    void checkAccount();
    window.addEventListener('focus', checkAccount);
    return () => {
      active = false;
      window.removeEventListener('focus', checkAccount);
    };
  }, [router]);
  return <ProviderShell context="Verification" active="verify">
    <main id="main" className="pv-main pv-narrow pv-bridge">
      <BackLink>Your services</BackLink>
      <h1 className="pv-title">Verification</h1>
      {!user ? (error ? <p role="alert" className="pv-alert">{error}</p> : <SkeletonRows rows={2} label="Loading your account" />)
        : <div className="pv-embed"><AccountVerification api={api} user={user} updateUser={()=>router.replace(returnToRegistration())}
          logout={()=>{void api.logout().finally(()=>{localStorage.removeItem(TOKEN_KEY);router.replace('/login');});}}/></div>}
    </main>
  </ProviderShell>;
}
