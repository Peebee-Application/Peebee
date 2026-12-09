"use client";
import { AccountRecovery } from "@peebee/shared/account-recovery";
import { api, TOKEN_KEY } from "../../lib/api";
import {useRouter} from 'next/navigation';
export default function RecoveryPage() {const router=useRouter();return <AccountRecovery api={api} setSession={(token)=>{localStorage.setItem(TOKEN_KEY,token);router.replace('/');}}/>;}
