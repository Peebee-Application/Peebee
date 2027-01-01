"use client";

import { Eye, EyeOff, Lock, Mail, Phone, Ticket, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthNoticeView, useAuthKeyboard } from "./AccountAuthUi.js";
import { identifierInputMode, identifierIsValid, identifierKind } from "./account-id.js";
import { classifyAuthError, type AuthNotice } from "./auth-notice.js";

type Mode = "login" | "signup";

export function AccountLogin({ login, register, renderGoogle, previewInviteCode, browsingEnabled = false, configReady = true,
  title = "Your day, delivered.", description = "Rides, food, shopping and parcels in one app." }: {
  login: (identifier: string, password: string) => Promise<void>;
  register: (input: { email?: string; phone?: string; name: string; password: string; inviteCode?: string }) => Promise<void>;
  renderGoogle: (onNotice: (notice: AuthNotice | null) => void) => React.ReactNode;
  previewInviteCode?: (code: string) => Promise<{ valid: boolean; code: string | null; benefits: string[] }>;
  browsingEnabled?: boolean; configReady?: boolean; title?: string; description?: string;
}) {
  useAuthKeyboard();
  const [mode, setMode] = useState<Mode>("login");
  const [identifier, setIdentifier] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [invitePreview, setInvitePreview] = useState<{ code: string; valid: boolean; benefits: string[] } | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [notice, setNotice] = useState<AuthNotice | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get("ref")?.trim().toUpperCase() ?? "";
      const modeParam = params.get("mode");
      let saved = "";
      try {
        const item = JSON.parse(sessionStorage.getItem("peebee_invite_pending") ?? "null");
        if (item && typeof item.code === "string" && Number(item.exp) > Date.now()) {
          saved = item.code.trim().toUpperCase();
        }
      } catch {}
      const code = /^[A-Z0-9]{4,12}$/.test(fromUrl) ? fromUrl : /^[A-Z0-9]{4,12}$/.test(saved) ? saved : "";
      if (code) {
        queueMicrotask(() => {
          setInviteCode(code);
          if (fromUrl || modeParam === "signup") setMode("signup");
        });
      } else if (modeParam === "signup") {
        queueMicrotask(() => setMode("signup"));
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (mode !== "signup" || !previewInviteCode) {
      queueMicrotask(() => setInvitePreview(null));
      return;
    }
    const clean = inviteCode.trim().toUpperCase().replace(/\s+/g, "");
    if (clean.length < 4 || !/^[A-Z0-9]{4,12}$/.test(clean)) {
      queueMicrotask(() => setInvitePreview(null));
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void previewInviteCode(clean)
        .then((res) => { if (alive) setInvitePreview({ code: clean, valid: res.valid, benefits: res.benefits ?? [] }); })
        .catch(() => { if (alive) setInvitePreview(null); });
    }, 300);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [mode, inviteCode, previewInviteCode]);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), 3500);
    return () => window.clearTimeout(timer);
  }, [busy]);

  const kind = identifierKind(identifier);
  const idValid = identifierIsValid(identifier);
  const revealed = identifier.trim().length > 0;
  const canSubmit =
    mode === "login"
      ? idValid && password.length > 0
      : idValid && name.trim().length >= 2 && password.length >= 6;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setNotice(null);
    setSlow(false);
    setBusy(true);
    try {
      if (mode === "login") {
        await login(identifier.trim(), password);
      } else {
        const cleanInvite = inviteCode.trim().toUpperCase().replace(/\s+/g, "");
        if (kind === "email") {
          await register({ email: identifier.trim(), name: name.trim(), password, ...(cleanInvite ? { inviteCode: cleanInvite } : {}) });
        } else {
          await register({ phone: identifier.trim(), name: name.trim(), password, ...(cleanInvite ? { inviteCode: cleanInvite } : {}) });
        }
        try { sessionStorage.removeItem("peebee_invite_pending"); } catch {}
      }
    } catch (err) {
      setNotice(classifyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    if (busy || next === mode) return;
    setMode(next);
    setNotice(null);
  }

  return (
    <main className="account-blend">
      {/* Top half: full-bleed hero image seamlessly dissolving into the cream canvas */}
      <div className="account-blend-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/auth-illustration.webp"
          alt=""
          width={1536}
          height={1024}
          draggable={false}
          className="account-blend-img"
        />
        <div className="account-blend-fade" aria-hidden="true" />
        <header className="account-blend-bar">
          <span className="account-blend-wordmark">Peebee</span>
          {configReady && browsingEnabled && (
            <Link href="/" className="account-blend-browse">
              Browse
            </Link>
          )}
        </header>
      </div>

      {/* Bottom half: seamless editorial header, Google at top, progressive-reveal form below */}
      <div className="account-blend-body">
        <div className="account-blend-head">
          <h1 className="account-blend-title">{title}</h1>
          <p className="account-blend-sub">{description}</p>
        </div>

        <div className="account-blend-google">
          {renderGoogle(setNotice)}
        </div>

        <div className="account-blend-or" aria-hidden="true">
          or
        </div>

        <div className="account-blend-tabs-wrap">
          <div className="account-blend-tabs" role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`account-blend-tab${mode === "login" ? " is-active" : ""}`}
              disabled={busy}
              onClick={() => switchMode("login")}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              className={`account-blend-tab${mode === "signup" ? " is-active" : ""}`}
              disabled={busy}
              onClick={() => switchMode("signup")}
            >
              Create account
            </button>
          </div>
        </div>

        <form className="account-blend-form" onSubmit={(e) => void handleSubmit(e)}>
          <label
            className={`account-blend-field field-box${busy ? " is-locked" : ""}${notice?.tone === "error" ? " is-invalid" : ""}`}
            htmlFor="login-identifier"
          >
            <span className="account-icon" aria-hidden="true">
              {kind === "email" ? (
                <Mail className="h-[19px] w-[19px]" strokeWidth={1.9} />
              ) : (
                <Phone className="h-[19px] w-[19px]" strokeWidth={1.9} />
              )}
            </span>
            <input
              id="login-identifier"
              aria-label="Phone number or email"
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                setNotice(null);
              }}
              placeholder="Phone number or email"
              type={kind === "email" ? "email" : "text"}
              inputMode={identifierInputMode(identifier)}
              autoComplete="username"
              disabled={busy}
              aria-invalid={notice?.tone === "error" || undefined}
            />
          </label>

          <div
            className={`account-blend-reveal${revealed ? " is-open" : ""}`}
            aria-hidden={!revealed}
          >
            <div className="account-blend-reveal-inner">
              {mode === "signup" && (
                <label
                  className={`account-blend-field field-box${busy ? " is-locked" : ""}`}
                  htmlFor="signup-name"
                >
                  <span className="account-icon" aria-hidden="true">
                    <User className="h-[19px] w-[19px]" strokeWidth={1.9} />
                  </span>
                  <input
                    id="signup-name"
                    aria-label="Full name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNotice(null);
                    }}
                    placeholder="Full name"
                    type="text"
                    autoComplete="name"
                    disabled={busy}
                    tabIndex={revealed ? undefined : -1}
                  />
                </label>
              )}

              <div
                className={`account-blend-field field-box${busy ? " is-locked" : ""}${notice?.tone === "error" ? " is-invalid" : ""}`}
              >
                <span className="account-icon" aria-hidden="true">
                  <Lock className="h-[19px] w-[19px]" strokeWidth={1.9} />
                </span>
                <input
                  id="login-password"
                  aria-label={mode === "signup" ? "Password (at least 6 characters)" : "Password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setNotice(null);
                  }}
                  placeholder={mode === "signup" ? "Password · at least 6 characters" : "Password"}
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  disabled={busy}
                  aria-invalid={notice?.tone === "error" || undefined}
                  tabIndex={revealed ? undefined : -1}
                />
                <button
                  type="button"
                  className="account-eye"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={busy}
                  tabIndex={revealed ? undefined : -1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden />
                  ) : (
                    <Eye className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden />
                  )}
                </button>
              </div>

              {mode === "signup" && (
                <>
                  <label
                    className={`account-blend-field field-box${busy ? " is-locked" : ""}`}
                    htmlFor="signup-invite-code"
                  >
                    <span className="account-icon" aria-hidden="true">
                      <Ticket className="h-[19px] w-[19px]" strokeWidth={1.9} />
                    </span>
                    <input
                      id="signup-invite-code"
                      aria-label="Invite code (optional)"
                      value={inviteCode}
                      maxLength={12}
                      onChange={(e) => {
                        setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                        setNotice(null);
                      }}
                      placeholder="Invite code (optional)"
                      type="text"
                      autoCapitalize="characters"
                      autoComplete="off"
                      disabled={busy}
                      tabIndex={revealed ? undefined : -1}
                    />
                  </label>
                  {invitePreview && invitePreview.code === inviteCode.trim().toUpperCase() && (
                    invitePreview.valid ? (
                      <div role="status" className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-ink">
                        <p className="font-semibold">Invite code {invitePreview.code} applied</p>
                        {invitePreview.benefits.length > 0 && (
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-500">
                            {invitePreview.benefits.map((b) => <li key={b}>{b}</li>)}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <p role="status" className="px-1 text-xs text-danger">Invite code not found. Check it or leave it blank.</p>
                    )
                  )}
                </>
              )}

              {mode === "login" && (
                <div className="account-blend-forgot">
                  <Link href="/forgot-password" tabIndex={revealed ? undefined : -1}>
                    Forgot password?
                  </Link>
                </div>
              )}
            </div>
          </div>

          {notice && (
            <AuthNoticeView
              notice={notice}
              onRetry={() => {
                if (canSubmit && !busy) {
                  void handleSubmit({ preventDefault() {} } as React.FormEvent);
                }
              }}
            />
          )}

          <button
            type="submit"
            className={`account-btn account-btn-blend${busy ? " is-busy" : ""}`}
            disabled={!canSubmit || busy}
            aria-busy={busy || undefined}
          >
            {busy && <span className="account-spin" aria-hidden />}
            {busy
              ? mode === "login"
                ? "Signing you in…"
                : "Creating account…"
              : mode === "login"
                ? "Log in"
                : "Create account"}
          </button>

          {slow && busy && <AuthNoticeView notice={{ tone: "info", message: "Still working…" }} />}
        </form>

        <p className="account-blend-legal">
          <a href="https://peebee.online/terms" target="_blank" rel="noreferrer">
            Terms
          </a>
          {" · "}
          <a href="https://peebee.online/privacy" target="_blank" rel="noreferrer">
            Privacy
          </a>
          {" · "}
          <Link href="/help">Help</Link>
        </p>
      </div>
    </main>
  );
}
