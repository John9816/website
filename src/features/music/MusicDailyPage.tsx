import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Empty, Skeleton } from 'antd'
import {
  ArrowRight,
  AudioLines,
  CalendarDays,
  ChevronRight,
  Headphones,
  Heart,
  History,
  Infinity as InfinityIcon,
  ListMusic,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
  Waves,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  getMusicFavorites,
  getMusicHistory,
  getQqAccount,
  musicSearch,
  qishuiDiscovery,
  qqDiscovery,
  qqGuessLike,
} from '../../api/music'
import QqAccountControl from './QqAccountControl'
import { useAuth } from '../../context/AuthContext'
import { useMusicBrowse } from '../../context/MusicPlayerContext'
import type { MusicQuality, SongSearchItem } from '../../types'
import MusicCover from '../../components/MusicCover'
import { MusicEmpty, MusicSkeleton } from './MusicSkeleton'
import { buildDailyMix, type MixEntry } from './dailyMix'
import {
  AuroraCover,
  HOT_SEARCHES,
  clearRecentSearchesStorage,
  dailyMeta,
  formatClock,
  pushRecentSearch,
  readRecentSearches,
  songKey,
  useSongActions,
} from './MusicHomeShared'

const ALL_QUALITIES: MusicQuality[] = ['128k', '320k', 'flac', 'flac24bit']
type DailySource = 'qishui' | 'qq' | 'qq-guess'

const SOURCE_OPTIONS = [
  { id: 'qishui' as const, label: '每日推荐', detail: '汽水官方精选', Icon: Waves },
  { id: 'qq' as const, label: 'QQ 每日 30 首', detail: '你的专属日推', Icon: CalendarDays },
  { id: 'qq-guess' as const, label: '猜你喜欢', detail: '持续推荐 · 自动续播', Icon: Sparkles },
]

const SOURCE_COPY = {
  qishui: {
    eyebrow: 'QISHUI · DAILY MIX',
    title: '今天，从这些歌开始',
    description: '汽水音乐每天为你更新一份推荐。不必先做决定，按下播放，让今天慢慢展开。',
  },
  qq: {
    eyebrow: 'QQ MUSIC · DAILY 30',
    title: '你的 QQ 每日 30 首',
    description: '读取你绑定的 QQ 音乐账号，每天更新专属推荐。熟悉与新发现，刚好各有一点。',
  },
  'qq-guess': {
    eyebrow: 'QQ MUSIC · ENDLESS FOR YOU',
    title: '一直听，总会有新发现',
    description: '从首批推荐开始，接近队尾时自动补入新歌。跨批次去重，不再受固定首数限制。',
  },
}

function historyToSong(item: {
  songId: string
  source: SongSearchItem['source']
  name: string
  artist?: string | null
  album?: string | null
  coverUrl?: string | null
  durationSec?: number | null
}): SongSearchItem {
  return {
    id: item.songId,
    source: item.source,
    name: item.name,
    artist: item.artist ?? '',
    album: item.album ?? undefined,
    coverUrl: item.coverUrl ?? undefined,
    durationSec: item.durationSec ?? undefined,
    availableQualities: [...ALL_QUALITIES],
  }
}

