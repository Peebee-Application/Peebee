"use client";
import { AccountVerification } from "@peebee/shared/account-verification";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
export default function VerifyPage() { const {user,updateUser,logout}=useAuth(); return <AccountVerification api={api} user={user} updateUser={updateUser} logout={logout}/>; }
