"use client";
import {useEffect,useState} from 'react';
import {isPracticeMode} from '@peebee/shared';
import {api} from './api';
import {isCustomerUiPractice} from './practice/mode';
/** Do not infer the environment from records or a local demo prefix. */
export function useSchoolFormEnvironment(){
  const [environment,setEnvironment]=useState<'sandbox'|'live'|null>(null);
  useEffect(()=>{let active=true,revision=0;const load=()=>{const request=++revision;if(isCustomerUiPractice()||isPracticeMode()){setEnvironment(null);return;}void api.getSettings().then(({settings})=>{if(active&&request===revision)setEnvironment(settings.platformEnvironment==='live'||settings.platformEnvironment==='sandbox'?settings.platformEnvironment:null);}).catch(()=>{if(active&&request===revision)setEnvironment(null);});};
    load();window.addEventListener('focus',load);window.addEventListener('storage',load);return()=>{active=false;window.removeEventListener('focus',load);window.removeEventListener('storage',load);};
  },[]);
  return environment;
}
