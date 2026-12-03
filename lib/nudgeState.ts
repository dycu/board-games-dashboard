// Client side of lib/nudgeStateStore.ts: reads the server's state, and pushes
// changes without making the screen wait for them (the local copy is the working
// one, so a failed push only means another device hears of it a little later).
export interface NudgeState { handled: string[]; off: boolean | null; wildcardDismissed: string | null }

export async function fetchNudgeState(): Promise<NudgeState | null> {
  try {
    const res = await fetch('/api/nudge-state')
    if (!res.ok) return null
    const json = await res.json()
    return { handled: json.handled ?? [], off: json.off ?? null, wildcardDismissed: json.wildcardDismissed ?? null }
  } catch {
    return null
  }
}

export function pushNudge(body: { action: 'handled'; ids: string[] } | { action: 'off'; off: boolean } | { action: 'wildcard'; day: string }): void {
  try {
    if (typeof fetch !== 'function') return
    void Promise.resolve(fetch('/api/nudge-state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).catch(() => {})
  } catch { /* offline: this device keeps its own copy */ }
}
