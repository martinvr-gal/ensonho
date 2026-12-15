"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "./locale";
import { beginLoading, hasPendingLoading, subscribeLoading } from "./loading-state";

export function useBlockingLoading(active: boolean) {
  useEffect(() => {
    if (active) return beginLoading();
  }, [active]);
}

export function LoadingOverlay() {
  const { content } = useLocale();
  const [visible, setVisible] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let timer: number | undefined;
    let endNavigation: (() => void) | undefined;
    function update() {
      if (hasPendingLoading()) {
        if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; setVisible(true); }, 400);
      } else {
        window.clearTimeout(timer);
        timer = undefined;
        setVisible(false);
      }
    }
    function startNavigation() {
      endNavigation?.();
      endNavigation = beginLoading();
    }
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === location.pathname && url.search === location.search && url.hash)) return;
      startNavigation();
    }
    function onSubmit(event: SubmitEvent) {
      if (event.defaultPrevented) return;
      const form = event.target as HTMLFormElement;
      if (form.target && form.target !== "_self") return;
      if (new URL(form.action, location.href).origin === location.origin && form.method.toLowerCase() === "get") startNavigation();
    }
    function onPageShow() { endNavigation?.(); endNavigation = undefined; }
    const unsubscribe = subscribeLoading(update);
    update();
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    window.addEventListener("ensonho:navigation-start", startNavigation);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
      endNavigation?.();
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener("ensonho:navigation-start", startNavigation);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (visible && !element.open) element.showModal();
    if (!visible && element.open) element.close();
  }, [visible]);

  return <dialog ref={dialog} className="loading-overlay" aria-label={content.loading} tabIndex={-1}
    onCancel={(event) => event.preventDefault()}
    onKeyDown={(event) => { if (event.key === "Tab") event.preventDefault(); }}>
    <span className="loading-spinner" aria-hidden="true" />
    <span role="status">{content.loading}</span>
  </dialog>;
}
