"use client";

import { Camera, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { decodePhoto, ProfilePhotoCrop } from "./account/ProfilePhotoCrop";

const MAX_BYTES = 25 * 1024 * 1024;

type Source = Awaited<ReturnType<typeof decodePhoto>>;

/**
 * The customer's own photo — the same trust signal a rider's photo already
 * gives customers, the other way round: once a rider is matched, they see
 * who they're delivering to. Tapping the avatar (or its camera badge) opens
 * the gallery on phones or a file dialog elsewhere; the chosen photo is then
 * cropped, zoomed and straightened before it is saved.
 */
export function ProfilePhoto({ size = "md", initials, version = 0, onSaved }: { size?: "md" | "lg"; initials?: string; version?: number; onSaved?: () => void } = {}) {
  const { user, updateUser } = useAuth();
  const large = size === "lg";
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Source | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user?.id || !user.hasProfilePhoto) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear a stale object URL when the photo is removed
      setPhotoUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    api
      .userPhotoBlob(user.id)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPhotoUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [user, version, localUrl]);

  async function onPick(file: File) {
    setError(null);
    if (file.type && !file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) {
      setError("Choose a photo.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("That photo is too large.");
      return;
    }
    setBusy(true);
    try {
      const src = await decodePhoto(file);
      setPending(src);
    } catch {
      setError("Couldn't open that photo.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function closeCrop() {
    pending?.release();
    setPending(null);
  }

  async function saveCropped(file: File) {
    await api.uploadUserProfilePhoto(file);
    const url = URL.createObjectURL(file);
    setLocalUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
    if (user) updateUser({ ...user, hasProfilePhoto: true });
    onSaved?.();
    closeCrop();
  }

  const shown = localUrl ?? photoUrl;

  return (
    <span className="relative shrink-0">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onPick(file);
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={shown ? "Change profile photo" : "Add profile photo"}
        className={`relative flex items-center justify-center rounded-full disabled:opacity-60 ${large ? "h-[112px] w-[112px] bg-gold text-[42px] font-extrabold tracking-tight text-[#111]" : "h-12 w-12 bg-gold/15 text-gold"}`}
      >
        <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="" className="h-full w-full object-cover" />
          ) : initials ? (
            <span aria-hidden>{initials}</span>
          ) : (
            <User className={large ? "h-8 w-8" : "h-6 w-6"} strokeWidth={1.75} aria-hidden />
          )}
        </span>
        <span aria-hidden className={`profile-photo-badge absolute flex items-center justify-center rounded-full bg-ink text-white ${large ? "-bottom-0.5 -right-0.5 h-8 w-8 ring-[3px] ring-[var(--stage-card,#faf7f0)]" : "-bottom-0.5 -right-0.5 h-5 w-5 ring-2 ring-[rgb(var(--surface-card))]"}`}>
          <Camera className={large ? "h-3.5 w-3.5" : "h-2.5 w-2.5"} strokeWidth={2.5} aria-hidden />
        </span>
      </button>
      {error && <span role="alert" className="absolute left-0 top-full mt-1 w-40 text-xs text-red-600">{error}</span>}
      {pending && <ProfilePhotoCrop src={pending} onCancel={closeCrop} onUse={saveCropped} />}
    </span>
  );
}
