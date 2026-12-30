import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../api/notifications'
import '../styles/notification-bell.css'

function formatTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const diff = Date.now() - d.getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export default function NotificationBell() {
  const [count, setCount] = useState(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  const refreshCount = useCallback(() => {
    getUnreadCount().then((r) => setCount(r.count)).catch(() => {})
  }, [])

  useEffect(() => {
    refreshCount()
    const timer = window.setInterval(() => { if (!document.hidden) refreshCount() }, 60_000)
    window.addEventListener('focus', refreshCount)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshCount)
    }
  }, [refreshCount])

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next) {
      setLoading(true)
      listNotifications({ page: 0, size: 20 })
        .then((page) => setItems(page.items || []))
        .catch(() => setItems([]))
        .finally(() => setLoading(false))
    }
  }

  const onItem = (item: NotificationItem) => {
    if (!item.read) {
      markNotificationRead(item.id).catch(() => {})
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, read: true } : i)))
      setCount((c) => Math.max(0, c - 1))
    }
    if (item.link) {
      setOpen(false)
      if (/^https?:\/\//i.test(item.link)) window.open(item.link, '_blank', 'noopener')
      else navigate(item.link)
    }
  }

  const onReadAll = () => {
    markAllNotificationsRead().catch(() => {})
    setItems((prev) => prev.map((i) => ({ ...i, read: true })))
    setCount(0)
  }

  return (
    <div className="notif-bell" ref={ref}>
      <button
        type="button"
        className="notif-bell__btn"
        aria-label={count > 0 ? `通知，${count} 条未读` : '通知'}
        onClick={toggle}
      >
        <Bell size={17} />
        {count > 0 && <span className="notif-bell__badge">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label="消息通知">
          <div className="notif-panel__head">
            <strong>消息</strong>
            <button type="button" onClick={onReadAll}>全部已读</button>
          </div>
          <div className="notif-panel__list">
            {loading ? (
              <p className="notif-panel__empty">加载中…</p>
            ) : items.length === 0 ? (
              <p className="notif-panel__empty">暂无消息，静候佳音。</p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`notif-item${item.read ? '' : ' is-unread'}`}
                  onClick={() => onItem(item)}
                >
                  {!item.read && <i className="notif-item__dot" />}
                  <span className="notif-item__body">
                    <b>{item.title}</b>
                    {item.content && <small>{item.content}</small>}
                  </span>
                  <time>{formatTime(item.createdAt)}</time>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