/** 每日推荐：以推荐来源、主播放区和连续歌曲列表为核心。 */
export default function MusicDailyPage() {
  const { token, username } = useAuth()
  const navigate = useNavigate()
  const player = useMusicBrowse()
  const [songs, setSongs] = useState<SongSearchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [source, setSource] = useState<DailySource>('qishui')
  const [sourceCovers, setSourceCovers] = useState<Partial<Record<DailySource, string>>>({})
  const [history, setHistory] = useState<SongSearchItem[]>([])
  const [mix, setMix] = useState<MixEntry[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [searchResults, setSearchResults] = useState<SongSearchItem[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  const [guessActive, setGuessActive] = useState(false)
  const [qqVersion, setQqVersion] = useState(0)
  const [feedMessage, setFeedMessage] = useState('')
  const [feedError, setFeedError] = useState('')
  const scrollRestoreRef = useRef(0)
  const sourceRef = useRef(source)
  const playerRef = useRef(player)
  const guessActiveRef = useRef(false)
  const guessSessionRef = useRef(0)
  const guessSeenRef = useRef(new Set<string>())
  const guessRequestRef = useRef<Promise<SongSearchItem[]> | null>(null)
  const guessAbortRef = useRef<AbortController | null>(null)
  const meta = useMemo(() => dailyMeta(), [])
  const copy = SOURCE_COPY[source]

  sourceRef.current = source
  playerRef.current = player

  const stopGuessFeed = useCallback(() => {
    guessActiveRef.current = false
    setGuessActive(false)
    guessSessionRef.current += 1
  }, [])

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    const onChanged = () => {
      setQqVersion((value) => value + 1)
      if (sourceRef.current === 'qq' || sourceRef.current === 'qq-guess') {
        setRevision((value) => value + 1)
      }
    }
    window.addEventListener('qq-account-changed', onChanged)
    return () => window.removeEventListener('qq-account-changed', onChanged)
  }, [])

  useEffect(() => {
    if (!token) {
      setLoading(false)
      setSongs([])
      return
    }
    const controller = new AbortController()
    const session = ++guessSessionRef.current
    guessActiveRef.current = false
    setGuessActive(false)
    guessAbortRef.current?.abort()
    guessRequestRef.current = null
    guessSeenRef.current = new Set()
    setSongs([])
    setLoading(true)
    setError('')
    setFeedError('')
    setFeedMessage('')
    const loader = source === 'qq'
      ? qqDiscovery(controller.signal)
      : source === 'qq-guess'
        ? qqGuessLike(controller.signal, 2)
        : qishuiDiscovery(controller.signal, revision > 0)
    void loader
      .then((value) => {
        if (controller.signal.aborted || session !== guessSessionRef.current) return
        const list = value.list || []
        if (source === 'qq-guess') {
          guessSeenRef.current = new Set(list.map(songKey))
        }
        setSongs(list)
        setSourceCovers((previous) => ({ ...previous, [source]: list.find((song) => song.coverUrl)?.coverUrl }))
      })
      .catch((cause) => {
        if (controller.signal.aborted || session !== guessSessionRef.current) return
        setSongs([])
        setError(source === 'qishui'
          ? '今日推荐暂时未能加载，请稍后重试。'
          : (cause?.message || 'QQ 音乐推荐需要绑定账号，请先绑定。'))
      })
      .finally(() => {
        if (!controller.signal.aborted && session === guessSessionRef.current) setLoading(false)
      })
    return () => controller.abort()
  }, [token, revision, source])

  // 仅在已绑定 QQ 账号时独立补齐 QQ 来源封面，避免未绑定时发出无效请求。
  useEffect(() => {
    if (!token) { setSourceCovers({}); return }
    const controller = new AbortController()
    void getQqAccount(controller.signal)
      .then((acc) => {
        if (controller.signal.aborted) return
        if (!acc.bound || acc.status === 'expired') {
          setSourceCovers((previous) => ({ qishui: previous.qishui }))
          return
        }
        void qqDiscovery(controller.signal)
          .then((data) => {
            if (!controller.signal.aborted) {
              setSourceCovers((previous) => ({ ...previous, qq: data.list?.find((song) => song.coverUrl)?.coverUrl }))
            }
          })
          .catch(() => {})
        void qqGuessLike(controller.signal, 1)
          .then((data) => {
            if (!controller.signal.aborted) {
              setSourceCovers((previous) => ({ ...previous, 'qq-guess': data.list?.find((song) => song.coverUrl)?.coverUrl }))
            }
          })
          .catch(() => {})
      })
      .catch(() => {})
    return () => controller.abort()
  }, [token, qqVersion])

  // 最近播放只作侧栏补充，失败时不影响推荐主链路。
  useEffect(() => {
    if (!token) { setHistory([]); return }
    let alive = true
    void getMusicHistory(0, 5)
      .then((page) => { if (alive) setHistory((page.items || []).map(historyToSong)) })
      .catch(() => { if (alive) setHistory([]) })
    return () => { alive = false }
  }, [token])

  /**
   * 拉一小批新推荐并跨批次去重。进行中的请求由预取、队尾接歌和手动按钮共享；
   * 若正在播放猜你喜欢，新歌曲会静默追加到原队列，不打断当前歌曲。
   */
  const loadMoreGuesses = useCallback((): Promise<SongSearchItem[]> => {
    if (guessRequestRef.current) return guessRequestRef.current
    const session = guessSessionRef.current
    const controller = new AbortController()
    guessAbortRef.current = controller
    setLoadingMore(true)
    setFeedError('')
    setFeedMessage('')

    const request = (async () => {
      const value = await qqGuessLike(controller.signal, 1)
      if (controller.signal.aborted || session !== guessSessionRef.current || sourceRef.current !== 'qq-guess') return []
      const collected = new Set(guessSeenRef.current)
      const fresh = (value.list || []).filter((song) => {
        const key = songKey(song)
        if (collected.has(key)) return false
        collected.add(key)
        return true
      })
      if (fresh.length) {
        fresh.forEach((song) => guessSeenRef.current.add(songKey(song)))
        setSongs((previous) => {
          const existing = new Set(previous.map(songKey))
          return [...previous, ...fresh.filter((song) => !existing.has(songKey(song)))]
        })
        if (guessActiveRef.current && session === guessSessionRef.current) {
          playerRef.current.appendToQueue(fresh)
        }
        setFeedMessage(`新加入 ${fresh.length} 首，已加载的歌曲不会重复`)
        return fresh
      }
      if (session === guessSessionRef.current) setFeedMessage('这批推荐暂无新歌或与已加载内容重复，可以再试一次')
      return []
    })()
      .catch((cause) => {
        if (!controller.signal.aborted && session === guessSessionRef.current) {
          setFeedError(cause?.message || '更多推荐暂时未能加载，请稍后重试。')
        }
        return []
      })
      .finally(() => {
        if (guessRequestRef.current === request) {
          guessRequestRef.current = null
          guessAbortRef.current = null
          if (session === guessSessionRef.current) setLoadingMore(false)
        }
      })

    guessRequestRef.current = request
    return request
  }, [])

  // 真正的队尾接歌：最后一张自然播放结束时，补入一批并立即播放其中第一首。
  useEffect(() => {
    const handler = async () => {
      if (!guessActiveRef.current || sourceRef.current !== 'qq-guess') return
      const session = guessSessionRef.current
      const fresh = await loadMoreGuesses()
      if (!fresh.length || !guessActiveRef.current || session !== guessSessionRef.current) return
      await playerRef.current.playSong(fresh[0])
    }
    player.setAutoNextHandler(handler)
    return () => player.setAutoNextHandler(null)
  }, [loadMoreGuesses, player.setAutoNextHandler])

  // 队列只剩三首时提前补歌，避免自然播到队尾才等待网络。
  useEffect(() => {
    if (source !== 'qq-guess' || !guessActiveRef.current || player.currentIndex < 0) return
    const remaining = player.playlist.length - player.currentIndex - 1
    if (remaining <= 3) void loadMoreGuesses()
  }, [loadMoreGuesses, player.currentIndex, player.playlist.length, source])

  useEffect(() => () => {
    guessActiveRef.current = false
    guessSessionRef.current += 1
    guessAbortRef.current?.abort()
  }, [])

  // 覆盖式搜索：结果只做预览；关闭后恢复原来的滚动位置。
  useEffect(() => {
    const keyword = searchKeyword.trim()
    setSearchResults([])
    if (!searchOpen || !keyword || !token) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setSearchLoading(true)
      void musicSearch('qq', keyword, 1, 6, 'song', controller.signal)
        .then((data) => { if (!controller.signal.aborted) setSearchResults(data.list || []) })
        .catch(() => { if (!controller.signal.aborted) setSearchResults([]) })
        .finally(() => { if (!controller.signal.aborted) setSearchLoading(false) })
    }, 320)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [searchOpen, searchKeyword, token])

  useEffect(() => {
    if (!token) { setMix([]); return }
    let alive = true
    Promise.allSettled([getMusicHistory(0, 100), getMusicFavorites(0, 100)]).then(([h, f]) => {
      if (alive) setMix(buildDailyMix(h.status === 'fulfilled' ? h.value.items || [] : [], f.status === 'fulfilled' ? f.value.items || [] : []))
    })
    return () => { alive = false }
  }, [token])

  const openSearch = () => {
    scrollRestoreRef.current = window.scrollY
    setRecentSearches(readRecentSearches())
    setSearchKeyword('')
    setSearchOpen(true)
    document.body.style.overflow = 'hidden'
  }

  const closeSearch = () => {
    setSearchOpen(false)
    document.body.style.overflow = ''
    window.requestAnimationFrame(() => window.scrollTo(0, scrollRestoreRef.current))
  }

  useEffect(() => () => { document.body.style.overflow = '' }, [])

  const submitSearch = (keyword: string) => {
    const trimmed = keyword.trim()
    if (!trimmed) return
    pushRecentSearch(trimmed)
    closeSearch()
    navigate(`/music?view=search&source=qq&type=song&keyword=${encodeURIComponent(trimmed)}`)
  }

  const playAt = (items: SongSearchItem[], index = 0, endless = false) => {
    if (!items.length) return
    if (endless) {
      guessActiveRef.current = true
      setGuessActive(true)
    } else {
      stopGuessFeed()
    }
    void player.playPlaylist(items, index)
  }

  const playOther = (items: SongSearchItem[], index = 0) => playAt(items, index, false)
  const currentInFeed = !!player.current && songs.some((song) => songKey(song) === songKey(player.current!))
  const stageTrack = currentInFeed && player.current ? player.current : songs[0] ?? null
  const totalDuration = songs.reduce((sum, song) => sum + (song.durationMs ? song.durationMs / 1000 : song.durationSec || 0), 0)
  const totalMinutes = Math.round(totalDuration / 60)
  const { renderActions } = useSongActions(songs)

  const playDaily = () => {
    if (!songs.length) return
    if (currentInFeed) player.togglePlay()
    else playAt(songs, 0, source === 'qq-guess')
  }

  const quickLinks = [
    { label: '音乐漫游', detail: '按场景持续听', Icon: Radio, view: 'roaming' },
    { label: '热门榜单', detail: '正在流行', Icon: Trophy, view: 'toplist' },
    { label: '我的喜欢', detail: '熟悉的旋律', Icon: Heart, view: 'favorites' },
    { label: '我的歌单', detail: '你的收藏', Icon: ListMusic, view: 'my-playlists' },
  ]

  return (
    <div className={`music-daily daily-v5 daily-song-layout${source === 'qq-guess' ? ' is-endless' : ''}`}>
      <header className="daily-v5__header daily-song-topbar">
        <div className="daily-song-topbar__meta">
          <span className="daily-v5__date"><CalendarDays size={14} />{meta.dateLabel} · {meta.weekday}</span>
          <p className="daily-song-topbar__greeting">{username ? `${username}，今天也留一点时间给音乐。` : '从一首喜欢的歌开始，慢慢发现更多。'}</p>
        </div>
        <div className="daily-v5__header-ops">
          {(source === 'qq' || source === 'qq-guess') && <QqAccountControl />}
          <button type="button" className="daily-v5__search" onClick={openSearch}><Search size={16} />搜索歌曲</button>
          <button type="button" className="daily-v5__icon-button" onClick={reload} disabled={loading} aria-label="刷新推荐" title="刷新推荐">
            <RefreshCw size={17} className={loading ? 'is-spinning' : ''} />
          </button>
        </div>
      </header>

      <nav className="daily-v5__sources daily-song-sources" aria-label="推荐歌单来源">
        {SOURCE_OPTIONS.map(({ id, label, detail, Icon }) => {
          const active = source === id
          return (
            <button
              type="button"
              key={id}
              className={active ? 'is-active' : ''}
              onClick={() => { if (!active) setSource(id) }}
              aria-pressed={active}
            >
              <span className="daily-v5__source-icon">
                <MusicCover src={sourceCovers[id]} size={64} rounded={2} />
                <Icon size={15} />
              </span>
              <span className="daily-song-sources__copy">
                <strong>{label}</strong>
                <small>{detail}</small>
              </span>
              <span className="daily-v5__source-tail" aria-hidden="true">
                {id === 'qq-guess' ? <InfinityIcon size={17} /> : <ChevronRight size={15} />}
              </span>
            </button>
          )
        })}
      </nav>

      <div className="music-scroll-daily__composition">
      <section className="daily-v5__stage" aria-label={copy.title}>
        <div className={`daily-song-art${currentInFeed && player.isPlaying ? ' is-playing' : ''}`}>
          {loading ? <Skeleton.Image active /> : stageTrack ? (
            <MusicCover src={stageTrack.coverUrl} size={240} rounded={2} loading="eager" />
          ) : <div className="daily-song-art__empty"><Headphones size={48} /><span>等待今日的旋律</span></div>}
          <span className="daily-song-art__caption">
            {currentInFeed && player.current
              ? `${player.current.name || '未知歌曲'} · ${player.current.artist || '未知歌手'}`
              : `今日精选 · ${meta.shortDate}`}
          </span>
        </div>

        <div className="daily-v5__stage-copy">
          <span className="daily-v5__eyebrow">{source === 'qq-guess' && <InfinityIcon size={15} />}{copy.eyebrow}</span>
          <h2>{copy.title}</h2>
          <p>{copy.description}</p>
          <div className="daily-v5__stage-actions">
            <button type="button" className="daily-v5__play" aria-busy={currentInFeed && player.playLoading} onClick={playDaily} disabled={!songs.length || (currentInFeed && player.playLoading)}>
              <span>{currentInFeed && player.isPlaying ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</span>
              {currentInFeed ? (player.isPlaying ? '暂停播放' : '继续播放') : source === 'qq-guess' ? '开始连续播放' : '播放全部'}
            </button>
            <button type="button" className="daily-v5__refresh" onClick={reload} disabled={loading}><RefreshCw size={16} />换一批</button>
          </div>
          <div className="daily-v5__stats">
            <span><strong>{songs.length || '—'}</strong>{source === 'qq-guess' ? '首已加载' : '首歌曲'}</span>
            {totalMinutes > 0 && <span><strong>{totalMinutes}</strong>分钟</span>}
            <span>{source === 'qq-guess' ? <><InfinityIcon size={17} />持续补歌</> : <><CalendarDays size={15} />每日更新</>}</span>
          </div>
        </div>
      </section>

      <div className="daily-v5__layout">
        <section className="daily-v5__feed" aria-label="推荐歌曲列表">
          <div className="daily-v5__section-head">
            <div>
              <span className="daily-v5__section-kicker">YOUR SELECTION</span>
              <h2>{source === 'qq-guess' ? '为你持续推荐' : '今日歌单'} <small>{songs.length || ''}</small></h2>
              <p>{source === 'qq-guess' ? '首批只是起点；开始播放后，接近队尾会自动补歌。' : '点击歌曲立即播放，也可以插播或加入待播队列。'}</p>
            </div>
            <Button icon={<Play size={14} />} disabled={!songs.length} onClick={() => playAt(songs, 0, source === 'qq-guess')}>从头播放</Button>
          </div>

          {error ? <Alert type="warning" showIcon message={error} action={<Button onClick={reload}>重试</Button>} /> : loading && !songs.length ? (
            <MusicSkeleton rows={8} />
          ) : songs.length ? (
            <div className="daily-v5__tracks" aria-busy={player.playLoading}>
              <div className="daily-song-columns" aria-hidden="true"><span>#</span><span>歌名</span><span>歌手</span><span>时长</span><span>操作</span></div>
              {songs.map((song, index) => {
                const isCurrent = !!player.current && songKey(player.current) === songKey(song)
                return (
                  <article aria-current={isCurrent ? 'true' : undefined} key={songKey(song)} className={`daily-v5__track${isCurrent ? ' is-current' : ''}${isCurrent && player.playLoading ? ' is-loading' : ''}`}>
                    <span className="daily-v5__track-no">{isCurrent && player.isPlaying ? <AudioLines size={16} /> : String(index + 1).padStart(2, '0')}</span>
                    <button type="button" className="daily-v5__track-main" onClick={() => playAt(songs, index, source === 'qq-guess')} aria-label={`播放 ${song.name}`}>
                      <span className="daily-v5__track-cover"><MusicCover src={song.coverUrl} size={48} rounded={10} loading="lazy" /><i><Play size={14} fill="currentColor" /></i></span>
                      <span className="daily-v5__track-info">
                        <strong>{song.name}</strong>
                        <small className="daily-v5__track-sub--desktop">{song.album || '—'}</small>
                        <small className="daily-v5__track-sub--mobile">{song.artist || '未知歌手'}{song.album ? ` · ${song.album}` : ''}</small>
                        {isCurrent && <em className="daily-song-state" role="status">{player.playLoading ? '正在加载…' : player.isPlaying ? '正在播放' : '已暂停'}</em>}
                      </span>
                    </button>
                    <span className="daily-v5__track-album">{song.artist || '—'}</span>
                    <span className="daily-v5__track-duration">{formatClock(song.durationMs, song.durationSec)}</span>
                    <span className="daily-v5__track-ops">{renderActions(song)}</span>
                  </article>
                )
              })}
            </div>
          ) : <MusicEmpty title="今天还没有推荐" hint="找一首喜欢的歌吧" action={<span><Button onClick={reload}>重新获取</Button> <Button onClick={openSearch}>搜索歌曲</Button></span>} />}

          {source === 'qq-guess' && songs.length > 0 && (
            <div className="daily-v5__feed-more">
              <div className="daily-v5__live-status">
                <span className={guessActive ? 'is-live' : ''}><InfinityIcon size={18} /></span>
                <div><strong>{loadingMore ? '正在寻找下一批好歌…' : guessActive ? '自动续播进行中' : '自动续播已就绪'}</strong><small>{feedMessage || (guessActive ? '接近队尾自动补歌，当前播放不会被打断' : '从列表开始播放后，将持续为你推荐')}</small></div>
              </div>
              <Button icon={<Plus size={15} />} loading={loadingMore} onClick={() => void loadMoreGuesses()}>再推荐一些</Button>
              {feedError && <Alert type="warning" showIcon message={feedError} action={<Button size="small" onClick={() => void loadMoreGuesses()}>重试</Button>} />}
            </div>
          )}
        </section>

      </div>
      </div>

        {mix.length > 0 && (
          <section className="daily-mix" aria-label="DailyMix">
            <div className="daily-mix__head"><h3>DailyMix · 为你混排</h3><button type="button" onClick={() => playOther(mix.map((m) => m.song), 0)}>播放全部</button></div>
            <div className="daily-mix__list">
              {mix.map((m, i) => (
                <button type="button" className="daily-mix__item" key={songKey(m.song)} onClick={() => playOther(mix.map((x) => x.song), i)}>
                  <MusicCover src={m.song.coverUrl} size={42} rounded={8} />
                  <span><b>{m.song.name}</b><small>{m.song.artist}</small></span>
                  <em>{m.reason}</em>
                </button>
              ))}
            </div>
          </section>
        )}
        <aside className="daily-v5__sidebar">
          <section className="daily-v5__history" aria-label="继续聆听">
            <div className="daily-v5__aside-head"><span><History size={17} />继续聆听</span><button type="button" onClick={() => navigate('/music?view=history')}>全部 <ChevronRight size={14} /></button></div>
            {token && history.length ? history.slice(0, 4).map((song) => {
              const index = history.findIndex((item) => songKey(item) === songKey(song))
              return (
                <button type="button" className="daily-v5__history-row" key={songKey(song)} onClick={() => playOther(history, index)}>
                  <MusicCover src={song.coverUrl} size={44} rounded={10} />
                  <span><strong>{song.name}</strong><small>{song.artist}</small></span>
                  <Play size={13} fill="currentColor" />
                </button>
              )
            }) : <p className="daily-v5__aside-empty">{token ? '最近还没有播放记录，先听一首吧。' : '登录后可在这里接着听。'}</p>}
          </section>

          <section className="daily-v5__shortcuts" aria-label="更多音乐入口">
            <div className="daily-v5__aside-head"><span>继续探索</span></div>
            <div>
              {quickLinks.map(({ label, detail, Icon, view }) => (
                <button type="button" key={view} onClick={() => navigate(`/music?view=${view}`)}>
                  <Icon size={18} /><span><strong>{label}</strong><small>{detail}</small></span><ArrowRight size={14} />
                </button>
              ))}
            </div>
          </section>
        </aside>

      {searchOpen && (
        <div className="ab-search" role="dialog" aria-modal="true" aria-label="搜索音乐"
          onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); closeSearch() } }}>
          <button type="button" className="ab-search__scrim" onClick={closeSearch} aria-label="关闭搜索" />
          <div className="ab-search__panel">
            <div className="ab-search__bar">
              <Search size={18} />
              <input autoFocus value={searchKeyword} onChange={(event) => setSearchKeyword(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') submitSearch(searchKeyword) }}
                placeholder="搜索歌曲、歌手…" aria-label="搜索关键词" />
              <button type="button" onClick={closeSearch} aria-label="关闭搜索"><X size={18} /></button>
            </div>
            <div className="ab-search__body">
              {!searchKeyword.trim() ? <>
                <div className="ab-search__group">
                  <div className="ab-search__group-head"><span>最近搜索</span>{recentSearches.length ? <button type="button" onClick={() => { clearRecentSearchesStorage(); setRecentSearches([]) }}>清空</button> : null}</div>
                  <div className="ab-search__chips">{recentSearches.length ? recentSearches.map((item) => <button type="button" key={item} onClick={() => setSearchKeyword(item)}>{item}</button>) : <span className="ab-search__empty">还没有搜索记录</span>}</div>
                </div>
                <div className="ab-search__group">
                  <div className="ab-search__group-head"><span>大家都在搜</span></div>
                  <div className="ab-search__chips ab-search__hot">{HOT_SEARCHES.map((item) => <button type="button" key={item} onClick={() => setSearchKeyword(item)}>{item}</button>)}</div>
                </div>
              </> : !token ? <p className="ab-search__hint">登录后可查看搜索结果并直接播放。</p>
                : searchLoading ? <div className="ab-search__preview-loading"><Skeleton active paragraph={{ rows: 3 }} title={false} /></div>
                  : searchResults.length ? <div className="ab-search__preview">{searchResults.map((song, index) => (
                    <button type="button" key={songKey(song)} className="ab-preview-row" onClick={() => { pushRecentSearch(searchKeyword); playOther(searchResults, index); closeSearch() }}>
                      <AuroraCover src={song.coverUrl} seed={songKey(song)} size={40} rounded={8} />
                      <span className="ab-preview-row__copy"><strong>{song.name}</strong><small>{song.artist}</small></span>
                      <span className="ab-preview-row__dur">{formatClock(song.durationMs, song.durationSec)}</span>
                    </button>
                  ))}</div> : <p className="ab-search__hint">没有找到匹配的歌曲，换个关键词试试。</p>}
            </div>
            <div className="ab-search__footer"><button type="button" className="ab-search__submit" onClick={() => submitSearch(searchKeyword)}>前往完整搜索 <ArrowRight size={15} /></button></div>
          </div>
        </div>
      )}
    </div>
  )
}
