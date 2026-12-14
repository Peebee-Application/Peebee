"use client";

import { ApiError, resetNotificationSnapshots } from "@peebee/shared";

import type { AuthUser, Restaurant } from "@peebee/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, TOKEN_KEY, USER_KEY } from "./api";

type AuthState = {
  user: AuthUser | null;
  ready: boolean;
  /** Null until refreshRestaurant resolves. Distinguish "not loaded yet"
   * from "no restaurant registered yet" via restaurantReady. */
  restaurant: Restaurant | null;
  restaurantReady: boolean;
  refreshRestaurant: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (input: { phone?: string; email?: string; name: string; password: string }) => Promise<void>;
  logout: () => void;
  /** Patches the persisted user in place (e.g. after OTP verification succeeds) without a new token. */
  updateUser: (user: AuthUser) => void;
  /** Signs the browser in directly with an already-issued token (e.g. after a password reset). */
  setSession: (token: string, user: AuthUser) => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  // Which signed-in account the restaurant below was loaded for. Ready only once it matches the current account,
  // so a screen never acts on the empty state from before the stored session was read.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(USER_KEY);
      if (raw) setUser(JSON.parse(raw) as AuthUser);
    } catch {
      // ignore corrupt storage
    } finally {
      setReady(true);
    }
  }, []);

  // A restaurant owner isn't (yet) a first-class users.role — it's a
  // customer-role account that may or may not own a restaurants row. A
  // 404 here just means "hasn't registered one yet", not an error.
  const refreshRestaurant = useCallback(async () => {
    if (!user || user.role !== "customer") {
      setRestaurant(null);
      setLoadedFor(user ? user.id : "signed-out");
      return;
    }
    try {
      const res = await api.myRestaurant();
      setRestaurant(res.restaurant);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setRestaurant(null);
    } finally {
      setLoadedFor(user.id);
    }
  }, [user]);
  const restaurantReady = ready && loadedFor === (user ? user.id : "signed-out");

  useEffect(() => {
    void refreshRestaurant();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Keep the server-controlled working-hours state fresh on every seller tab.
  useEffect(() => {
    if (!user?.id || !restaurant?.id) return;
    const refresh = () => { if (document.visibilityState === "visible") void refreshRestaurant(); };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [user?.id, restaurant?.id, refreshRestaurant]);

  const persist = useCallback((token: string, nextUser: AuthUser) => {
    resetNotificationSnapshots();
    window.localStorage.setItem(TOKEN_KEY, token);
    window.localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const res = await api.login({ identifier, password });
      if (res.user.role === "rider") {
        throw new Error("This account is registered as a rider. Please sign in from the rider app instead.");
      }
      if (res.user.role === "admin") {
        throw new Error("This account is registered as staff. Please sign in from the admin app instead.");
      }
      persist(res.token, res.user);
    },
    [persist],
  );

  const register = useCallback(
    async (input: { phone?: string; email?: string; name: string; password: string }) => {
      const res = await api.register({ ...input, role: "customer" });
      persist(res.token, res.user);
    },
    [persist],
  );

  const logout = useCallback(() => {
    resetNotificationSnapshots();
    // Order matters: this call reads the token out of local storage to
    // authenticate itself, so it has to be started before the token is
    // removed. Signing out doesn't wait on it or fail with it — the local
    // session goes either way — but without it the token stays valid on the
    // server for the rest of its life.
    const revoked = api.logout().catch(() => undefined);
    // A shared device shouldn't see this account's cached menu data — the
    // service worker's runtime cache is keyed by URL, not by who's signed
    // in, so it has to be cleared explicitly.
    navigator.serviceWorker?.controller?.postMessage("clear-runtime-cache");
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
    setUser(null);
    setRestaurant(null);
    void revoked;
  }, []);

  const updateUser = useCallback((nextUser: AuthUser) => {
    window.localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  const value = useMemo(
    () => ({
      user,
      ready,
      restaurant,
      restaurantReady,
      refreshRestaurant,
      login,
      register,
      logout,
      updateUser,
      setSession: persist,
    }),
    [user, ready, restaurant, restaurantReady, refreshRestaurant, login, register, logout, updateUser, persist],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
