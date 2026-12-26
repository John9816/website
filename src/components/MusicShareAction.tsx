import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { App as AntApp } from 'antd'
import { Link2, LoaderCircle, Share2 } from 'lucide-react'
import { createMusicShare } from '../api/music'
import { useMusicBrowse } from '../context/MusicPlayerContext'
import type { SongSearchItem } from '../types'
import { copyText } from '../utils/share'

type Props = {
  song: SongSearchItem
}

const MENU_WIDTH = 176
const MENU_HEIGHT = 96

function sourceLabel(source: SongSearchItem['source']) {
  switch (source) {
    case 'qq':
      return 'QQ 音乐'
    case 'netease':
      return '网易云'
    case 'kuwo':
      return '酷我'
    case 'qishui':
      return '汽水音乐'
  }
}

function getSourceSongUrl(song: SongSearchItem) {
  const songId = encodeURIComponent(song.id)

  switch (song.source) {
    case 'qq':
      return `https://y.qq.com/n/ryqq/songDetail/${songId}`
    case 'netease':
      return `https://music.163.com/#/song?id=${songId}`
    case 'kuwo':
      return `https://www.kuwo.cn/play_detail/${songId}`
    case 'qishui':
      return ''
  }
}

function buildLegacyShareText(song: SongSearchItem) {
  const lines = [
    `分享歌曲：${song.name}`,
    `歌手：${song.artist || '未知歌手'}`,
    song.album ? `专辑：${song.album}` : '',
    `来源：${sourceLabel(song.source)}`,
    getSourceSongUrl(song) ? `链接：${getSourceSongUrl(song)}` : '',
  ].filter(Boolean)

  return lines.join('\n')
}

function isShareCanceled(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

export default function MusicShareAction({ song }: Props) {
  const { message } = AntApp.useApp()
  const { preferredQuality } = useMusicBrowse()
  const [busy, setBusy] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const canSystemShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const closeMenu = useCallback(() => setMenuPos(null), [])

  useEffect(() => {
    if (!menuPos) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      closeMenu()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', closeMenu)
    window.addEventListener('scroll', closeMenu, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', closeMenu)
      window.removeEventListener('scroll', closeMenu, true)
    }
  }, [menuPos, closeMenu])

  const toggleMenu = () => {
    if (busy) return
    if (menuPos) {
      closeMenu()
      return
    }
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8))
    const below = rect.bottom + 6
    const top = below + MENU_HEIGHT > window.innerHeight - 8
      ? Math.max(8, rect.top - MENU_HEIGHT - 6)
      : below
    setMenuPos({ top, left })
  }

  const copyLegacyShare = async () => {
    await copyText(buildLegacyShareText(song))
    message.warning('公开分享暂不可用，已复制原平台歌曲信息')
  }

  const createShareLink = async () => {
    const qualities = song.availableQualities ?? []
    const requestedQuality = qualities.includes(preferredQuality)
      ? preferredQuality
      : qualities[0] || '320k'
    const share = await createMusicShare({
      source: song.source,
      songId: song.id,
      name: song.name,
      artist: song.artist || undefined,
      album: song.album,
      coverUrl: song.coverUrl,
      durationSec: song.durationSec ?? (song.durationMs ? Math.round(song.durationMs / 1000) : undefined),
      requestedQuality,
    })
    return {
      shareUrl: `${window.location.origin}/music/share/${encodeURIComponent(share.token)}`,
      shareText: `${song.name}-${song.artist || '未知歌手'}，无需登录点开即听`,
    }
  }

  const runShare = async (mode: 'copy' | 'system') => {
    if (busy) return
    closeMenu()
    setBusy(true)
    try {
      const { shareUrl, shareText } = await createShareLink()
      if (mode === 'system') {
        try {
          await navigator.share({ title: song.name, text: shareText, url: shareUrl })
          message.success('分享成功')
          return
        } catch (error) {
          if (isShareCanceled(error)) return
          throw error
        }
      }
      await copyText(`${shareText}\n${shareUrl}`)
      message.success('公开链接已复制，无需登录点开即听')
    } catch {
      try {
        await copyLegacyShare()
      } catch {
        message.error('分享失败，请检查登录状态和浏览器权限')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="music-icon-action"
        disabled={busy}
        aria-busy={busy}
        aria-haspopup="menu"
        aria-expanded={Boolean(menuPos)}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          toggleMenu()
        }}
        aria-label={busy ? '正在创建公开分享' : '分享歌曲，无需登录点开即听'}
        title={busy ? '正在创建公开分享' : '分享歌曲，无需登录点开即听'}
      >
        {busy ? <LoaderCircle size={16} className="is-spinning" /> : <Share2 size={16} />}
      </button>
      {menuPos && createPortal(
        <div
          ref={menuRef}
          className="music-share-menu"
          role="menu"
          style={{ top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            className="music-share-menu__item"
            disabled={busy}
            onClick={() => void runShare('copy')}
          >
            <Link2 size={15} />
            <span>复制链接</span>
          </button>
          {canSystemShare && (
            <button
              type="button"
              role="menuitem"
              className="music-share-menu__item"
              disabled={busy}
              onClick={() => void runShare('system')}
            >
              <Share2 size={15} />
              <span>系统分享</span>
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}
