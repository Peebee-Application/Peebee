"use client";

import { useEffect, useState } from "react";
import type { PracticalTask } from "../ai/providers.js";
import { Select } from "../Select";

type AuthHeadersFn = () => Record<string, string>;

export function CourseCommunityPanels({
  courseId,
  lessonId,
  practicalTask,
  hasAccess,
  apiBase = "/v1/learn",
  getAuthHeaders,
}: {
  courseId: string;
  lessonId?: string | null;
  practicalTask?: PracticalTask | null;
  hasAccess: boolean;
  apiBase?: string;
  getAuthHeaders: AuthHeadersFn;
}) {
  const [activeTab, setActiveTab] = useState<"task" | "feedback" | "reviews" | "qa" | "chat" | "report">(
    practicalTask ? "task" : "qa",
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Practical task state
  const [submissionText, setSubmissionText] = useState("");
  const [checkedRubric, setCheckedRubric] = useState<string[]>([]);

  // Private feedback state (separate from public reviews, editable in My Learning)
  const [whatLearned, setWhatLearned] = useState("");
  const [whatCanDoNow, setWhatCanDoNow] = useState("");
  const [whatWasUnclear, setWhatWasUnclear] = useState("");

  // Public review state
  const [stars, setStars] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [publicReviews, setPublicReviews] = useState<
    Array<{ id: string; reviewerName: string; stars: number; comment: string; verifiedBuyer: boolean }>
  >([]);

  // Q&A state
  const [questions, setQuestions] = useState<
    Array<{
      id: string;
      title: string;
      body: string;
      authorName: string;
      isPinnedToLesson: boolean;
      answers: Array<{ id: string; authorName: string; body: string; isStaffReply: boolean; isAccepted: boolean }>;
    }>
  >([]);
  const [qTitle, setQTitle] = useState("");
  const [qBody, setQBody] = useState("");

  // Shared course chat state
  const [chatNotice, setChatNotice] = useState("");
  const [chatMuted, setChatMuted] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    Array<{ id: string; senderDisplayName: string; senderRole: string; body: string; createdAt: string }>
  >([]);
  const [chatInput, setChatInput] = useState("");
  const [chatUnavailable, setChatUnavailable] = useState<string | null>(null);

  // Report a problem state (available before completion!)
  const [reportCategory, setReportCategory] = useState("factual_error");
  const [reportDesc, setReportDesc] = useState("");

  const headers = () => ({ "Content-Type": "application/json", ...getAuthHeaders() });

  useEffect(() => {
    fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/reviews`)
      .then((r) => (r.ok ? r.json() : { reviews: [] }))
      .then((d: { reviews?: typeof publicReviews }) => setPublicReviews(d.reviews ?? []))
      .catch(() => undefined);
  }, [apiBase, courseId]);

  useEffect(() => {
    if (!hasAccess) return;
    if (activeTab === "feedback") {
      fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/feedback/me`, { headers: headers() })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { feedback?: { whatLearned: string; whatCanDoNow: string; whatWasUnclear: string } } | null) => {
          if (d?.feedback) {
            setWhatLearned(d.feedback.whatLearned);
            setWhatCanDoNow(d.feedback.whatCanDoNow);
            setWhatWasUnclear(d.feedback.whatWasUnclear);
          }
        })
        .catch(() => undefined);
    } else if (activeTab === "qa") {
      const qs = lessonId ? `?lessonId=${encodeURIComponent(lessonId)}` : "";
      fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/qa${qs}`, { headers: headers() })
        .then((r) => (r.ok ? r.json() : { questions: [] }))
        .then((d: { questions?: typeof questions }) => setQuestions(d.questions ?? []))
        .catch(() => undefined);
    } else if (activeTab === "chat") {
      fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/chat/messages`, { headers: headers() })
        .then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            setChatUnavailable(data.message || "Shared course chat is not enabled for this course.");
            return;
          }
          setChatUnavailable(null);
          setChatNotice(data.room?.roomNotice || "");
          setChatMuted(Boolean(data.room?.muted));
          setChatMessages(data.messages ?? []);
        })
        .catch(() => setChatUnavailable("Could not load course chat."));
    }
  }, [activeTab, apiBase, courseId, lessonId, hasAccess]);

  const submitPracticalTask = async () => {
    setStatusMsg(null);
    const res = await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/practical-task/submit`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ submissionText, checkedRubricIds: checkedRubric }),
    });
    const data = await res.json().catch(() => ({}));
    setStatusMsg(res.ok ? data.note || "Practical task submitted." : data.message || "Could not submit task.");
  };

  const savePrivateFeedback = async () => {
    setStatusMsg(null);
    const res = await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/feedback/me`, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({ whatLearned, whatCanDoNow, whatWasUnclear }),
    });
    const data = await res.json().catch(() => ({}));
    setStatusMsg(res.ok ? data.message || "Private feedback saved." : data.message || "Could not save feedback.");
  };

  const savePublicReview = async () => {
    setStatusMsg(null);
    const res = await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/reviews/me`, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({ stars, comment: reviewComment }),
    });
    const data = await res.json().catch(() => ({}));
    setStatusMsg(res.ok ? "Public review saved." : data.message || "Could not save public review.");
  };

  const askQuestion = async () => {
    setStatusMsg(null);
    const res = await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/qa/questions`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ lessonId: lessonId ?? null, title: qTitle, body: qBody }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setQTitle("");
      setQBody("");
      setStatusMsg("Question posted to course Q&A.");
    } else {
      setStatusMsg(data.message || "Could not post question.");
    }
  };

  const sendChatMessage = async () => {
    if (!chatInput.trim()) return;
    const res = await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/chat/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ body: chatInput }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setChatInput("");
      setStatusMsg(data.heldForModeration ? "Message held for moderator review (minor safeguards)." : null);
    } else {
      setStatusMsg(data.message || "Could not send message.");
    }
  };

  const submitProblemReport = async () => {
    setStatusMsg(null);
    const res = await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/report-problem`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ lessonId: lessonId ?? null, category: reportCategory, description: reportDesc }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setReportDesc("");
      setStatusMsg("Problem report submitted to course staff.");
    } else {
      setStatusMsg(data.message || "Could not submit report.");
    }
  };

  return (
    <section className="space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-ink sm:p-5">
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Course community and feedback">
        {[
          ...(practicalTask ? [{ id: "task" as const, label: "Practical Task" }] : []),
          { id: "qa" as const, label: "Q&A" },
          { id: "feedback" as const, label: "Private Feedback" },
          { id: "reviews" as const, label: "Public Reviews" },
          { id: "chat" as const, label: "Course Chat" },
          { id: "report" as const, label: "Report a Problem" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setStatusMsg(null);
            }}
            className={`min-h-10 shrink-0 rounded-full px-3.5 text-xs font-bold transition ${
              activeTab === tab.id ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink-500"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <p className="rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs font-semibold text-ink">{statusMsg}</p>
      )}

      {activeTab === "task" && practicalTask && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-black">{practicalTask.title}</h3>
            <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-1 text-[11px] font-bold">
              Feedback:{" "}
              {practicalTask.feedbackMode === "educator_reviewed"
                ? "Educator-reviewed"
                : practicalTask.feedbackMode === "automated"
                  ? "Automated rubric check"
                  : "Self-check"}
            </span>
          </div>
          <p className="text-xs text-ink-500">
            <strong>Outcome:</strong> {practicalTask.outcomeStatement}
          </p>
          <p className="text-sm">{practicalTask.instructions}</p>
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Success criteria</p>
            {practicalTask.rubric.map((item) => (
              <label key={item.id} className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={checkedRubric.includes(item.id)}
                  onChange={(e) =>
                    setCheckedRubric((prev) =>
                      e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                    )
                  }
                />
                <span>{item.criterion}</span>
              </label>
            ))}
          </div>
          <textarea
            rows={4}
            value={submissionText}
            onChange={(e) => setSubmissionText(e.target.value)}
            placeholder="Write your practical solution and explain your reasoning..."
            className="w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-sm outline-none focus:border-gold"
          />
          <button
            type="button"
            onClick={submitPracticalTask}
            className="min-h-11 rounded-2xl bg-gold px-5 text-sm font-black text-ink-gold"
          >
            Submit practical task
          </button>
        </div>
      )}

      {activeTab === "feedback" && (
        <div className="space-y-3">
          <div>
            <h3 className="text-base font-black">Private Course Feedback</h3>
            <p className="text-xs text-ink-500">
              Shared only with authorized course staff to improve this course version. Never published as a public review without separate permission.
            </p>
          </div>
          <textarea
            rows={2}
            value={whatLearned}
            onChange={(e) => setWhatLearned(e.target.value)}
            placeholder="What did you learn?"
            className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
          />
          <textarea
            rows={2}
            value={whatCanDoNow}
            onChange={(e) => setWhatCanDoNow(e.target.value)}
            placeholder="What can you do now that you couldn't before?"
            className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
          />
          <textarea
            rows={2}
            value={whatWasUnclear}
            onChange={(e) => setWhatWasUnclear(e.target.value)}
            placeholder="What was still missing or unclear?"
            className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
          />
          <button
            type="button"
            onClick={savePrivateFeedback}
            className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold"
          >
            Save private feedback
          </button>
        </div>
      )}

      {activeTab === "reviews" && (
        <div className="space-y-4">
          <div className="space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3.5">
            <h3 className="text-sm font-black">Leave an opt-in public review</h3>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStars(n)}
                  className={`h-8 w-8 rounded-lg text-xs font-black ${stars >= n ? "bg-gold text-ink-gold" : "bg-white/60 text-ink-500"}`}
                >
                  {n}★
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share what this course helped you achieve..."
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-2.5 text-sm"
            />
            <button
              type="button"
              onClick={savePublicReview}
              className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold"
            >
              Publish review
            </button>
          </div>
          <div className="space-y-2">
            {publicReviews.map((rev) => (
              <div key={rev.id} className="rounded-2xl border border-[var(--border-faint)] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{rev.reviewerName}</span>
                  <div className="flex items-center gap-2">
                    {rev.verifiedBuyer && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                        Verified buyer
                      </span>
                    )}
                    <span className="font-black">{rev.stars}★</span>
                  </div>
                </div>
                {rev.comment && <p className="mt-1 text-ink-500">{rev.comment}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "qa" && (
        <div className="space-y-3">
          <div className="space-y-2">
            <input
              value={qTitle}
              onChange={(e) => setQTitle(e.target.value)}
              placeholder="Ask a question about this lesson or course..."
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm"
            />
            <textarea
              rows={2}
              value={qBody}
              onChange={(e) => setQBody(e.target.value)}
              placeholder="Add context or what you already tried..."
              className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
            />
            <button
              type="button"
              onClick={askQuestion}
              className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold"
            >
              Post question
            </button>
          </div>
          <div className="space-y-2">
            {questions.map((q) => (
              <div key={q.id} className="rounded-2xl border border-[var(--border-faint)] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black">{q.title}</span>
                  {q.isPinnedToLesson && (
                    <span className="rounded-full bg-gold/25 px-2 py-0.5 text-[10px] font-bold">Pinned</span>
                  )}
                </div>
                <p className="mt-1 text-ink-500">{q.body}</p>
                {q.answers.map((a) => (
                  <div key={a.id} className="mt-2 rounded-xl bg-[rgb(var(--surface-muted))] p-2">
                    <p className="font-bold">
                      {a.authorName} {a.isStaffReply ? "· Staff" : ""} {a.isAccepted ? "· Accepted" : ""}
                    </p>
                    <p className="mt-0.5 text-ink-500">{a.body}</p>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "chat" && (
        <div className="space-y-3">
          {chatUnavailable ? (
            <p className="text-xs text-ink-500">{chatUnavailable}</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] p-2.5 text-xs">
                <span className="text-ink-500">{chatNotice}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/chat/mute`, {
                      method: "POST",
                      headers: headers(),
                      body: JSON.stringify({ muted: !chatMuted }),
                    });
                    setChatMuted((m) => !m);
                  }}
                  className="shrink-0 rounded-lg border border-[var(--border-faint)] px-2.5 py-1 font-bold"
                >
                  {chatMuted ? "Unmute" : "Mute"}
                </button>
              </div>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {chatMessages.map((m) => (
                  <div key={m.id} className="rounded-xl bg-[rgb(var(--surface-muted))] p-2.5 text-xs">
                    <span className="font-bold">{m.senderDisplayName}</span>{" "}
                    <span className="text-[10px] uppercase text-ink-500">({m.senderRole})</span>
                    <p className="mt-1">{m.body}</p>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Write to the shared course room..."
                  className="min-h-10 flex-1 rounded-xl border border-[var(--border-faint)] px-3 text-sm"
                />
                <button
                  type="button"
                  onClick={sendChatMessage}
                  className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold"
                >
                  Send
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === "report" && (
        <div className="space-y-3">
          <div>
            <h3 className="text-base font-black">Report a Problem</h3>
            <p className="text-xs text-ink-500">
              Flag factual errors, broken media, or rights/safety concerns at any time—even before completing the course.
            </p>
          </div>
          <Select
            aria-label="Report category"
            sizing="stretch"
            value={reportCategory}
            onValueChange={setReportCategory}
            className="min-h-10 rounded-xl text-sm"
          >
            <option value="factual_error">Factual error</option>
            <option value="broken_media">Broken media or link</option>
            <option value="misleading_claim">Misleading claim</option>
            <option value="copyright">Copyright / rights concern</option>
            <option value="safety">Safety concern</option>
            <option value="other">Other</option>
          </Select>
          <textarea
            rows={3}
            value={reportDesc}
            onChange={(e) => setReportDesc(e.target.value)}
            placeholder="Describe the issue clearly so course staff can review and publish a correction..."
            className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
          />
          <button
            type="button"
            onClick={submitProblemReport}
            className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold"
          >
            Submit problem report
          </button>
        </div>
      )}
    </section>
  );
}
