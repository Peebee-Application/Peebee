"use client";
import { HelpSupport } from "@peebee/shared/help-support";
import Link from "next/link";
import {TOKEN_KEY} from "../../lib/api";
export default function HelpPage(){return <main className="provider-bridge"><h1>Help & support</h1><HelpSupport app="provider" apiBase={process.env.NEXT_PUBLIC_API_URL??'http://localhost:10000'} getToken={()=>localStorage.getItem(TOKEN_KEY)}/><Link href="/">Back to Provider</Link></main>;}
