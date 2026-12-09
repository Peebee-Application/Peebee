"use client";
import { AccountLogin } from "@peebee/shared/account-login";
import { CustomerGoogleButton } from "../../components/account/CustomerGoogleButton";
import { useAuth } from "../../lib/auth-context";
import { useGuestAccess } from "../../lib/guest-access";
export default function LoginPage() {
  const { login, register } = useAuth();
  const { browsingEnabled, configReady } = useGuestAccess();
  return <AccountLogin login={login} register={register} browsingEnabled={browsingEnabled}
    configReady={configReady} renderGoogle={onNotice => <CustomerGoogleButton variant="pill" onNotice={onNotice} />} />;
}
