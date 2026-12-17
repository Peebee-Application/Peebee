"use client";

import Link from "next/link";
import { createContext, useContext, type ComponentProps, type ComponentType, type ReactNode } from "react";
import type { ApiClient } from "../api-client.js";
import type { uploadToProvider } from "./video-upload.js";

type MediaUpload = (file: File) => Promise<{path: string; url: string}>;
/** A screen's main action, shown by the host app's bottom nav (never floating on the page). */
export type StudioNavAction = {
  label: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void | Promise<void>;
};
export type StudioRuntime = {
  api: ApiClient;
  userName: string;
  provider?: boolean;
  uploadPicture: MediaUpload;
  uploadAudio: MediaUpload;
  uploadKycDocument: (file: File) => Promise<string>;
  uploadToProvider: typeof uploadToProvider;
  /** A hook that hands a screen's main action to the bottom nav. Apps without one keep the in-page button. */
  useNavAction?: (action: StudioNavAction | null) => void;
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

const noNavAction = (_action: StudioNavAction | null) => undefined;

/**
 * Hands the screen's main action to the host's bottom nav. Returns true when the host shows it there, so the
 * screen can leave out its own in-page button.
 */
export function useStudioNavAction(action: StudioNavAction | null): boolean {
  const value = useContext(Context);
  const register = value?.useNavAction ?? noNavAction;
  register(action);
  return !!value?.useNavAction;
}
