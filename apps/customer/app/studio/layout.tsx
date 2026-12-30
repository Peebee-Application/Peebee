"use client";

import { Clapperboard } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CustomerStudioRuntime } from "../../components/studio/CustomerStudioRuntime";
import "@peebee/shared/creator-studio.css";
import "../../components/studio/studio.css";
import { useChannelsConfig } from "../../lib/channels";
import { studioSection } from "../../lib/studio-nav";

/** The Creator Studio lives inside the customer app: no separate login, no separate app. */
export default function StudioLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { config, loading } = useChannelsConfig();
  const { title } = studioSection(pathname);

  if (loading) {
    return (
      <div className="sth" aria-busy="true" aria-label="Loading Studio">
        <div className="sth-titlerow"><h1 className="page-title">{title}</h1></div>
        <div className="sth-body">
          <div className="sth-skel">
            <span className="sth-skel-bar" />
            <span className="sth-skel-head" />
            <div className="sth-skel-grid"><span /><span /><span /><span /></div>
          </div>
        </div>
      </div>
    );
  }
  if (!config?.enabled) {
    return (
      <div className="sth">
        <div className="sth-titlerow"><h1 className="page-title">{title}</h1></div>
        <div className="sth-body">
          <div className="cs-empty-card">
            <span className="cs-empty-ico" aria-hidden><Clapperboard /></span>
            <b>Channels are coming soon</b>
            <Link href="/" className="cs-btn cs-btn--gold mt-1">Back home</Link>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="sth">
      <div className="sth-titlerow"><h1 className="page-title">{title}</h1></div>
      <CustomerStudioRuntime>
        <div className="sth-body">{children}</div>
      </CustomerStudioRuntime>
    </div>
  );
}
