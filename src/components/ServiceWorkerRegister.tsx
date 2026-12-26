"use client";

import { useEffect } from "react";

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((err: unknown) => {
      console.warn("[liltra] service worker registration failed", err);
    });
  }, []);
  return null;
}
