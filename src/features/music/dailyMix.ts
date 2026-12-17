import type { MusicFavoriteItem, MusicHistoryItem, SongSearchItem } from '../../types'

export interface MixEntry { song: SongSearchItem; score: number; reason: string }

const toSong = (h: MusicHistoryItem | MusicFavoriteItem): SongSearchItem => ({
  id: h.songId, source: h.source, name: h.name, artist: h.artist || '',
  album: h.album || '', coverUrl: h.coverUrl || '', durationSec: h.durationSec || 0, availableQualities: ['128k','320k','flac','flac24bit'],
})

/** 本地 DailyMix：频次+最近+时段+收藏打分，同歌手衰减。 */
export function buildDailyMix(history: MusicHistoryItem[], favorites: MusicFavoriteItem[], limit = 12, now = new Date()): MixEntry[] {
  const hour = now.getHours()
  const byKey = new Map<string, { song: SongSearchItem; score: number; reasons: Set<string> }>()
  const add = (song: SongSearchItem, pts: number, reason: string) => {
    const k = `${song.source}:${song.id}`
    const e = byKey.get(k) || { song, score: 0, reasons: new Set<string>() }
    e.score += pts; e.reasons.add(reason); byKey.set(k, e)
  }
  history.forEach((h, i) => {
    const recency = Math.max(0, 10 - i * 0.15)
    add(toSong(h), 3 + recency, i < 10 ? '最近常听' : '听过多次')
    const t = h.playedAt || h.createdAt
    if (t) {
      const hh = new Date(t).getHours()
      if (Math.abs(hh - hour) <= 2 || Math.abs(hh - hour) >= 22) add(toSong(h), 4, '这个时段常听')
    }
  })
  favorites.forEach((f) => add(toSong(f), 6, '你的喜欢'))
  const sorted = [...byKey.values()].sort((a, b) => b.score - a.score)
  const artistCount = new Map<string, number>()
  const out: MixEntry[] = []
  for (const e of sorted) {
    const n = artistCount.get(e.song.artist) || 0
    const adjusted = e.score * Math.pow(0.6, n)
    artistCount.set(e.song.artist, n + 1)
    out.push({ song: e.song, score: adjusted, reason: [...e.reasons][0] || '为你挑选' })
    if (out.length >= limit * 2) break
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}
