"use client";

import { Eye, EyeOff, Lock, Mail, Phone, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthNoticeView, useAuthKeyboard } from "./AccountAuthUi.js";
import { identifierInputMode, identifierIsValid, identifierKind } from "./account-id.js";
import { classifyAuthError, type AuthNotice } from "./auth-notice.js";

type Mode = "login" | "signup";

export function AccountLogin({ login, register, renderGoogle, browsingEnabled = false, configReady = true,
  title = "Your day, delivered.", description = "Rides, food, shopping and parcels in one app." }: {
  login: (identifier: string, password: string) => Promise<void>;
  register: (input: { email?: string; phone?: string; name: string; password: string }) => Promise<void>;
  renderGoogle: (onNotice: (notice: AuthNotice | null) => void) => React.ReactNode;
  browsingEnabled?: boolean; configReady?: boolean; title?: string; description?: string;
}) {
  useAuthKeyboard();
  const [mode, setMode] = useState<Mode>("login");
  const [identifier, setIdentifier] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [notice, setNotice] = useState<AuthNotice | null>(null);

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
      } else if (kind === "email") {
        await register({ email: identifier.trim(), name: name.trim(), password });
      } else {
        await register({ phone: identifier.trim(), name: name.trim(), password });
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
