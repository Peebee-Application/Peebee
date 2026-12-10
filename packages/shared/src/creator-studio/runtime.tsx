"use client";

import Link from "next/link";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import type { ApiClient } from "../api-client.js";
import type { uploadToProvider } from "./video-upload.js";

type MediaUpload = (file: File) => Promise<{path: string; url: string}>;
export type StudioRuntime = {
  api: ApiClient;
  userName: string;
  provider?: boolean;
  uploadPicture: MediaUpload;
  uploadAudio: MediaUpload;
  uploadKycDocument: (file: File) => Promise<string>;
  uploadToProvider: typeof uploadToProvider;
};

const Context = createContext<StudioRuntime | null>(null);
export function StudioRuntimeProvider({value, children}: {value: StudioRuntime; children: ReactNode}) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useStudio() {
  const value = useContext(Context);
  if (!value) throw new Error("Creator Studio needs a signed-in app session.");
  return {
    ...value,
    publicHref: (path: string) => value.provider ? `https://app.peebee.online${path}` : path,
    exitHref: value.provider ? "/studio" : "/spotlight",
    helperHref: value.provider ? "/studio/live/helper" : "/live/helper",
  };
}

export function StudioLink({href, ...props}: Omit<ComponentProps<typeof Link>, "href"> & {href: string}) {
  const {provider, publicHref, helperHref, exitHref} = useStudio();
  if (!provider) return <Link href={href} {...props}/>;
  if (/^\/(?:c|post|give)\//.test(href)) {
    return <Link href={publicHref(href)} target="_blank" rel="noopener noreferrer" {...props}/>;
  }
  const destination = href === "/live/helper" ? helperHref : href === "/live" ? "/studio/live" : href === "/spotlight" ? exitHref : href;
  return <Link href={destination} {...props}/>;
}
