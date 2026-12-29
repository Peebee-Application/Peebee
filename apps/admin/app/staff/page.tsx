"use client";

import {
  ADMIN_ROLE_DESCRIPTIONS,
  ADMIN_ROLE_LABELS,
  ADMIN_ROLES,
  type AdminRole,
  type StaffMember,
} from "@peebee/shared";
import { ChevronDown, KeyRound, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  SlideOverDrawer,
  StatusPill,
  ToolbarSearch,
} from "../../components/ui/AdminKit";
import { Select } from "../../components/ui/Select";
import { Switch } from "../../components/ui/Switch";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

function formatDate(value: string | null): string {
  if (!value) return "Invited";
  return new Date(`${value.replace(" ", "T")}Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

export default function StaffPage() {
  const { user: me } = useAuth();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | AdminRole>("all");
  const [roleOpen, setRoleOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Invite form state
  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invPhone, setInvPhone] = useState("");
  const [invRole, setInvRole] = useState<AdminRole>("customer_manager");
  const [invBusy, setInvBusy] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);
  const [invTempPw, setInvTempPw] = useState<string | null>(null);

  async function load() {
    try {
      const res = await api.adminListStaff();
      setStaff(res.staff);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (staff ?? []).filter((m) => {
      if (roleFilter !== "all" && m.admin_role !== roleFilter) return false;
      if (q && !`${m.name} ${m.email ?? ""} ${m.phone ?? ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [staff, search, roleFilter]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInvBusy(true);
    setInvError(null);
    try {
      const res = await api.adminInviteStaff({
        name: invName,
        email: invEmail,
        phone: invPhone || undefined,
        adminRole: invRole,
      });
      await load();
      if (res.emailFailed && res.tempPassword) {
        setInvTempPw(res.tempPassword);
      } else {
        setInvName("");
        setInvEmail("");
        setInvPhone("");
        setInviteOpen(false);
      }
    } catch (err) {
      setInvError(errorMessage(err));
    } finally {
      setInvBusy(false);
    }
  }

  async function changeRole(member: StaffMember, nextRole: string) {
    setBusyId(member.id);
    setError(null);
    try {
      await api.adminChangeStaffRole(member.id, nextRole as never);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(member: StaffMember, active: boolean) {
    setBusyId(member.id);
    setError(null);
    try {
      await api.adminSetStaffStatus(member.id, active ? "active" : "suspended");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function resetPw(member: StaffMember) {
    setBusyId(member.id);
    setError(null);
    try {
      const res = await api.adminResetStaffPassword(member.id);
      if (!res.emailed && res.tempPassword) {
        alert(`Temporary password for ${member.name}: ${res.tempPassword}`);
      }
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="People & Access"
        title="Staff accounts"
        actions={
          <button
            type="button"
            onClick={() => {
              setInvTempPw(null);
              setInvError(null);
              setInviteOpen(true);
            }}
            className="admin-btn-gold h-10 px-4 text-xs font-extrabold"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden />
            Invite staff
          </button>
        }
      />

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {/* Toolbar */}
      <div className="admin-toolbar">
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Search staff" />

        <div className="relative">
          <button
            type="button"
            onClick={() => setRoleOpen((v) => !v)}
            className="admin-btn-secondary h-10 px-3.5 text-xs"
          >
            <span className="text-ink-500">Role</span>
            <span className="font-bold text-ink">
              {roleFilter === "all" ? "All" : ADMIN_ROLE_LABELS[roleFilter]}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
          </button>
          {roleOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setRoleOpen(false)} aria-hidden />
              <div className="absolute left-0 z-20 mt-2 w-52 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setRoleFilter("all");
                    setRoleOpen(false);
                  }}
                  className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                    roleFilter === "all" ? "bg-[#f5f0df] font-bold text-ink" : "font-medium text-ink hover:bg-black/[0.03]"
                  }`}
                >
                  All
                </button>
                {ADMIN_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setRoleFilter(r);
                      setRoleOpen(false);
                    }}
                    className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                      roleFilter === r ? "bg-[#f5f0df] font-bold text-ink" : "font-medium text-ink hover:bg-black/[0.03]"
                    }`}
                  >
                    {ADMIN_ROLE_LABELS[r]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
          {filtered.length} staff
        </span>
      </div>

      {/* Staff Table */}
      <div className="admin-table-card overflow-x-auto">
        {!staff ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="admin-skeleton h-12 rounded-xl" />
            ))}
          </div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Joined</th>
                <th>Financials</th>
                <th className="text-right">Active</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((member) => {
                const isSelf = member.id === me?.id;
                const active = member.status === "active";
                return (
                  <tr key={member.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <AvatarBadge name={member.name} />
                        <div className="min-w-0">
                          <p className="truncate font-bold text-ink">
                            {member.name}
                            {isSelf && (
                              <span className="ml-1.5 text-xs font-normal text-ink-500">(you)</span>
                            )}
                          </p>
                          <p className="truncate text-xs text-ink-500">
                            {member.email ?? member.phone}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="min-w-[200px]">
                      <Select
                        aria-label={`Role for ${member.name}`}
                        value={member.admin_role ?? "customer_manager"}
                        disabled={isSelf || busyId === member.id}
                        onValueChange={(v) => void changeRole(member, v)}
                        className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-semibold text-ink"
                      >
                        {ADMIN_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ADMIN_ROLE_LABELS[r]}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="text-xs text-ink-500">{formatDate(member.last_login_at)}</td>
                    <td>
                      <StatusPill tone={member.financial_access ? "green" : "amber"}>
                        {member.financial_access ? "On" : "Off"}
                      </StatusPill>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-3">
                        {!isSelf && (
                          <button
                            type="button"
                            disabled={busyId === member.id}
                            onClick={() => resetPw(member)}
                            title="Reset password"
                            aria-label={`Reset password for ${member.name}`}
                            className="text-ink-500 transition hover:text-ink"
                          >
                            <KeyRound className="h-4 w-4" aria-hidden />
                          </button>
                        )}
                        <Switch
                          checked={active}
                          disabled={isSelf || busyId === member.id}
                          onChange={(e) => toggleActive(member, e.target.checked)}
                          aria-label={`Toggle ${member.name} active`}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Invite Staff Slide-Over Drawer */}
      <SlideOverDrawer
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        eyebrow="People & Access"
        title="Invite staff member"
      >
        {invTempPw ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-ink">
              Invite created, but the email failed to send. Share this temporary password directly:
            </p>
            <p className="rounded-xl bg-[#f5f3ec] px-4 py-3 text-center font-mono text-sm font-bold text-ink">
              {invTempPw}
            </p>
            <button
              type="button"
              onClick={() => {
                setInvTempPw(null);
                setInviteOpen(false);
              }}
              className="admin-btn-gold h-10 w-full text-xs font-bold"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleInvite} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-500">Full name</label>
              <input
                required
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-500">Email</label>
              <input
                required
                type="email"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                placeholder="jane@peebee.online"
                className="w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-500">Phone (optional)</label>
              <input
                value={invPhone}
                onChange={(e) => setInvPhone(e.target.value)}
                placeholder="+256700000000"
                className="w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-500">Role</label>
              {ADMIN_ROLES.map((r) => (
                <label
                  key={r}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                    invRole === r
                      ? "border-gold bg-[#fbf6e6] dark:bg-gold/10"
                      : "border-[var(--border-faint)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    checked={invRole === r}
                    onChange={() => setInvRole(r)}
                    className="mt-1 accent-gold"
                  />
                  <span>
                    <span className="block text-xs font-bold text-ink">
                      {ADMIN_ROLE_LABELS[r]}
                    </span>
                    <span className="block text-[11px] text-ink-500">
                      {ADMIN_ROLE_DESCRIPTIONS[r]}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {invError && <p className="text-xs text-red-600">{invError}</p>}
            <button
              type="submit"
              disabled={invBusy}
              className="admin-btn-gold h-10 w-full text-xs font-extrabold"
            >
              {invBusy ? "Sending invite…" : "Send invite"}
            </button>
          </form>
        )}
      </SlideOverDrawer>
    </div>
  );
}
