"use client";
import { useEffect, useState } from 'react';

type InstallEvent = Event & {prompt(): Promise<void>};
/** One installation prompt for the whole provider origin, dismissed for this tab. */
export function ProviderInstall() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  useEffect(() => {
    if (window.matchMedia('(display-mode: standalone)').matches || sessionStorage.getItem('peebee_provider_install_dismissed')) return;
    const available = (value: Event) => {value.preventDefault(); setEvent(value as InstallEvent);};
    window.addEventListener('beforeinstallprompt', available);
    return () => window.removeEventListener('beforeinstallprompt', available);
  }, []);
  if (!event) return null;
  return <aside className="provider-install" aria-label="Install provider app">
    <span>Install Peebee Provider for all your services</span>
    <button onClick={async () => {await event.prompt();setEvent(null);}}>Install</button>
    <button aria-label="Dismiss install prompt" onClick={() => {sessionStorage.setItem('peebee_provider_install_dismissed','1');setEvent(null);}}>Close</button>
  </aside>;
}
