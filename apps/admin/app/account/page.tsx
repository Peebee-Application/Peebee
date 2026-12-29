"use client";

import { ADMIN_ROLE_LABELS } from "@peebee/shared";
import { LogOut, MonitorSmartphone, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { ChangePasswordPanel } from "../../components/ChangePasswordPanel";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  SectionCard,
  StatusPill,
} from "../../components/ui/AdminKit";
import { Switch } from "../../components/ui/Switch";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useResolvedTheme, useThemeMode } from "../../lib/theme";

type AccessRequest = Awaited<ReturnType<typeof api.adminFinancialAccessRequests>>["requests"][number];

function FinancialAccessRequests() {
  const [requests, setRequests] = useState<AccessRequest[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState<{ email: string; link: string } | null>(null);

  async function refresh() {
    setError("");
    try {
      setRequests((await api.adminFinancialAccessRequests()).requests);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function review(request: AccessRequest, approve: boolean) {
    setBusy(true);
    setError("");
    try {
      const { link } = await api.adminReviewFinancialAccessRequest(request.id, approve);
      if (link) setInvite({ email: request.email, link });
      setRequests((prev) => prev?.filter((item) => item.id !== request.id) ?? []);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (requests && requests.length === 0 && !invite && !error) return null;

  return (
    <SectionCard
      title="Financials guest access requests"
      count={requests?.length}
      right={
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={busy}
          className="text-xs font-bold text-[#9a7a16] hover:underline"
        >
          Refresh
        </button>
      }
    >
      <div className="space-y-3">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!requests && !error && <p className="text-sm text-ink-500">Loading requests…</p>}
        {invite && (
          <div className="space-y-2 rounded-xl bg-[#f5f3ec] p-3.5 dark:bg-white/[0.04]">
            <label className="block text-xs font-bold text-ink" htmlFor="financial-approved-link">
              Invitation link for {invite.email}
            </label>
            <input
              id="financial-approved-link"
              readOnly
              value={invite.link}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full px-3 py-2 text-xs"
            />
            <p className="text-xs text-ink-500">Share this link with the guest. Expires in 7 days.</p>
          </div>
        )}
        <ul className="divide-y divide-[var(--border-faint)]">
          {requests?.map((request) => (
            <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-bold text-ink">{request.email}</p>
                <p className="text-xs text-ink-500">
                  {new Date(request.createdAt * 1000).toLocaleString()}
                </p>
                {request.note && <p className="mt-1 text-xs text-ink-500">{request.note}</p>}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void review(request, false)}
                  className="admin-btn-secondary h-9 px-3.5 text-xs"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void review(request, true)}
                  className="admin-btn-gold h-9 px-3.5 text-xs"
                >
                  Approve
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}

export default function AccountPage() {
  const { user, logout } = useAuth();
  const resolvedTheme = useResolvedTheme();
  const { setMode } = useThemeMode();
  const isSuperAdmin = user?.adminRole === "super_admin";

  const [soundAlerts, setSoundAlerts] = useState(true);
  const [desktopNotifs, setDesktopNotifs] = useState(true);

  useEffect(() => {
    try {
      const s = localStorage.getItem("peebee-admin-sound");
      const d = localStorage.getItem("peebee-admin-notifs");
      if (s !== null) setSoundAlerts(s === "true");
      if (d !== null) setDesktopNotifs(d === "true");
    } catch {}
  }, []);

  function toggleSound(v: boolean) {
    setSoundAlerts(v);
    try {
      localStorage.setItem("peebee-admin-sound", String(v));
    } catch {}
  }

  function toggleDesktopNotifs(v: boolean) {
    setDesktopNotifs(v);
    try {
      localStorage.setItem("peebee-admin-notifs", String(v));
    } catch {}
  }

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="Workspace"
        title="My account"
        actions={
          <button
            type="button"
            onClick={logout}
            className="admin-btn-secondary h-10 px-4 text-xs font-bold"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden />
            Sign out
          </button>
        }
      />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Column: Profile Card + Preferences */}
        <div className="space-y-5 lg:col-span-4">
          <section className="admin-card flex flex-col items-center px-6 py-7 text-center">
            <AvatarBadge name={user?.name ?? "Admin"} size="lg" dark />
            <h2 className="mt-4 text-lg font-extrabold text-ink">{user?.name ?? "Admin"}</h2>
            <p className="mt-0.5 text-xs text-ink-500">{user?.phone ?? user?.email ?? "—"}</p>
            <StatusPill tone="dark" className="mt-3">
              {user?.adminRole ? ADMIN_ROLE_LABELS[user.adminRole] : "Admin"}
            </StatusPill>
          </section>

          <SectionCard icon={SlidersHorizontal} title="Preferences" noPadding>
            <div className="divide-y divide-[var(--border-faint)]">
              <label className="px-5 py-4">
                <Switch
                  checked={resolvedTheme === "dark"}
                  onChange={(e) => setMode(e.target.checked ? "dark" : "light")}
                />
                <span className="text-sm font-bold text-ink">Dark mode</span>
              </label>
              <label className="px-5 py-4">
                <Switch checked={soundAlerts} onChange={(e) => toggleSound(e.target.checked)} />
                <span className="text-sm font-bold text-ink">Sound alerts</span>
              </label>
              <label className="px-5 py-4">
                <Switch
                  checked={desktopNotifs}
                  onChange={(e) => toggleDesktopNotifs(e.target.checked)}
                />
                <span className="text-sm font-bold text-ink">Desktop notifications</span>
              </label>
            </div>
          </SectionCard>
        </div>

        {/* Right Column: Change Password + Sessions + Access Requests */}
        <div className="space-y-5 lg:col-span-8">
          <ChangePasswordPanel />

          <SectionCard icon={MonitorSmartphone} title="Sessions" count={1} noPadding>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold text-ink">Current browser session</td>
                  <td className="text-ink-500">Active now</td>
                  <td className="text-right">
                    <StatusPill tone="green">This device</StatusPill>
                  </td>
                </tr>
              </tbody>
            </table>
          </SectionCard>

          {isSuperAdmin && <FinancialAccessRequests />}
        </div>
      </div>
    </div>
  );
}
