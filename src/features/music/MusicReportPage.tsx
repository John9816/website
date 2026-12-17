import { useEffect, useMemo, useState } from 'react'
import { getMusicHistory, myListeningTime } from '../../api/music'
import type { MusicHistoryItem, MyListenTimeView } from '../../types'
import MusicCover from '../../components/MusicCover'
import { MusicEmpty, MusicSkeleton } from './MusicSkeleton'

type Period = 'week' | 'month' | 'all'
const DAYS: Record<Period, number> = { week: 7, month: 30, all: 3650 }

export default function MusicReportPage() {
  const [period, setPeriod] = useState<Period>('month')
  const [items, setItems] = useState<MusicHistoryItem[] | null>(null)
  const [mine, setMine] = useState<MyListenTimeView | null>(null)
  useEffect(() => {
    let alive = true
    Promise.allSettled([getMusicHistory(0, 200), myListeningTime()]).then(([h, m]) => {
      if (!alive) return
      setItems(h.status === 'fulfilled' ? h.value.items || [] : [])
      if (m.status === 'fulfilled') setMine(m.value)
    })
    return () => { alive = false }
  }, [])
  const data = useMemo(() => {
    const since = Date.now() - DAYS[period] * 864e5
    const list = (items || []).filter((i) => {
      const t = i.playedAt || i.createdAt
      return !t || new Date(t).getTime() >= since
    })
    const artists = new Map<string, number>()
    const songs = new Map<string, { item: MusicHistoryItem; n: number }>()
    const hours = Array(24).fill(0) as number[]
    list.forEach((i) => {
      if (i.artist) artists.set(i.artist, (artists.get(i.artist) || 0) + 1)
      const k = `${i.source}:${i.songId}`
      const s = songs.get(k) || { item: i, n: 0 }; s.n += 1; songs.set(k, s)
      const t = i.playedAt || i.createdAt
      if (t) hours[new Date(t).getHours()] += 1
    })
    return {
      total: list.length,
      topArtists: [...artists].sort((a, b) => b[1] - a[1]).slice(0, 5),
      topSongs: [...songs.values()].sort((a, b) => b.n - a.n).slice(0, 8),
      hours, maxHour: Math.max(1, ...hours),
    }
  }, [items, period])
  if (!items) return <MusicSkeleton rows={8} />
  if (!items.length) return <MusicEmpty title="还没有听歌记录" hint="听几首歌，报告就会长出来" />
  const fmt = (sec?: number) => sec ? `${Math.floor(sec / 3600)} 小时 ${Math.floor(sec % 3600 / 60)} 分` : '—'
  return (
    <section className="music-report">
      <header className="music-report__head">
        <div><h2>听歌报告</h2><p>共 {data.total} 次播放{mine ? ` · 累计 ${fmt(mine.totalSec)} · 本周第 ${mine.weekRank || '—'} 名` : ''}</p></div>
        <div className="music-report__periods">
          {([['week', '本周'], ['month', '本月'], ['all', '全部']] as [Period, string][]).map(([v, l]) => (
            <button key={v} type="button" className={period === v ? 'is-active' : ''} onClick={() => setPeriod(v)}>{l}</button>
          ))}
        </div>
      </header>
      <div className="music-report__grid">
        <article><h3>Top 歌手</h3>{data.topArtists.map(([name, n], i) => (
          <div className="music-report__row" key={name}><em>{i + 1}</em><span>{name}</span><b>{n} 次</b></div>))}</article>
        <article><h3>Top 单曲</h3>{data.topSongs.map(({ item, n }, i) => (
          <div className="music-report__row" key={item.id}><em>{i + 1}</em><MusicCover src={item.coverUrl || ''} size={36} rounded={6} /><span>{item.name}<small>{item.artist}</small></span><b>{n} 次</b></div>))}</article>
      </div>
      <article className="music-report__hours"><h3>24 小时分布</h3>
        <div className="music-report__bars">{data.hours.map((n, h) => (
          <span key={h} title={`${h}:00 · ${n} 次`}><i style={{ height: `${Math.max(4, n / data.maxHour * 100)}%` }} /><small>{h % 6 === 0 ? h : ''}</small></span>))}
        </div>
      </article>
    </section>
  )
}
