"use client";

export function terminalRequest(tenant: string, body: object) {
  return fetch(`/api/admin/${tenant}/caja/terminal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const terminalIdentityKey = (tenant: string) => `norapp-terminal-identity:${tenant}`;

export function notifyTerminalIdentity(tenant: string) {
  try { localStorage.setItem(terminalIdentityKey(tenant), crypto.randomUUID()); } catch {}
}
