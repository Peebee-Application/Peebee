"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Clapperboard, HandCoins, HeartHandshake, Home, ListVideo, PlusCircle, UserRound, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createApiClient, friendlyErrorMessage, type ChannelsPublicConfig } from "@peebee/shared";
import { ProviderZone } from "@peebee/shared/provider-host";
import { ProviderShell } from "../components/ProviderShell";
import { SkeletonRows } from "../components/ui";
import { clearProviderStudioSession, PROVIDER_STUDIO_TOKEN_KEY, PROVIDER_STUDIO_USER_KEY } from "@peebee/shared/provider-path";
import { StudioRuntimeProvider } from "@peebee/shared/creator-studio/runtime";
import { compressImage } from "@peebee/shared/creator-studio/image-compress";
import { uploadToProvider } from "@peebee/shared/creator-studio/video-upload";

const baseUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");
const getToken = () => typeof window === "undefined" ? null : sessionStorage.getItem(PROVIDER_STUDIO_TOKEN_KEY);
function signInAgain() {
  clearProviderStudioSession();
  const login = new URL("/login", window.location.origin);
  login.searchParams.set("next", window.location.pathname + window.location.search);
  window.location.replace(login.href);
}
const api = createApiClient({baseUrl, getToken, onUnauthorized: signInAgain});

async function upload(file: File, path: "/v1/channels/media" | "/v1/creator/kyc/documents") {
  const token = getToken();
  if (!token) throw new Error("Sign in again before uploading.");
  const privateUpload = path === "/v1/creator/kyc/documents";
  const body = new FormData();
  body.set("file", await compressImage(file, privateUpload ? {maxDimension: 1800, quality: 0.85} : undefined));
  if (token !== getToken()) throw new Error("Your session changed. Select the file again.");
  const response = await fetch(baseUrl + path, {method:"POST", headers:{Authorization:`Bearer ${token}`}, body});
  if (token !== getToken()) throw new Error("Your session changed. Select the file again.");
  if (response.status === 401) signInAgain();
  const data = await response.json().catch(() => ({})) as {path?: string; url?: string; key?: string; message?: string};
  if (!response.ok) throw new Error(data.message ?? "The file could not be uploaded.");
  return data;
}

async function uploadMedia(file: File) {
  const data = await upload(file, "/v1/channels/media");
  if (!data.path) throw new Error("The file could not be uploaded.");
  return {path: data.path, url: data.url ?? `${baseUrl}${data.path}`};
}

async function uploadKycDocument(file: File) {
  const data = await upload(file, "/v1/creator/kyc/documents");
  if (!data.key) throw new Error("The verification photo could not be uploaded.");
  return data.key;
}

function StudioShell({children}: {children: ReactNode}) {
  const pathname = usePathname();
  const [config, setConfig] = useState<ChannelsPublicConfig | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void api.channelsConfig().then(data => {if (active) setConfig(data);}).catch(cause => {
      if (active) setError(friendlyErrorMessage(cause));
    });
    return () => {active = false;};
  }, [retry]);

  const tabs = [
    {href:"/studio", label:"Home", icon:Home},
    {href:"/studio/new", label:"Create", icon:PlusCircle},
    {href:"/studio/posts", label:"Posts", icon:ListVideo},
    ...(config?.live?.broadcastsEnabled || config?.live?.premieresEnabled ? [{href:"/studio/broadcast", label:"Broadcast", icon:Clapperboard}] : []),
    ...(config?.monetization?.enabled || config?.rewards?.enabled || config?.causes?.enabled || config?.kyc?.withdrawalsEnabled ? [{href:"/studio/money", label:"Money", icon:HandCoins}] : []),
    ...(config?.monetization?.enabled && config.monetization.memberships ? [{href:"/studio/members", label:"Members", icon:Users}] : []),
    ...(config?.causes?.enabled ? [{href:"/studio/causes", label:"Causes", icon:HeartHandshake}] : []),
    {href:"/studio/profile", label:"Profile", icon:UserRound},
  ];
  return <ProviderShell context="Creator Studio" active="studio" className="pv-studio">
    <main id="main" className="creator-provider-content">
      {error ? <div role="alert" className="pv-alert"><span>{error}</span><button type="button" className="pv-text-button" onClick={() => {setError("");setRetry(n => n + 1);}}>Try again</button></div>
        : !config ? <SkeletonRows rows={3} label="Loading Creator Studio" />
        : !config.enabled ? <p role="status">Creator Studio is currently unavailable.</p>
        : <StudioRuntimeProvider value={{api, userName:sessionStorage.getItem(PROVIDER_STUDIO_USER_KEY) ?? "", provider:true, uploadPicture:uploadMedia, uploadAudio:uploadMedia, uploadKycDocument, uploadToProvider}}>
            {children}
          </StudioRuntimeProvider>}
    </main>
    {config?.enabled && <nav className="creator-provider-nav" aria-label="Creator Studio">
      <div className="customer-nav-capsule">
        {tabs.map(({href, label, icon:Icon}) => {
          const active = pathname === href || href === "/studio/money" && pathname === "/studio/withdraw";
          return <Link key={href} href={href} className={`customer-nav-item${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
            <Icon size={21} aria-hidden /><span>{label}</span>
          </Link>;
        })}
      </div>
    </nav>}
  </ProviderShell>;
}

export default function StudioLayout({children}: {children: ReactNode}) {
  return <ProviderZone service="studio" force><StudioShell>{children}</StudioShell></ProviderZone>;
}
