import { useEffect, useState } from 'react'
import { FastAverageColor } from 'fast-average-color'

const fac = new FastAverageColor()
const cache = new Map<string, string | null>()
const CACHE_MAX = 200
function cacheSet(url: string, v: string | null) {
  if (cache.size >= CACHE_MAX) { const first = cache.keys().next().value; if (first) cache.delete(first) }
  cacheSet(url, v)
}

/** 封面主色 "r, g, b"；跨域/失败静默回退 null（宋式月白）。 */
export function useCoverColor(url?: string | null): string | null {
  const [color, setColor] = useState<string | null>(url ? cache.get(url) ?? null : null)
  useEffect(() => {
    if (!url) { setColor(null); return }
    if (cache.has(url)) { setColor(cache.get(url) ?? null); return }
    let alive = true
    fac.getColorAsync(/^https?:\/\//i.test(url) ? `/_media?url=${encodeURIComponent(url)}` : url, { algorithm: 'dominant', crossOrigin: 'anonymous' })
      .then((c) => { const v = c.value.slice(0, 3).join(', '); cacheSet(url, v); if (alive) setColor(v) })
      .catch(() => { cacheSet(url, null); if (alive) setColor(null) })
    return () => { alive = false }
  }, [url])
  return color
}
