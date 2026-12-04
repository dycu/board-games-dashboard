'use client'
import { useEffect, useState } from 'react'

// The catalog's "create a new game" link for a title on a platform (the same
// lookup Find a game and the backlog use), or null while it loads / when the
// platform has none. Pass enabled=false to skip the request (BGA's own game
// panel already is that link).
export function useNewGameUrl(platform: string, name: string, enabled = true): string | null {
  const [found, setFound] = useState<{ key: string; url: string | null } | null>(null)
  const key = `${platform}|${name}`
  useEffect(() => {
    if (!enabled || !platform || !name) return
    let cancelled = false
    fetch(`/api/game-search?q=${encodeURIComponent(name)}`)
      .then(r => r.json())
      .then((json: { results: { platform: string; matches: { name: string; url: string }[] }[] }) => {
        if (cancelled) return
        setFound({ key, url: json.results.find(r => r.platform === platform)?.matches[0]?.url ?? null })
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [platform, name, enabled, key])
  return enabled && found?.key === key ? found.url : null
}
