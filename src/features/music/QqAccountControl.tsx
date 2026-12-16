import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Modal, Space, Spin, Tag } from 'antd'
import { QrCode } from 'lucide-react'
import { getAuthSessionId } from '../../api/client'
import { createQqQr, deleteQqAccount, getQqAccount, pollQqQr, refreshQqAccount } from '../../api/music'
import { useAuth } from '../../context/AuthContext'
import type { QqAccountView } from '../../types'
import './qishui-account.css'

const statusText: Record<string, string> = {
  new: '请使用手机 QQ 扫描二维码，并确认授权',
  scanned: '已扫码，请在手机上确认授权',
  confirmed: 'QQ 音乐账号已绑定',
  refused: '你已取消授权，可以重新获取二维码',
  expired: '二维码已过期，请重新获取',
  failed: '授权未完成，请重新扫码',
}

function accountError(error: unknown) {
  const e = error as { code?: number; message?: string }
  if (e?.code === 1003) return 'QQ 音乐授权服务暂未就绪，请稍后再试。'
  if (e?.code === 404) return '二维码会话已失效，请重新获取。'
  if (e?.code === 1013 || e?.code === 429) return '操作较频繁，请稍后重试。'
  return e?.message || '暂时无法获取授权状态，请重试。'
}

export default function QqAccountControl({ openSignal = 0 }: { openSignal?: number }) {
  const auth = useAuth()
  if (!auth.token) return null
  return <AccountControl key={getAuthSessionId() || 'signed-out'} openSignal={openSignal} />
}

function AccountControl({ openSignal = 0 }: { openSignal?: number }) {
  const [open, setOpen] = useState(false)
  useEffect(() => { if (openSignal > 0) setOpen(true) }, [openSignal])
  const [account, setAccount] = useState<QqAccountView | null>(null)
  const [session, setSession] = useState<QqAccountView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const version = useRef(0)

  const cancel = useCallback(() => {
    version.current += 1
    controller.current?.abort()
    controller.current = null
  }, [])

  const run = useCallback(async (
    operation: (signal: AbortSignal) => Promise<QqAccountView>,
    apply: (view: QqAccountView) => void,
    notify = false,
  ) => {
    cancel()
    const current = version.current
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const value = await operation(request.signal)
      if (current === version.current && !request.signal.aborted) {
        apply(value)
        if (notify && ['bound', 'unbound', 'confirmed'].includes(value.status))
          window.dispatchEvent(new Event('qq-account-changed'))
      }
    } catch (cause) {
      if (current === version.current && !request.signal.aborted) setError(accountError(cause))
    } finally {
      if (current === version.current) {
        controller.current = null
        setBusy(false)
      }
    }
  }, [cancel])

  useEffect(() => {
    if (!open) return
    setAccount(null)
    setSession(null)
    void run(getQqAccount, setAccount, false)
    return cancel
  }, [cancel, open, run])

  useEffect(() => {
    if (!open || !session?.sessionId || !['new', 'scanned'].includes(session.status) || busy || error) return
    const id = session.sessionId
    const timer = window.setTimeout(() => {
      if (session.sessionExpiresAt && Date.parse(session.sessionExpiresAt) <= Date.now()) {
        setSession(previous => previous ? { ...previous, status: 'expired' } : null)
        return
      }
      void run(signal => pollQqQr(id, signal), value => {
        setSession(previous => ({ ...previous, ...value }))
        if (value.status === 'confirmed') setAccount({ ...value, status: 'bound' })
      }, true)
    }, Math.max(2, session.pollIntervalSeconds || 2) * 1000)
    return () => window.clearTimeout(timer)
  }, [busy, error, open, run, session])

  const close = () => {
    cancel()
    setOpen(false)
    setSession(null)
    setBusy(false)
    setError('')
  }
  const pending = session && ['new', 'scanned'].includes(session.status)
  const qrImage = pending && session.qrcode && /^iVBOR[A-Za-z0-9+/=\r\n]+$/.test(session.qrcode)
    ? `data:image/png;base64,${session.qrcode}` : null

  return <>
    <Button icon={<QrCode size={16} />} onClick={() => setOpen(true)}>QQ 音乐账号</Button>
    <Modal title="连接 QQ 音乐账号" open={open} onCancel={close} footer={null} destroyOnHidden width={440}>
      <div className="qishui-account">
        <p>每个网站账号独立扫码绑定。绑定后即可读取你自己的「每日 30 首」推荐；搜索、公开内容与播放无需绑定。</p>
        {error && <Alert type="warning" showIcon message={error} />}
        {busy && !account && !session && <Spin aria-label="正在查询授权" />}
        {account?.bound && <div className="qishui-account__profile">
          <strong>{account.nickname || '已绑定 QQ 音乐账号'}</strong>
          <Tag color={account.status === 'expired' ? 'orange' : 'green'}>{account.status === 'expired' ? '授权已过期' : '已绑定'}</Tag>
          {account.expiresAt && <small>授权有效期至 {new Date(account.expiresAt).toLocaleString()}</small>}
        </div>}
        {account?.status === 'unbound' && !session && <span>尚未绑定 QQ 音乐账号</span>}
        {qrImage && <img className="qishui-account__qr" src={qrImage} alt="QQ 音乐授权二维码" />}
        {session && <p role="status">{statusText[session.status] || '正在查询授权状态'}</p>}
        <Space wrap>
          <Button type="primary" loading={busy && !pending} disabled={busy} onClick={() => {
            setSession(null)
            void run(createQqQr, setSession)
          }}>{session ? '重新获取二维码' : account?.bound ? '重新扫码绑定' : '获取授权二维码'}</Button>
          {pending && error && <Button disabled={busy} onClick={() => setError('')}>重试查询</Button>}
          {account?.bound && <>
            <Button disabled={busy} onClick={() => {
              setSession(null)
              void run(refreshQqAccount, setAccount, true)
            }}>刷新授权</Button>
            <Button danger disabled={busy} onClick={() => {
              setSession(null)
              void run(async signal => {
                await deleteQqAccount(signal)
                return { bound: false, status: 'unbound' as const }
              }, setAccount, true)
            }}>解除绑定</Button>
          </>}
        </Space>
      </div>
    </Modal>
  </>
}
