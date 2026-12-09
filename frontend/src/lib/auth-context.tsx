"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import * as api from "@/lib/api";

interface AuthState {
  username: string | null;
  /** True while the salary PIN unlock window is open. */
  salaryUnlocked: boolean;
  salaryPinSet: boolean;
  salaryUnlockedUntil: string | null;
  loading: boolean;
  sessionExpired: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  invalidate: () => void;
  setSalaryPin: (pin: string, currentPin?: string) => Promise<void>;
  unlockSalary: (pin: string) => Promise<void>;
  lockSalary: () => Promise<void>;
}

const SESSION_CHECK_RETRY_DELAYS_MS = [500, 1500, 3000];
const LOCKED: api.SalaryLockStatus = { salaryPinSet: false, salaryUnlockedUntil: null };

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [username, setUsername] = useState<string | null>(null);
  const [salary, setSalary] = useState<api.SalaryLockStatus>(LOCKED);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Only a 401 means "signed out". A home-screen app resuming from the background often has no
    // network for a moment, so transient failures are retried instead of bouncing to /login.
    async function checkSession() {
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await api.me();
          if (!cancelled) {
            setUsername(res.username);
            setSalary(salaryStatus(res));
          }
          return;
        } catch (err) {
          const unauthorized = err instanceof api.ApiError && err.status === 401;
          if (unauthorized || attempt >= SESSION_CHECK_RETRY_DELAYS_MS.length) {
            if (!cancelled) {
              setUsername(null);
              setSalary(LOCKED);
            }
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, SESSION_CHECK_RETRY_DELAYS_MS[attempt]));
          if (cancelled) return;
        }
      }
    }
    checkSession().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    api.setSessionExpiredHandler(() => {
      setSessionExpired(true);
      setUsername(null);
      setSalary(LOCKED);
    });
    return () => api.setSessionExpiredHandler(null);
  }, []);

  // The server closes the unlock window on its own; mirror that so salary entries disappear on time.
  const unlockedUntil = salary.salaryUnlockedUntil;
  useEffect(() => {
    if (!unlockedUntil) return;
    const remaining = new Date(unlockedUntil).getTime() - Date.now();
    const timer = setTimeout(() => {
      setSalary((current) => ({ ...current, salaryUnlockedUntil: null }));
    }, Math.max(remaining, 0));
    return () => clearTimeout(timer);
  }, [unlockedUntil]);

  const login = useCallback(async (user: string, password: string) => {
    const res = await api.login(user, password);
    setUsername(res.username);
    setSalary(salaryStatus(await api.me()));
    setSessionExpired(false);
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setUsername(null);
    setSalary(LOCKED);
  }, []);

  const invalidate = useCallback(() => {
    setUsername(null);
    setSalary(LOCKED);
  }, []);

  const setSalaryPin = useCallback(async (pin: string, currentPin?: string) => {
    setSalary(salaryStatus(await api.setSalaryPin(pin, currentPin)));
  }, []);

  const unlockSalary = useCallback(async (pin: string) => {
    setSalary(salaryStatus(await api.unlockSalary(pin)));
  }, []);

  const lockSalary = useCallback(async () => {
    // Hide salary on screen right away; the server confirms the lock afterwards.
    setSalary((current) => ({ ...current, salaryUnlockedUntil: null }));
    setSalary(salaryStatus(await api.lockSalary()));
  }, []);

  return (
    <AuthContext.Provider value={{
      username,
      salaryUnlocked: Boolean(salary.salaryUnlockedUntil),
      salaryPinSet: salary.salaryPinSet,
      salaryUnlockedUntil: salary.salaryUnlockedUntil,
      loading, sessionExpired, login, logout, invalidate, setSalaryPin, unlockSalary, lockSalary,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

function salaryStatus(status: api.SalaryLockStatus): api.SalaryLockStatus {
  return { salaryPinSet: Boolean(status.salaryPinSet), salaryUnlockedUntil: status.salaryUnlockedUntil ?? null };
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
