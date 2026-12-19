"use client";

import {
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { adminRequest, requestErrorMessage } from "../../lib/admin-request";

export type SchoolPlan = {
  id: string;
  title: string;
  summary: string;
  priceUgx: number;
  days: number;
  status: "draft" | "published";
  autoRenew: false;
  createdAt: string;
};

export type PeebeeSchoolDetail = {
  id: string;
  name: string;
  slug: string;
  kind: string;
  streams: string[];
  tagline: string;
  bio: string;
  motto: string;
  badge: string;
  location: string;
  contactEmail: string;
  contactPhone: string;
  status: "active" | "suspended";
  totalCourses: number;
  publishedCourses: number;
  draftCourses: number;
  activeSubscribers: number;
  plans: SchoolPlan[];
  createdAt: string;
  updatedAt: string;
};

type AssignableCourse = {
  id: string;
  title: string;
  status: string;
  visibility: string;
  schoolId?: string | null;
  schoolName?: string | null;
};

export function SchoolsTab({
  learnBaseUrl,
  courses,
  onMutated,
  onError,
  onNotice,
}: {
  learnBaseUrl: string;
  courses: AssignableCourse[];
  onMutated: () => Promise<void>;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}) {
  const [schools, setSchools] = useState<PeebeeSchoolDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  // Create school form
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [bio, setBio] = useState("");
  const [badge, setBadge] = useState("Official Peebee School");
  const [location, setLocation] = useState("Kampala, Uganda");

  // Plan draft per school
  const [planFormSchoolId, setPlanFormSchoolId] = useState<string | null>(null);
  const [planTitle, setPlanTitle] = useState("Monthly School Pass");
  const [planPrice, setPlanPrice] = useState(25000);
  const [planDays, setPlanDays] = useState(30);
  const [savingPlan, setSavingPlan] = useState(false);

  // Assign course dropdown per school
  const [assignCourseBySchool, setAssignCourseBySchool] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadSchools = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminRequest<{ schools: PeebeeSchoolDetail[] }>("/admin/course-studio/schools");
      setSchools(res.schools);
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadSchools();
  }, [loadSchools]);

  async function handleCreateSchool(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    onError(null);
    onNotice(null);
    try {
      await adminRequest("/admin/course-studio/schools", {
        method: "POST",
        body: {
          name: name.trim(),
          tagline: tagline.trim(),
          bio: bio.trim(),
          badge: badge.trim() || "Official Peebee School",
          location: location.trim() || "Kampala, Uganda",
        },
      });
      setName("");
      setTagline("");
      setBio("");
      onNotice("Created Peebee school. You can now target it in single, batch, and scheduled course generation.");
      await Promise.all([loadSchools(), onMutated()]);
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function toggleSchoolStatus(school: PeebeeSchoolDetail) {
    setBusyId(`status:${school.id}`);
    onError(null);
    try {
      const nextStatus = school.status === "active" ? "suspended" : "active";
      await adminRequest(`/admin/course-studio/schools/${encodeURIComponent(school.id)}`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      onNotice(
        nextStatus === "suspended"
          ? `Suspended "${school.name}". Any scheduled jobs targeting it will pause instead of creating standalone courses.`
          : `Reactivated "${school.name}".`,
      );
      await Promise.all([loadSchools(), onMutated()]);
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddPlan(schoolId: string) {
    setSavingPlan(true);
    onError(null);
    try {
      await adminRequest(`/admin/course-studio/schools/${encodeURIComponent(schoolId)}/plans`, {
        method: "POST",
        body: {
          title: planTitle.trim() || "Monthly School Pass",
          priceUgx: Math.max(0, Number(planPrice) || 0),
          days: Math.max(1, Number(planDays) || 30),
          status: "published",
        },
      });
      setPlanFormSchoolId(null);
      onNotice("Published fixed-term School Pass plan via Peebee's shared checkout.");
      await loadSchools();
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setSavingPlan(false);
    }
  }

  async function togglePlanStatus(schoolId: string, plan: SchoolPlan) {
    setBusyId(`plan:${plan.id}`);
    onError(null);
    try {
      await adminRequest(
        `/admin/course-studio/schools/${encodeURIComponent(schoolId)}/plans/${encodeURIComponent(plan.id)}`,
        {
          method: "PATCH",
          body: { status: plan.status === "published" ? "draft" : "published" },
        },
      );
      await loadSchools();
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleAssignCourse(schoolId: string) {
    const courseId = assignCourseBySchool[schoolId];
    if (!courseId) return;
    setBusyId(`assign:${schoolId}`);
    onError(null);
    try {
      await adminRequest(`/admin/course-studio/schools/${encodeURIComponent(schoolId)}/courses`, {
        method: "POST",
        body: { courseIds: [courseId], action: "assign" },
      });
      setAssignCourseBySchool((prev) => ({ ...prev, [schoolId]: "" }));
      onNotice("Assigned Peebee course to school.");
      await Promise.all([loadSchools(), onMutated()]);
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Create Peebee School */}
      <section className="admin-card space-y-4 p-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
            <GraduationCap className="h-4 w-4 text-gold" />
            Create a Peebee School
          </h2>
          <p className="text-xs text-ink-500">
            A Peebee school (for example, <strong>Peebee Business School</strong>) is a growing catalogue. Active subscribers automatically unlock every published course in that school, including newly published courses. Third-party educator schools are strictly isolated and never modified here.
          </p>
        </div>

        <form onSubmit={(e) => void handleCreateSchool(e)} className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-ink">School name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Peebee Business School"
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-ink">Tagline</span>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Practical business skills for East African entrepreneurs"
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
            />
          </label>

          <label className="block space-y-1 sm:col-span-2">
            <span className="text-xs font-bold text-ink">Description / Bio</span>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="What learners gain by studying or subscribing to this Peebee school…"
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-xs text-ink"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-ink">Badge</span>
            <input
              type="text"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-ink">Location</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
            />
          </label>

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={creating || !name.trim()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>Create Peebee School</span>
            </button>
          </div>
        </form>
      </section>

      {/* Peebee Schools List */}
      <section className="admin-card space-y-4 p-5">
        <div className="space-y-0.5">
          <h2 className="text-base font-extrabold text-ink">Peebee Schools ({schools.length})</h2>
          <p className="text-xs text-ink-500">
            Manage school status, assign Peebee courses, and configure fixed-term School Passes using Peebee’s shared checkout.
          </p>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-ink-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading Peebee schools…
          </div>
        ) : schools.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-faint)] p-8 text-center text-xs text-ink-500">
            No Peebee schools yet. Create your first school above (e.g. Peebee Business School).
          </div>
        ) : (
          <div className="space-y-4">
            {schools.map((school) => {
              const unassignedCourses = courses.filter((c) => c.schoolId !== school.id);
              return (
                <div
                  key={school.id}
                  className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-black text-ink">{school.name}</h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            school.status === "active"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-red-500/15 text-red-600 dark:text-red-400"
                          }`}
                        >
                          {school.status}
                        </span>
                        <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[10px] font-bold text-ink">
                          {school.publishedCourses} published · {school.draftCourses} drafts · {school.activeSubscribers} active subscribers
                        </span>
                      </div>
                      {school.tagline && <p className="text-xs font-medium text-ink">{school.tagline}</p>}
                      <p className="text-[11px] text-ink-500">
                        Public page: <code>/peebee-schools/{school.slug}</code>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`${learnBaseUrl}/peebee-schools/${encodeURIComponent(school.slug)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>View public page</span>
                      </a>
                      <button
                        type="button"
                        disabled={busyId === `status:${school.id}`}
                        onClick={() => void toggleSchoolStatus(school)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink disabled:opacity-50"
                      >
                        {school.status === "active" ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
                            <span>Suspend</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Activate</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Assign existing Peebee course */}
                  {unassignedCourses.length > 0 && school.status === "active" && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-faint)] pt-3">
                      <select
                        value={assignCourseBySchool[school.id] || ""}
                        onChange={(e) =>
                          setAssignCourseBySchool((prev) => ({ ...prev, [school.id]: e.target.value }))
                        }
                        className="min-h-9 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs text-ink"
                      >
                        <option value="">Assign an existing Peebee course to {school.name}…</option>
                        {unassignedCourses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title} ({c.status === "published" && c.visibility === "public" ? "Published" : "Draft"})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!assignCourseBySchool[school.id] || busyId === `assign:${school.id}`}
                        onClick={() => void handleAssignCourse(school.id)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Assign</span>
                      </button>
                    </div>
                  )}

                  {/* School Pass Plans */}
                  <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-ink">
                        <Ticket className="h-3.5 w-3.5 text-gold" />
                        School Pass Plans ({school.plans.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setPlanFormSchoolId(planFormSchoolId === school.id ? null : school.id)}
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-[11px] font-bold text-ink"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add pass plan</span>
                      </button>
                    </div>

                    {planFormSchoolId === school.id && (
                      <div className="grid gap-2 rounded-xl border border-gold/40 bg-[rgb(var(--surface-card))] p-3 sm:grid-cols-4">
                        <input
                          type="text"
                          value={planTitle}
                          onChange={(e) => setPlanTitle(e.target.value)}
                          placeholder="Monthly School Pass"
                          className="min-h-9 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs text-ink sm:col-span-2"
                        />
                        <input
                          type="number"
                          min={0}
                          value={planPrice}
                          onChange={(e) => setPlanPrice(Number(e.target.value) || 0)}
                          placeholder="UGX"
                          className="min-h-9 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs text-ink"
                        />
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min={1}
                            value={planDays}
                            onChange={(e) => setPlanDays(Number(e.target.value) || 30)}
                            placeholder="Days"
                            className="min-h-9 w-20 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2 text-xs text-ink"
                          />
                          <button
                            type="button"
                            disabled={savingPlan}
                            onClick={() => void handleAddPlan(school.id)}
                            className="flex-1 rounded-lg bg-gold px-3 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                          >
                            Save
                          </button>
                        </div>
                        <p className="sm:col-span-4 flex items-center gap-1 text-[11px] text-ink-500">
                          <ShieldCheck className="h-3.5 w-3.5 text-gold" />
                          <span>Fixed-term pass via Peebee shared checkout (does not auto-renew).</span>
                        </p>
                      </div>
                    )}

                    {school.plans.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {school.plans.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-bold text-ink">{p.title}</p>
                              <p className="text-[11px] text-ink-500">
                                UGX {p.priceUgx.toLocaleString("en-UG")} · {p.days} days · Fixed-term (no auto-renew)
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busyId === `plan:${p.id}`}
                              onClick={() => void togglePlanStatus(school.id, p)}
                              className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                                p.status === "published"
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-[rgb(var(--surface-muted))] text-ink-500"
                              }`}
                            >
                              {p.status}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
