"use client";

import { useEffect } from "react";

// Session flag for the one-time forced reload when a NEW service worker takes
// over: without it, a controllerchange -> reload -> controllerchange cycle
// could loop. sessionStorage dies with the tab/session, so a later update
// (days from now) can still force one more reload then.
const RELOADED_KEY = "liltra.sw-reloaded.v2";

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;

    // FORCE RESTART (30 Dec): if this page loaded under an OLD worker and a
    // new one takes control mid-session, reload once so the page restarts on
    // the fresh bundle + fresh caches instead of running stale code until the
    // user happens to fully close the app. A first-ever install (no previous
    // controller) must NOT reload — there is nothing stale to escape.
    const hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (!hadController) return;
      try {
        if (window.sessionStorage.getItem(RELOADED_KEY)) return;
        window.sessionStorage.setItem(RELOADED_KEY, "1");
      } catch {
        // If the flag can't be written we cannot prove loop-safety; skip the reload.
        return;
      }
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    let registration: ServiceWorkerRegistration | null = null;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        // Check for a newer worker right away, not whenever the browser feels like it.
        return reg.update().catch(() => undefined);
      })
      .catch((err: unknown) => {
        console.warn("[liltra] service worker registration failed", err);
      });

    // Long-lived home-screen sessions may sit open for days: re-check for a
    // new worker every time the app comes back to the foreground.
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void registration?.update().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return null;
}
