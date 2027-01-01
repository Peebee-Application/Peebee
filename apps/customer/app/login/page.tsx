"use client";
import { isPracticeMode } from "@peebee/shared";
import { AccountLogin } from "@peebee/shared/account-login";
import { CustomerGoogleButton } from "../../components/account/CustomerGoogleButton";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useGuestAccess } from "../../lib/guest-access";
import { isCustomerUiPractice } from "../../lib/practice/mode";
export default function LoginPage() {
  const { login, register } = useAuth();
  const { browsingEnabled, configReady } = useGuestAccess();
  const previewInviteCode = isCustomerUiPractice() || isPracticeMode() ? undefined : (code: string) => api.previewReferral(code);
  return <AccountLogin login={login} register={register} previewInviteCode={previewInviteCode} browsingEnabled={browsingEnabled}
    configReady={configReady} renderGoogle={onNotice => <CustomerGoogleButton variant="pill" onNotice={onNotice} />} />;
}
