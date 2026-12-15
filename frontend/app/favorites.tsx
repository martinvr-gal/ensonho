"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import { useSession } from "./session";

export function useFavorites() {
  const { session } = useSession();
  const token = session?.canFavorite ? session.token : "";
  const [ids, setIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setIds([]);
    setLoaded(false);
    setError(false);
    if (token) {
      api<string[]>("/api/v1/favorites", { headers: { Authorization: `Bearer ${token}` } })
        .then((result) => { if (active) { setIds(result); setLoaded(true); } })
        .catch(() => { if (active) setError(true); });
    }
    return () => { active = false; };
  }, [token, reload]);

  async function toggle(id: string) {
    if (!token || !loaded || busy.includes(id)) return;
    const removing = ids.includes(id);
    setBusy((current) => [...current, id]);
    setError(false);
    try {
      await api(`/api/v1/favorites/${encodeURIComponent(id)}`, {
        method: removing ? "DELETE" : "PUT", headers: { Authorization: `Bearer ${token}` },
      });
      setIds((current) => removing ? current.filter((value) => value !== id) : [...current, id]);
    } catch { setError(true); }
    finally { setBusy((current) => current.filter((value) => value !== id)); }
  }

  return { ids, loaded, error, busy, toggle, retry: () => setReload((value) => value + 1) };
}

export function FavoriteButton({ active, busy, addLabel, removeLabel, onClick, className = "" }: {
  active: boolean; busy: boolean; addLabel: string; removeLabel: string; onClick: () => void; className?: string;
}) {
  const label = active ? removeLabel : addLabel;
  return <button type="button" className={`favorite-button ${className}`} aria-label={label} title={label}
    aria-pressed={active} disabled={busy} onClick={onClick}>
    <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
    </svg>
  </button>;
}
