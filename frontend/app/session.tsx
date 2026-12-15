"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError } from "./api";
import { beginLoading } from "./loading-state";

type Session = { token: string; name: string; canManageHomes: boolean; canManageTemplates: boolean; canFavorite: boolean; canAdmin: boolean };
export type User = { name: string | null; email: string | null; can_manage_homes?: boolean; can_manage_templates?: boolean; can_favorite?: boolean; can_admin?: boolean };
type SessionContextValue = {
  session: Session | null;
  ready: boolean;
  signIn: (token: string, user: User) => void;
  signOut: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);
function useStoredSession(storageKey: string, profilePath: string, shareAcrossTabs = false): SessionContextValue {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const channel = shareAcrossTabs && typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("ensonho-session") : null;
    let finishRequest: ((value: string | null) => void) | null = null;
    if (channel) {
      channel.onmessage = (event: MessageEvent) => {
        const message = event.data;
        if (message?.type === "request" && typeof message.id === "string") {
          const saved = sessionStorage.getItem(storageKey);
          if (saved) channel.postMessage({ type: "response", id: message.id, saved });
        }
      };
    }

    function requestSession(): Promise<string | null> {
      if (!channel) return Promise.resolve(null);
      return new Promise((resolve) => {
        const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, "0")).join("");
        const timer = window.setTimeout(() => finish(null), 500);
        function finish(value: string | null) {
          window.clearTimeout(timer);
          channel?.removeEventListener("message", receive);
          finishRequest = null;
          resolve(value);
        }
        function receive(event: MessageEvent) {
          if (event.data?.type === "response" && event.data.id === id && typeof event.data.saved === "string") {
            finish(event.data.saved);
          }
        }
        finishRequest = finish;
        channel.addEventListener("message", receive);
        channel.postMessage({ type: "request", id });
      });
    }

    async function restore() {
      try {
        const stored = sessionStorage.getItem(storageKey) || sessionStorage.getItem("ensonho-admin-session") ||
          (shareAcrossTabs && sessionStorage.getItem(`${storageKey}-signed-out`) ? null : await requestSession());
        if (!active) return;
        const saved = JSON.parse(stored || "null") as Session | null;
        if (saved && typeof saved.token === "string" && typeof saved.name === "string") {
          saved.canAdmin = false;
          try {
            const user = await api<User>(profilePath, {
              headers: { Authorization: `Bearer ${saved.token}` },
            });
            saved.name = user.name || user.email || saved.name;
            saved.canManageHomes = user.can_manage_homes === true;
            saved.canManageTemplates = user.can_manage_templates === true;
            saved.canFavorite = user.can_favorite === true;
            saved.canAdmin = user.can_admin === true;
          } catch (error) {
            if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
              sessionStorage.removeItem(storageKey);
              sessionStorage.removeItem("ensonho-admin-session");
              if (shareAcrossTabs) {
                sessionStorage.removeItem("ensonho-homes-search");
                sessionStorage.setItem(`${storageKey}-signed-out`, "1");
              }
              return;
            }
          }
          if (active) {
            sessionStorage.setItem(storageKey, JSON.stringify(saved));
            sessionStorage.removeItem("ensonho-admin-session");
            setSession(saved);
          }
        }
      } catch {
        sessionStorage.removeItem(storageKey);
      } finally {
        if (active) setReady(true);
      }
    }
    void restore();
    return () => { active = false; finishRequest?.(null); channel?.close(); };
  }, [storageKey, profilePath, shareAcrossTabs]);

  useEffect(() => {
    function unauthorized(event: Event) {
      const authorization = (event as CustomEvent<string>).detail;
      if (session && authorization === `Bearer ${session.token}`) signOut();
    }
    window.addEventListener("ensonho:unauthorized", unauthorized);
    return () => window.removeEventListener("ensonho:unauthorized", unauthorized);
  }, [session]);

  function signIn(token: string, user: User) {
    const next = {
      token, name: user.name || user.email || "", canManageHomes: user.can_manage_homes === true,
      canManageTemplates: user.can_manage_templates === true,
      canFavorite: user.can_favorite === true,
      canAdmin: user.can_admin === true,
    };
    sessionStorage.setItem(storageKey, JSON.stringify(next));
    sessionStorage.removeItem("ensonho-admin-session");
    sessionStorage.removeItem(`${storageKey}-signed-out`);
    setSession(next);
  }

  function signOut() {
    sessionStorage.removeItem(storageKey);
    sessionStorage.removeItem("ensonho-admin-session");
    if (shareAcrossTabs) {
      sessionStorage.removeItem("ensonho-homes-search");
      sessionStorage.setItem(`${storageKey}-signed-out`, "1");
    }
    setSession(null);
  }

  return { session, ready, signIn, signOut };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const session = useStoredSession("ensonho-session", "/api/v1/auth/me", true);
  useEffect(() => {
    if (!session.ready) return beginLoading();
  }, [session.ready]);
  return <SessionContext.Provider value={session}>
    {children}
  </SessionContext.Provider>;
}

export function useAdminSession() {
  const context = useSession();
  return { ...context, session: context.session?.canAdmin ? context.session : null };
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("SessionProvider is missing");
  return context;
}
