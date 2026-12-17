import type { ReactNode } from 'react'

export function MusicSkeleton({ rows = 6, variant = 'list' }: { rows?: number; variant?: 'list' | 'cards' }) {
  return (
    <div className={`music-skeleton music-skeleton--${variant}`} role="status" aria-label="加载中">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="music-skeleton__row" key={i}>
          <span className="music-skeleton__cover" />
          <span className="music-skeleton__lines"><i /><i className="is-short" /></span>
        </div>
      ))}
    </div>
  )
}

export function MusicEmpty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="music-empty">
      <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 42c8-14 28-18 36-6-6 2-8 6-8 10H24c-5 0-9-2-10-4Z" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="44" cy="30" r="2" fill="currentColor"/><path d="M50 34l8 2-8 3" fill="none" stroke="currentColor" strokeWidth="2"/></svg>
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
      {action}
    </div>
  )
}
