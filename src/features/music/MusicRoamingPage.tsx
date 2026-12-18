import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Skeleton } from 'antd'
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Captions,
  CarFront,
  Check,
  CloudRain,
  Coffee,
  Compass,
  Dumbbell,
  MoonStar,
  Music2,
  PartyPopper,
  Pause,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  SkipForward,
  Sparkles,
  Square,
  ThumbsDown,
  Trophy,
  Waves,
  type LucideIcon,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getQishuiAccount, qishuiRoamingModes } from '../../api/music'
import { useAuth } from '../../context/AuthContext'
import { useMusicBrowse } from '../../context/MusicPlayerContext'
import type { QishuiAccountView, QishuiFeedMode, SongSearchItem } from '../../types'
import { coverUrlForSize, normalizeCoverUrl } from '../../utils/musicPlayer'
import QishuiAccountControl from './QishuiAccountControl'
import { MusicSkeleton } from './MusicSkeleton'
import { formatClock, songKey, useSongActions } from './MusicHomeShared'

/**
 * 音乐漫游 · 宋式素笺版
 *
 * 三种状态统一遵循「素笺月白 · 徽墨 · 汝窑天青 · 印泥朱砂」视觉语言：
 *   1. 未连接：素笺玉璧纹引导台 + 免登录公开入口
 *   2. 已连接：顶部精选启程卡 + 雅集分组场景墙（点卡片选中，点播放/双击或再次点击即启程）
 *   3. 漫游中：顶部快捷切境条（无需退出即可切场景）+ 左装裱听游舞台 / 右漫游队列双栏
 */
type SongTone = 'seal' | 'indigo' | 'celadon' | 'slate' | 'ochre'

const TONES: SongTone[] = ['seal', 'indigo', 'celadon', 'slate', 'ochre']

const SCENE_RULES: Array<{ keys: string[]; Icon: LucideIcon; tone: SongTone }> = [
  { keys: ['推荐', '为你', '精选', '发现'], Icon: Sparkles, tone: 'seal' },
  { keys: ['深夜', '凌晨', '夜晚', '睡眠', '独处', '安静', '失眠', '夜'], Icon: MoonStar, tone: 'indigo' },
  { keys: ['通勤', '路上', '开车', '驾车', '地铁', '旅行', '出行'], Icon: CarFront, tone: 'slate' },
  { keys: ['专注', '学习', '工作', '阅读', '办公', '效率'], Icon: BookOpen, tone: 'celadon' },
  { keys: ['运动', '跑步', '健身', '燃', '节拍', '律动'], Icon: Dumbbell, tone: 'seal' },
  { keys: ['雨', '阴', '情绪', '伤感', '治愈', '放松', '慢'], Icon: CloudRain, tone: 'slate' },
  { keys: ['派对', '快乐', '欢快', '蹦', '热闹'], Icon: PartyPopper, tone: 'ochre' },
  { keys: ['咖啡', '午后', '休闲', '慵懒'], Icon: Coffee, tone: 'ochre' },
  { keys: ['海', '风', '自然', '漫游'], Icon: Waves, tone: 'celadon' },
]

function sceneVisual(mode: QishuiFeedMode): { Icon: LucideIcon; tone: SongTone } {
  const text = `${mode.name || ''} ${mode.group || ''}`
  return SCENE_RULES.find((rule) => rule.keys.some((key) => text.includes(key)))
    || { Icon: Radio, tone: 'celadon' }
}

function toneForSeed(seed: string): SongTone {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return TONES[hash % TONES.length]
}

