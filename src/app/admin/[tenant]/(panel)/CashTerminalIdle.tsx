"use client";

import { useEffect } from "react";
import { notifyTerminalIdentity, terminalIdentityKey, terminalRequest } from "../CashTerminalClient";
import { forgetOfflinePages } from "./PanelOffline";

const HEARTBEAT_MS = 20_000;

export default function CashTerminalIdle({ tenant, idleUntil }: { tenant: string; idleUntil?: string }) {
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === terminalIdentityKey(tenant)) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    if (!idleUntil) return () => window.removeEventListener("storage", onStorage);
    let expires = Date.parse(idleUntil);
    let lastHeartbeat = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    const end = () => {
      if (stopped) return;
      stopped = true;
      forgetOfflinePages();
      notifyTerminalIdentity(tenant);
      window.location.replace(`/admin/${tenant}/login`);
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(0, expires - Date.now()));
    };
    const activity = () => {
      const now = Date.now();
      if (expires <= now) { end(); return; }
      if (stopped || now - lastHeartbeat < HEARTBEAT_MS) return;
      lastHeartbeat = now;
      void terminalRequest(tenant, { action: "activity" }).then(async (response) => {
        if (stopped) return;
        if (response.status === 401 || response.status === 404) end();
        if (!response.ok) return;
        expires = Date.parse((await response.json()).idleUntil);
        schedule();
      }).catch(() => {});
    };
    schedule();
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
    };
  }, [tenant, idleUntil]);
  return null;
}
