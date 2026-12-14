"use client";

import { createClient } from "@supabase/supabase-js";

const storageKey = "ensonho-google-auth";
const nextKey = "ensonho-google-next";

export function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return "/";
  return value;
}

function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Google sign-in is not configured");
  return createClient(url, key, {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: true,
      storage: window.sessionStorage,
      storageKey,
    },
  });
}

export function clearGoogleSignIn() {
  sessionStorage.removeItem(storageKey);
  sessionStorage.removeItem(`${storageKey}-code-verifier`);
  sessionStorage.removeItem(nextKey);
}

export async function beginGoogleSignIn(next: string | null) {
  const supabase = client();
  sessionStorage.setItem(nextKey, safeNext(next));
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback`, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw error || new Error("Google sign-in URL is missing");
    window.location.assign(data.url);
  } catch (error) {
    clearGoogleSignIn();
    throw error;
  }
}

export async function finishGoogleSignIn(code: string) {
  const supabase = client();
  try {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.session) throw error || new Error("Google session is missing");
    return { token: data.session.access_token, next: safeNext(sessionStorage.getItem(nextKey)) };
  } finally {
    clearGoogleSignIn();
  }
}
