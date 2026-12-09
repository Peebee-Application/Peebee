"use client";
import { AccountRecovery } from "@peebee/shared/account-recovery";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
export default function ForgotPasswordPage() { const {setSession}=useAuth(); return <AccountRecovery api={api} setSession={setSession}/>; }