/** 场景图标：底层为传统国色素雅图标，远程图仅作可选增强，加载失败永不破图。 */
function RoamSceneIcon({ mode, size = 20 }: { mode: QishuiFeedMode; size?: number }) {
  const { Icon, tone } = sceneVisual(mode)
  const url = useMemo(() => normalizeCoverUrl(mode.iconUrl), [mode.iconUrl])
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [url])

  return (
    <span className={`roam-scene-badge roam-tone--${tone}`} aria-hidden="true">
      <Icon size={size} strokeWidth={1.75} className="roam-scene-badge__fallback" />
      {url && !failed && (
        <img
          className="roam-scene-badge__img"
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(event) => { if (!event.currentTarget.naturalWidth) setFailed(true) }}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}

/** 装裱封面：底层宣纸音符兜底，远程缩略图成功加载后平铺覆盖。 */
function RoamCover({
  src,
  seed,
  size,
  loading = 'lazy',
}: {
  src?: string
  seed: string
  size: number
  loading?: 'lazy' | 'eager'
}) {
  const tone = useMemo(() => toneForSeed(seed), [seed])
  const url = useMemo(() => coverUrlForSize(src, size), [src, size])
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [url])

  return (
    <span className={`roam-cover roam-tone--${tone}`} style={{ width: size, height: size }}>
      <Music2 size={Math.round(size * 0.34)} strokeWidth={1.5} className="roam-cover__fallback" />
      {url && !failed && (
        <img
          className="roam-cover__img"
          src={url}
          alt=""
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(event) => { if (!event.currentTarget.naturalWidth) setFailed(true) }}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}

export default function MusicRoamingPage() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const player = useMusicBrowse()
  const [account, setAccount] = useState<QishuiAccountView | null>(null)
  const [modes, setModes] = useState<QishuiFeedMode[]>([])
  const [mode, setMode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [connectSignal, setConnectSignal] = useState(0)
  const reload = useCallback(() => setRevision((n) => n + 1), [])

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void getQishuiAccount(controller.signal)
      .then(async (value) => {
        if (controller.signal.aborted) return
        setAccount(value)
        if (value.bound && value.status !== 'expired') {
          const list = await qishuiRoamingModes(controller.signal)
          if (controller.signal.aborted) return
          setModes(list)
          setMode((previous) =>
            list.some((item) => item.id === previous)
              ? previous
              : list.some((item) => item.id === player.roamingSession?.modeId)
                ? player.roamingSession!.modeId
                : list[0]?.id || '',
          )
        } else {
          setModes([])
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('账号状态或漫游场景加载失败，请重试。')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
    // player.roamingSession 仅用于首次对齐已选场景，避免重复拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, revision])

  useEffect(() => {
    const handler = () => reload()
    window.addEventListener('qishui-account-changed', handler)
    return () => window.removeEventListener('qishui-account-changed', handler)
  }, [reload])

  const ready = !!account?.bound && account.status !== 'expired'
  const active = player.roamingSession
  const queue = active?.list || []
  const { renderActions } = useSongActions(queue)

  const groups = useMemo(() => {
    const result: Array<{ name: string; items: QishuiFeedMode[] }> = []
    modes.forEach((item) => {
      const name = item.group || '推荐心境'
      const found = result.find((group) => group.name === name)
      if (found) found.items.push(item)
      else result.push({ name, items: [item] })
    })
    return result
  }, [modes])

  const activeModeId = active?.modeId || mode
  const selectedMode = modes.find((item) => item.id === activeModeId)

  const currentIndex = useMemo(() => {
    if (!player.current) return 0
    const index = queue.findIndex((song) => songKey(song) === songKey(player.current!))
    return index >= 0 ? index : 0
  }, [player.current, queue])

  const currentSong = useMemo<SongSearchItem | null>(() => {
    if (!player.current) return null
    const matched = queue.find((song) => songKey(song) === songKey(player.current!))
    if (matched) return matched
    return {
      id: player.current.id,
      source: player.current.source,
      name: player.current.name || '未知歌曲',
      artist: player.current.artist || '',
      album: player.current.album,
      coverUrl: player.current.coverUrl,
      durationSec: player.current.durationSec,
      availableQualities: ['128k', '320k', 'flac', 'flac24bit'],
    }
  }, [player.current, queue])

  const progress = queue.length
    ? Math.round(((currentIndex + 1) / queue.length) * 100)
    : 0
  const nextUp = queue[currentIndex + 1]

  const startWithMode = (targetModeId?: string) => {
    const id = targetModeId ?? (mode || undefined)
    if (id) setMode(id)
    void player.startRoaming(id)
  }

  const openFullPlayer = () => {
    if (!player.current) return
    navigate('/music/now', { state: { fromPlayer: true } })
  }

  const handleQueueTrackClick = (song: SongSearchItem) => {
    if (player.current && songKey(player.current) === songKey(song)) {
      player.togglePlay()
      return
    }
    // 队列内的歌曲均属于当前漫游 radioKeys，调用 playSong 可直接切歌且保留漫游会话。
    void player.playSong(song)
  }

  return (
    <div className="music-roam-song">
      {/* 顶部克制状态条：不与工作台顶栏重复大标题 */}
      <header className="roam-topbar">
        <div className="roam-topbar__status">
          <span className={`roam-status-pill${active ? ' is-live' : ready ? ' is-ready' : ''}`}>
            <i className="roam-status-pill__dot" aria-hidden="true" />
            {active
              ? `正在漫游 · ${selectedMode?.name || '随心推荐'}`
              : ready
                ? `汽水已连接 · ${modes.length || 0} 个场景`
                : '等待连接汽水账号'}
          </span>
          <p className="roam-topbar__subtitle">
            {active
              ? '点上方场景即可随时切换心境，播至队尾自动续接新曲。'
              : ready
                ? '选一种此刻的心境，把接下来的时间交给音乐。'
                : '扫码绑定个人汽水账号后，即可按场景持续漫游听歌。'}
          </p>
        </div>

        <div className="roam-topbar__ops">
          {active && (
            <button type="button" className="roam-ghost-btn" onClick={player.stopRoaming}>
              <Square size={13} />
              <span>退出漫游</span>
            </button>
          )}
          <QishuiAccountControl openSignal={connectSignal} />
          <button
            type="button"
            className="roam-icon-btn"
            onClick={reload}
            disabled={loading}
            aria-label="刷新漫游状态"
            title="刷新状态"
          >
            <RefreshCw size={16} className={loading ? 'is-spinning' : ''} />
          </button>
        </div>
      </header>

      {loading && !account ? (
        <section className="roam-loading-card" aria-label="加载中">
          <MusicSkeleton rows={5} />
        </section>
      ) : !ready ? (
        /* ---------- 状态一：未连接（素笺玉璧引音） ---------- */
        <>
          <section className="roam-intro" aria-label="连接音乐漫游">
            <div className="roam-intro__medallion" aria-hidden="true">
              <span className="roam-intro__ring roam-intro__ring--outer" />
              <span className="roam-intro__ring roam-intro__ring--mid" />
              <span className="roam-intro__ring roam-intro__ring--inner" />
              <span className="roam-intro__seal">
                <Radio size={30} strokeWidth={1.6} />
                <em>寻音</em>
              </span>
            </div>

            <div className="roam-intro__body">
              <span className="roam-kicker">QISHUI · ROAMING</span>
              <h2>让旋律替你做决定</h2>
              <p>
                无需费心挑歌或翻找歌单。绑定汽水账号后，按当下心境选定一个场景，系统会源源不断地为你续接同频旋律。
              </p>

              <ol className="roam-intro__flow">
                <li>
                  <span>壹</span>
                  <div>
                    <strong>扫码授权</strong>
                    <small>仅用于读取个人漫游频道</small>
                  </div>
                </li>
                <li>
                  <span>贰</span>
                  <div>
                    <strong>择一心境</strong>
                    <small>深夜、通勤、专注或独处</small>
                  </div>
                </li>
                <li>
                  <span>叁</span>
                  <div>
                    <strong>随心续播</strong>
                    <small>不合口味一键跳过，队尾自动补歌</small>
                  </div>
                </li>
              </ol>

              <div className="roam-intro__actions">
                <Button
                  type="primary"
                  size="large"
                  icon={<QrCode size={17} />}
                  onClick={() => setConnectSignal((n) => n + 1)}
                >
                  连接汽水账号
                </Button>
                <button
                  type="button"
                  className="roam-text-link"
                  onClick={() => navigate('/music?view=discover')}
                >
                  先看看每日推荐 <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </section>

          <RoamElsewhere navigate={navigate} />
        </>
      ) : !active ? (
        /* ---------- 状态二：已连接（顶部启程卡 + 雅集场景墙） ---------- */
        <>
          <section className="roam-launcher" aria-label="已选漫游场景">
            <div className="roam-launcher__lead">
              {selectedMode ? (
                <RoamSceneIcon mode={selectedMode} size={22} />
              ) : (
                <span className="roam-scene-badge roam-tone--celadon" aria-hidden="true">
                  <Compass size={22} strokeWidth={1.75} />
                </span>
              )}
              <div className="roam-launcher__copy">
                <span className="roam-kicker">已选心境</span>
                <h2>{selectedMode?.name || '为你推荐'}</h2>
                <p>{selectedMode?.toast || '点击右侧启程，或直接双击下方任意场景开始收听。'}</p>
              </div>
            </div>

            <div className="roam-launcher__cta">
              <Button
                type="primary"
                size="large"
                icon={<Play size={17} fill="currentColor" />}
                loading={player.roamingBusy}
                disabled={!modes.length}
                onClick={() => startWithMode()}
              >
                开始漫游
              </Button>
            </div>
          </section>

          <section className="roam-scenes" aria-label="选择收听场景">
            {groups.length ? groups.map((group) => (
              <div className="roam-group" key={group.name}>
                <div className="roam-group__head">
                  <h3>{group.name}</h3>
                  <span>{group.items.length} 个场景</span>
                </div>
                <div className="roam-scene-grid">
                  {group.items.map((item) => {
                    const selected = mode === item.id
                    return (
                      <div
                        key={item.id}
                        className={`roam-scene-card${selected ? ' is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="roam-scene-card__main"
                          aria-pressed={selected}
                          onClick={() => {
                            if (selected) startWithMode(item.id)
                            else setMode(item.id)
                          }}
                        >
                          <RoamSceneIcon mode={item} />
                          <span className="roam-scene-card__copy">
                            <strong>{item.name}</strong>
                            <small>{item.toast || '按此心境为你挑选旋律'}</small>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="roam-scene-card__play"
                          disabled={player.roamingBusy}
                          aria-label={`立即开始「${item.name}」漫游`}
                          title={`开始「${item.name}」漫游`}
                          onClick={() => startWithMode(item.id)}
                        >
                          {selected ? <Play size={14} fill="currentColor" /> : <Check size={14} />}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )) : (
              <Alert
                type="info"
                showIcon
                message="漫游场景暂时不可用"
                action={<Button onClick={reload}>重试</Button>}
              />
            )}
          </section>

          <RoamElsewhere navigate={navigate} />
        </>
      ) : (
        /* ---------- 状态三：正在漫游（顶部快捷切境 + 左舞台右队列双栏） ---------- */
        <section className="roam-journey" aria-label="正在漫游">
          {modes.length > 1 && (
            <nav className="roam-mode-rail" aria-label="切换漫游场景">
              <span className="roam-mode-rail__label">
                <Compass size={14} />
                <span>切换心境</span>
              </span>
              <div className="roam-mode-rail__chips">
                {modes.map((item) => {
                  const isCurrentMode = active.modeId === item.id
                  return (
                    <button
                      type="button"
                      key={item.id}
                      className={`roam-mode-chip${isCurrentMode ? ' is-active' : ''}`}
                      disabled={player.roamingBusy && !isCurrentMode}
                      aria-pressed={isCurrentMode}
                      onClick={() => { if (!isCurrentMode) startWithMode(item.id) }}
                    >
                      <span>{item.name}</span>
                    </button>
                  )
                })}
              </div>
            </nav>
          )}

          <div className="roam-workspace">
            {/* 左栏：装裱听游舞台 */}
            <aside className="roam-stage" aria-label="当前漫游曲目">
              <div className="roam-stage__head">
                <span className="roam-stage__scene">
                  <Radio size={13} />
                  {selectedMode?.name || '个人漫游'}
                </span>
                <span className="roam-stage__index">
                  第 <strong>{currentIndex + 1}</strong> / {queue.length || '—'} 首
                </span>
              </div>

              <button
                type="button"
                className={`roam-stage__frame${player.isPlaying ? ' is-playing' : ''}`}
                onClick={openFullPlayer}
                disabled={!player.current}
                aria-label="展开全屏歌词与播放页"
                title="点击查看全屏歌词"
              >
                <div className="roam-stage__cover-slot" key={player.current ? songKey(player.current) : 'idle'}>
                  <RoamCover
                    src={player.current?.coverUrl}
                    seed={player.current ? songKey(player.current) : selectedMode?.id || 'roam'}
                    size={320}
                    loading="eager"
                  />
                </div>
                <span className="roam-stage__frame-hint">
                  <Captions size={14} />
                  <span>查看全屏歌词</span>
                </span>
              </button>

              <div className="roam-stage__meta" key={player.current ? `meta:${songKey(player.current)}` : 'meta-idle'}>
                <h2>{player.current?.name || '正在准备下一首'}</h2>
                <div className="roam-stage__artist">
                  {player.current?.artist ? (
                    <button
                      type="button"
                      className="music-inline-link"
                      onClick={() => player.openArtist(player.current!.source, player.current!.artistId, player.current!.artist || '')}
                    >
                      {player.current.artist}
                    </button>
                  ) : (
                    <span>漫游正在为你挑选旋律</span>
                  )}
                  {player.current?.album && <span className="roam-stage__album"> · {player.current.album}</span>}
                </div>
                <span className={`roam-stage__state${player.isPlaying ? ' is-playing' : ''}`} role="status">
                  {player.playLoading || player.roamingBusy
                    ? '正在寻找下一段旋律…'
                    : player.isPlaying
                      ? '正在播放'
                      : '已暂停'}
                </span>
              </div>

              <div className="roam-stage__progress" aria-label="本批漫游进度">
                <div className="roam-stage__bar">
                  <span style={{ width: `${progress}%` }} />
                </div>
                <div className="roam-stage__bar-meta">
                  <span>本批进度 {progress}%</span>
                  <span>{active.hasMore ? '接近队尾自动续播' : '本批已至末尾'}</span>
                </div>
              </div>

              <div className="roam-stage__primary-controls">
                <button
                  type="button"
                  className="roam-ctrl-btn"
                  disabled={!player.canNext}
                  onClick={player.playNext}
                  aria-label="不喜欢并跳过"
                  title="不喜欢 · 跳过"
                >
                  <ThumbsDown size={17} />
                </button>

                <button
                  type="button"
                  className="roam-ctrl-btn roam-ctrl-btn--play"
                  disabled={!player.current || player.playLoading}
                  onClick={player.togglePlay}
                  aria-label={player.isPlaying ? '暂停' : '继续播放'}
                  title={player.isPlaying ? '暂停' : '继续播放'}
                >
                  {player.isPlaying ? <Pause size={21} /> : <Play size={21} fill="currentColor" style={{ marginLeft: 2 }} />}
                </button>

                <button
                  type="button"
                  className="roam-ctrl-btn"
                  disabled={!player.canNext}
                  onClick={player.playNext}
                  aria-label="下一首"
                  title="下一首"
                >
                  <SkipForward size={18} />
                </button>

                {currentSong && (
                  <span className="roam-stage__actions" aria-label="喜欢与更多操作">
                    {renderActions(currentSong)}
                  </span>
                )}
              </div>

              <div className="roam-stage__secondary-controls">
                <button
                  type="button"
                  className="roam-pill-btn"
                  disabled={!active.hasMore || player.roamingBusy}
                  onClick={() => void player.nextRoaming()}
                >
                  <RefreshCw size={14} className={player.roamingBusy ? 'is-spinning' : ''} />
                  <span>{player.roamingBusy ? '正在换批…' : '换一批旋律'}</span>
                </button>
                <button
                  type="button"
                  className="roam-pill-btn"
                  disabled={!player.current}
                  onClick={openFullPlayer}
                >
                  <Captions size={14} />
                  <span>沉浸歌词</span>
                </button>
              </div>

              {nextUp && (
                <button
                  type="button"
                  className="roam-upnext-strip"
                  onClick={() => handleQueueTrackClick(nextUp)}
                  aria-label={`下一首：${nextUp.name}`}
                >
                  <span className="roam-upnext-strip__tag">下一首</span>
                  <span className="roam-upnext-strip__copy">
                    <strong>{nextUp.name}</strong>
                    <small>{nextUp.artist || '未知歌手'}</small>
                  </span>
                  <span className="roam-upnext-strip__dur">{formatClock(nextUp.durationMs, nextUp.durationSec)}</span>
                </button>
              )}
            </aside>

            {/* 右栏：漫游曲目队列 */}
            <div className="roam-queue">
              <div className="roam-queue__head">
                <div>
                  <span className="roam-kicker">ROAMING QUEUE</span>
                  <h3>
                    漫游队列 <small>{queue.length} 首</small>
                  </h3>
                </div>
                <span className="roam-queue__hint">
                  {active.hasMore ? '点击切歌不退出漫游 · 队尾自动续接' : '本批已到末尾，可点左侧换一批'}
                </span>
              </div>

              {!queue.length ? (
                <div className="roam-queue__empty">
                  <Music2 size={28} strokeWidth={1.5} />
                  <p>{player.roamingBusy ? '正在为你准备漫游队列…' : '这一段暂时没有歌曲，试试换一批。'}</p>
                </div>
              ) : (
                <ol className="roam-queue__list">
                  {queue.map((song: SongSearchItem, index: number) => {
                    const isCurrent = !!player.current && songKey(player.current) === songKey(song)
                    const state = isCurrent ? 'now' : index < currentIndex ? 'played' : 'next'
                    return (
                      <li
                        key={songKey(song)}
                        className={`roam-queue__row is-${state}`}
                        aria-current={isCurrent ? 'true' : undefined}
                      >
                        <span className="roam-queue__no">
                          {isCurrent && player.isPlaying ? (
                            <AudioLines size={15} />
                          ) : (
                            String(index + 1).padStart(2, '0')
                          )}
                        </span>

                        <button
                          type="button"
                          className="roam-queue__main"
                          onClick={() => handleQueueTrackClick(song)}
                          aria-label={`${isCurrent && player.isPlaying ? '暂停' : '播放'} ${song.name}`}
                        >
                          <span className="roam-queue__thumb">
                            <RoamCover src={song.coverUrl} seed={songKey(song)} size={42} />
                          </span>
                          <span className="roam-queue__copy">
                            <strong>{song.name}</strong>
                            <small>{song.artist || '未知歌手'}{song.album ? ` · ${song.album}` : ''}</small>
                          </span>
                        </button>

                        <span className="roam-queue__state">
                          {isCurrent
                            ? (player.playLoading ? '加载中' : player.isPlaying ? '播放中' : '已暂停')
                            : state === 'played'
                              ? '已听过'
                              : '待播'}
                        </span>

                        <span className="roam-queue__dur">
                          {formatClock(song.durationMs, song.durationSec)}
                        </span>

                        <span className="roam-queue__ops">{renderActions(song)}</span>
                      </li>
                    )
                  })}
                </ol>
              )}
            </div>
          </div>
        </section>
      )}

      {(error || player.roamingError) && (
        <div className="roam-alerts">
          {error && <Alert type="warning" showIcon message={error} action={<Button onClick={reload}>重试</Button>} />}
          {player.roamingError && (
            <Alert
              type="warning"
              showIcon
              message={player.roamingError}
              action={active ? (
                <Button disabled={player.roamingBusy} onClick={() => void player.nextRoaming()}>重试</Button>
              ) : undefined}
            />
          )}
        </div>
      )}
    </div>
  )
}

function RoamElsewhere({ navigate }: { navigate: (path: string) => void }) {
  const cards = [
    { label: '每日推荐', detail: '汽水精选与 QQ 专属日推', icon: Sparkles, tone: 'seal' as const, path: '/music?view=discover' },
    { label: '搜索歌曲', detail: '四大音源，直达想听的那首', icon: Search, tone: 'slate' as const, path: '/music?view=search' },
    { label: '热门榜单', detail: '看看大家此刻都在听什么', icon: Trophy, tone: 'celadon' as const, path: '/music?view=toplist' },
  ]
  return (
    <section className="roam-elsewhere" aria-label="其他收听方式">
      <div className="roam-group__head">
        <h3>公开收听入口</h3>
        <span>无需连接汽水账号，随时可听</span>
      </div>
      <div className="roam-elsewhere__grid">
        {cards.map(({ label, detail, icon: Icon, tone, path }) => (
          <button
            type="button"
            key={label}
            className="roam-elsewhere__card"
            onClick={() => navigate(path)}
          >
            <span className={`roam-scene-badge roam-tone--${tone}`} aria-hidden="true">
              <Icon size={18} strokeWidth={1.75} />
            </span>
            <span className="roam-elsewhere__copy">
              <strong>{label}</strong>
              <small>{detail}</small>
            </span>
            <ArrowRight size={15} className="roam-elsewhere__arrow" />
          </button>
        ))}
      </div>
    </section>
  )
}
