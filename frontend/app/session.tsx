"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError } from "./api";

type Session = { token: string; name: string; canManageHomes: boolean };
type User = { name: string | null; email: string | null; can_manage_homes?: boolean };
type SessionContextValue = {
  session: Session | null;
  ready: boolean;
  signIn: (token: string, user: User) => void;
  signOut: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);
const AdminSessionContext = createContext<SessionContextValue | null>(null);

function useStoredSession(storageKey: string, profilePath: string): SessionContextValue {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null") as Session | null;
        if (saved && typeof saved.token === "string" && typeof saved.name === "string") {
          try {
            const user = await api<User>(profilePath, {
              headers: { Authorization: `Bearer ${saved.token}` },
            });
            saved.name = user.name || user.email || saved.name;
            saved.canManageHomes = user.can_manage_homes === true;
            sessionStorage.setItem(storageKey, JSON.stringify(saved));
          } catch (error) {
            if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
              sessionStorage.removeItem(storageKey);
              return;
            }
          }
          if (active) setSession(saved);
        }
      } catch {
        sessionStorage.removeItem(storageKey);
      } finally {
        if (active) setReady(true);
      }
    }
    void restore();
    return () => { active = false; };
  }, [storageKey, profilePath]);

  useEffect(() => {
    function unauthorized(event: Event) {
      const authorization = (event as CustomEvent<string>).detail;
      if (session && authorization === `Bearer ${session.token}`) signOut();
    }
    window.addEventListener("ensonho:unauthorized", unauthorized);
    return () => window.removeEventListener("ensonho:unauthorized", unauthorized);
  }, [session]);

  function signIn(token: string, user: User) {
    const next = { token, name: user.name || user.email || "", canManageHomes: user.can_manage_homes === true };
    sessionStorage.setItem(storageKey, JSON.stringify(next));
    setSession(next);
  }

  function signOut() {
    sessionStorage.removeItem(storageKey);
    setSession(null);
  }

  return { session, ready, signIn, signOut };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const session = useStoredSession("ensonho-session", "/api/v1/auth/me");
  const adminSession = useStoredSession("ensonho-admin-session", "/api/v1/admin/me");
  return <SessionContext.Provider value={session}>
    <AdminSessionContext.Provider value={adminSession}>{children}</AdminSessionContext.Provider>
  </SessionContext.Provider>;
}

export function useAdminSession() {
  const context = useContext(AdminSessionContext);
  if (!context) throw new Error("SessionProvider is missing");
  return context;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("SessionProvider is missing");
  return context;
}
