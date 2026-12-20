"use client";
import { providerCarStorage } from "@peebee/shared/provider-path";

import { resetNotificationSnapshots } from "@peebee/shared";

import type { AuthUser, CarMe } from "@peebee/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, TOKEN_KEY, USER_KEY } from "./api";

export type PartnerMode = "owner" | "driver";
const MODE_KEY = "peebee_partner_mode";

type AuthState = {
  user: AuthUser | null;
  ready: boolean;
  /** Owner/driver status and vehicles; null until loaded. */
  me: CarMe | null;
  meReady: boolean;
  mode: PartnerMode;
  setMode: (mode: PartnerMode) => void;
  refreshMe: () => Promise<void>;
  vehicleChoice: string;
  chooseVehicle: (id: string) => void;
  login: (identifier: string, password: string) => Promise<void>;
  register: (input: { name: string; email?: string; phone?: string; password: string }) => Promise<void>;
  setSession: (token: string, user: AuthUser) => void;
  logout: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<CarMe | null>(null);
  const [meReady, setMeReady] = useState(false);
  const [driverChoice, setDriverChoice] = useState<{ userId: string; vehicleId: string } | null>(null);
  const vehicleChoice = driverChoice && driverChoice.userId === user?.id ? driverChoice.vehicleId : "";
  const chooseVehicle = useCallback((vehicleId: string) => {
    if (user?.id) setDriverChoice({ userId: user.id, vehicleId });
  }, [user?.id]);
  const [mode, setModeState] = useState<PartnerMode>("driver");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(USER_KEY);
      if (raw) setUser(JSON.parse(raw) as AuthUser);
      const stored = providerCarStorage().getItem(MODE_KEY);
      if (stored === "owner" || stored === "driver") setModeState(stored);
    } finally {
      setReady(true);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    if (!user) {
      setMe(null);
      setMeReady(true);
      return;
    }
    try {
      setMe(await api.carMe());
    } catch {
      setMe(null);
    } finally {
      setMeReady(true);
    }
  }, [user]);

  useEffect(() => {
    setMeReady(false);
    void refreshMe();
  }, [refreshMe]);

  const setMode = useCallback((next: PartnerMode) => {
    providerCarStorage().setItem(MODE_KEY, next);
    setModeState(next);
  }, []);

  const persist = useCallback((token: string, nextUser: AuthUser) => {
    resetNotificationSnapshots();
    if (nextUser.role !== "customer") throw new Error("Use a customer account for Peebee Car.");
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const result = await api.login({ identifier, password });
    persist(result.token, result.user);
  }, [persist]);

  const register = useCallback(async (input: { name: string; email?: string; phone?: string; password: string }) => {
    const result = await api.register({ ...input, role: "customer" });
    persist(result.token, result.user);
  }, [persist]);

  const logout = useCallback(() => {
    // Cached pages and data belong to the signed-in account; drop them on logout.
    navigator.serviceWorker?.controller?.postMessage("clear-runtime-cache");
    resetNotificationSnapshots();
    void api.logout().catch(() => undefined);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setMe(null);
    setDriverChoice(null);
  }, []);

  const value = useMemo(
    () => ({ user, ready, me, meReady, mode, setMode, refreshMe, vehicleChoice, chooseVehicle, login, register, setSession: persist, logout }),
    [user, ready, me, meReady, mode, setMode, refreshMe, vehicleChoice, chooseVehicle, login, register, persist, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
