import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import https from 'node:https'
import { createXuechengHandler } from './xuecheng/index.mjs'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(__dirname, '..')
const distDir = resolve(process.env.DIST_DIR || join(rootDir, 'dist'))
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const backendUrl = normalizeBackendUrl(process.env.BACKEND_URL)
const xuecheng = createXuechengHandler({ backendUrl, dataDir: process.env.EDITOR_DATA_DIR || join(rootDir, 'data', 'xuecheng') })
const apiProxyTimeoutMs = positiveInteger(process.env.API_PROXY_TIMEOUT_MS, 30000)
const shareMetaTimeoutMs = positiveInteger(process.env.SHARE_META_TIMEOUT_MS, 1200)

const hopByHopHeaders = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

const imageRequestHeaders = ['accept', 'if-none-match', 'if-modified-since']
const imageResponseHeaders = [
  'cache-control',
  'content-disposition',
  'content-length',
  'content-type',
  'etag',
  'last-modified',
]
const mediaRequestHeaders = ['accept', 'if-range', 'range']
const mediaResponseHeaders = [
  'accept-ranges',
  'cache-control',
  'content-disposition',
  'content-length',
  'content-range',
  'content-type',
  'etag',
  'last-modified',
]
const MUSIC_INSTALLER_ROUTE = '/api/public/music/installer/latest'
const MUSIC_UPDATE_MANIFEST_URL = 'https://api.751152.xyz/updates/latest.json'
const MUSIC_INSTALLER_FALLBACK = {
  version: '1.1.24',
  buildNumber: 35,
  title: '柒伍壹壹音乐',
  channel: 'DuckMusic',
  fileName: 'DuckMusic-v1.1.24-arm64-v8a.apk',
  downloadUrl: 'https://api.751152.xyz/updates/DuckMusic-v1.1.24-arm64-v8a.apk',
  releasedAt: '2026-07-31',
  notes:
    'Android 音乐客户端：多音源搜索播放、榜单歌单、云端收藏与历史、歌词队列、网络电台与电视直播、AI 生图与视频解析。',
  platform: 'Android',
  minAndroid: '8.0',
  packageName: 'com.music.player',
}

function mapMusicInstallerRelease(manifest) {
  const downloads = manifest?.downloads ?? {}
  const downloadUrl = (
    downloads['arm64-v8a'] ||
    downloads.arm64 ||
    manifest?.downloadUrl ||
    manifest?.download_url ||
    ''
  )
    .toString()
    .trim()
  if (!downloadUrl || !manifest?.version) return null
  const fileName =
    downloadUrl.split('/').pop()?.split('?')[0] || `DuckMusic-v${manifest.version}.apk`
  return {
    version: String(manifest.version).replace(/^v/i, ''),
    buildNumber: typeof manifest.buildNumber === 'number' ? manifest.buildNumber : null,
    title: '柒伍壹壹音乐',
    channel: 'DuckMusic',
    fileName,
    downloadUrl,
    releasedAt: new Date().toISOString().slice(0, 10),
    notes: String(manifest.description || '').trim() || MUSIC_INSTALLER_FALLBACK.notes,
    platform: 'Android',
    minAndroid: '8.0',
    packageName: 'com.music.player',
  }
}

async function resolveMusicInstallerRelease() {
  try {
    const response = await fetch(MUSIC_UPDATE_MANIFEST_URL, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'website-music-promo/1.0',
      },
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return MUSIC_INSTALLER_FALLBACK
    const manifest = await response.json()
    return mapMusicInstallerRelease(manifest) ?? MUSIC_INSTALLER_FALLBACK
  } catch {
    return MUSIC_INSTALLER_FALLBACK
  }
}

const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.xml', 'application/xml; charset=utf-8'],
])

const SITE_ORIGIN = process.env.SITE_ORIGIN || 'https://hi.751152.xyz'
const SITE_NAME = '个人导航'
const DEFAULT_DESCRIPTION =
  '个人导航与工作台：常用网站导航、AI 对话、AI 生图、在线音乐与知识库，一站直达。'
// 仅音乐分享页需要按 token 向后端取动态 meta；token 收紧到 URL 安全字符集。
const SHARE_PATH_RE = /^\/music\/share\/([A-Za-z0-9_-]{8,128})\/?$/
const SHARE_DESCRIPTION_PREFIX = '无需登录，点开即听'
const SHARE_COVER_FALLBACK = `${SITE_ORIGIN}/share-cover.png`

// 服务端逐路由 meta，与前端 src/hooks/usePageTitle.ts 保持一致。
// 爬虫无需执行 JS 即可读到正确的 title/description/canonical。
const routeMeta = [
  {
    prefix: '/music/app',
    title: '柒伍壹壹音乐 App',
    description:
      '下载柒伍壹壹音乐 Android 客户端：多音源搜索播放、榜单歌单、云端收藏、歌词队列、电台电视直播与实用工具。',
    index: true,
  },
  { prefix: '/music', title: '音乐', description: '在线音乐聚合：QQ、网易云、酷我搜索、播放、歌词、榜单与歌单，一处畅听。', index: true },
  { prefix: '/', title: '首页', description: DEFAULT_DESCRIPTION, index: true, exact: true },
]

function metaForPath(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/'
  for (const m of routeMeta) {
    if (m.exact ? clean === m.prefix : clean === m.prefix || clean.startsWith(m.prefix + '/')) {
      // 分享等动态子路径含私有内容，即便命中前缀也不收录
      const isDynamicShare = clean.startsWith('/music/share')
      return { ...m, index: m.index && !isDynamicShare, path: clean }
    }
  }
  return { title: SITE_NAME, description: DEFAULT_DESCRIPTION, index: false, path: clean }
}

function escapeHtml(str) {
  return str.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
}

let indexHtmlCache = null
function readIndexHtml() {
  const p = join(distDir, 'index.html')
  if (!indexHtmlCache || indexHtmlCache.mtimeMs !== statSync(p).mtimeMs) {
    indexHtmlCache = { html: readFileSync(p, 'utf8'), mtimeMs: statSync(p).mtimeMs }
  }
  return indexHtmlCache.html
}

function renderIndexHtmlSync(pathname) {
  const meta = metaForPath(pathname)
  const fullTitle =
    meta.title === SITE_NAME ? SITE_NAME : `${escapeHtml(meta.title)} - ${SITE_NAME}`
  const desc = escapeHtml(meta.description)
  const canonical = `${SITE_ORIGIN}${meta.path === '/' ? '/' : meta.path}`
  const robots = meta.index ? 'index,follow' : 'noindex,nofollow'

  let html = readIndexHtml()
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${fullTitle}</title>`)
  html = replaceMeta(html, 'name', 'description', desc)
  html = replaceMeta(html, 'name', 'robots', robots)
  html = replaceMeta(html, 'property', 'og:title', fullTitle)
  html = replaceMeta(html, 'property', 'og:description', desc)
  html = replaceMeta(html, 'property', 'og:url', canonical)
  html = replaceMeta(html, 'name', 'twitter:title', fullTitle)
  html = replaceMeta(html, 'name', 'twitter:description', desc)
  html = html.replace(
    /<link\s+rel="canonical"[^>]*>/i,
    meta.index ? `<link rel="canonical" href="${canonical}" />` : '',
  )
  return html
}

function trimTrailingSlash(pathname) {
  return pathname.replace(/\/+$/, '') || '/'
}

function matchShareToken(pathname) {
  const match = SHARE_PATH_RE.exec(trimTrailingSlash(pathname))
  return match ? match[1] : null
}

function cleanShareText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

// 只允许 http/https 绝对地址，拒绝危险协议与内嵌凭据，防止 XSS 与 SSRF。
function safeHttpUrl(value, fallback) {
  try {
    const parsed = new URL(value)
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) {
      return parsed.toString()
    }
  } catch {
    // 解析失败按兜底处理
  }
  return fallback
}

async function fetchShareMeta(token) {
  if (!backendUrl) return null
  const controller = new AbortController()
  const timeoutId = setTimeout(
    () => controller.abort(new Error('share meta timed out')),
    shareMetaTimeoutMs,
  )
  timeoutId.unref?.()
  try {
    // 与 handleApiProxy 一样基于内网 backendUrl 拼接上游地址
    const upstreamUrl = new URL(backendUrl)
    upstreamUrl.pathname = `${backendUrl.pathname.replace(/\/$/, '')}/api/public/music/share/${token}/meta`
    upstreamUrl.search = ''
    const response = await fetch(upstreamUrl, {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: controller.signal,
    })
    // 404（不存在）/410（过期）/5xx/超时一律静默回退到默认 meta
    if (!response.ok) return null
    const envelope = await response.json()
    if (!envelope || envelope.code !== 0 || !envelope.data || typeof envelope.data !== 'object') {
      return null
    }
    return envelope.data
  } catch {
    return null
  } finally {
    clearTimeout(timeoutId)
  }
}

function resolveShareImage(coverUrl) {
  const raw = cleanShareText(coverUrl)
  if (!raw) return SHARE_COVER_FALLBACK
  // http(s) 绝对地址直接使用；相对路径按 SITE_ORIGIN 补全为站点内地址；
  // javascript:/data:/ftp: 等含冒号的危险协议一律回退，避免 XSS 与 SSRF。
  const isAbsoluteHttp = /^https?:\/\//i.test(raw)
  if (!isAbsoluteHttp && raw.includes(':')) return SHARE_COVER_FALLBACK
  const absolute = isAbsoluteHttp ? raw : `${SITE_ORIGIN}/${raw.replace(/^\/+/, '')}`
  return safeHttpUrl(absolute, SHARE_COVER_FALLBACK)
}

function injectShareMeta(html, pathname, data) {
  const parts = [cleanShareText(data.name), cleanShareText(data.artist)].filter(Boolean)
  const shareTitle = parts.length ? parts.join(' - ') : SITE_NAME
  const title = escapeHtml(shareTitle)
  const description = escapeHtml(`${SHARE_DESCRIPTION_PREFIX}：${shareTitle}`)
  const shareUrl = escapeHtml(
    safeHttpUrl(`${SITE_ORIGIN}${trimTrailingSlash(pathname)}`, SITE_ORIGIN),
  )
  const image = escapeHtml(resolveShareImage(data.coverUrl))

  let out = html
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
  out = replaceMeta(out, 'name', 'description', description)
  out = replaceMeta(out, 'property', 'og:title', title)
  out = replaceMeta(out, 'property', 'og:description', description)
  out = replaceMeta(out, 'property', 'og:url', shareUrl)
  out = replaceMeta(out, 'property', 'og:image', image)
  out = replaceMeta(out, 'name', 'twitter:card', 'summary_large_image')
  out = replaceMeta(out, 'name', 'twitter:title', title)
  out = replaceMeta(out, 'name', 'twitter:description', description)
  out = replaceMeta(out, 'name', 'twitter:image', image)
  // robots/canonical 沿用 renderIndexHtmlSync：分享页保持 noindex,nofollow
  return out
}

// --- Now-playing visual enhancement (hotfix, injected as inline style so it
// is not affected by the immutable-hashed CSS bundles) ---
/* ============================================================
   播放页统一视觉（全面重构）
   设计语言：Apple Music 风沉浸玻璃 · 主题色取封面主色 --now-glow
   所有规则限定 .now-page*，不影响站点其他页面。
   ============================================================ */
const NOW_PLAYER_CSS = `/* ===== 现代克制版播放页（低饱和 / 统一圆角 / 细腻字重 / 大留白 / 深浅主题自适应） ===== */

/* 0) 令牌：氛围统一到封面主题色，极光降饱和 */
.now-page{
  --aurora-intensity:.42 !important;
  --aurora-a:rgb(var(--now-glow));
  --aurora-b:color-mix(in srgb, rgb(var(--now-glow)) 55%, #8ab4ff);
  --aurora-c:color-mix(in srgb, rgb(var(--now-glow)) 40%, #c9a6ff);
}

/* 1) 氛围背景：低饱和柔和光晕，不做满屏发光（浅色主题进一步减淡） */
.now-page .now-page__ambient{
  background:
    radial-gradient(ellipse 62% 50% at 16% 6%, rgba(var(--now-glow),.16), transparent 68%),
    radial-gradient(ellipse 54% 44% at 88% 94%, rgba(var(--now-glow),.10), transparent 66%) !important;
  filter:blur(4px) !important;
  opacity:1 !important;
}
[data-theme=light] .now-page .now-page__ambient{
  background:
    radial-gradient(ellipse 62% 50% at 16% 6%, rgba(var(--now-glow),.09), transparent 68%),
    radial-gradient(ellipse 54% 44% at 88% 94%, rgba(var(--now-glow),.06), transparent 66%) !important;
}
.now-page .now-aurora__field{filter:none !important}

/* 2) 封面：统一圆角 + 柔和投影，去掉彩色发光 */
.now-page .now-cover{
  border-radius:16px !important;
  box-shadow:0 22px 56px -20px rgba(0,0,0,.42), 0 0 0 1px var(--now-line) !important;
}

/* 3) 歌名 / 歌手 / 徽章 / 操作按钮 —— 颜色全部走主题变量 */
.now-page .now-cover-panel__title{
  white-space:normal !important;overflow:visible !important;text-overflow:clip !important;
  display:-webkit-box !important;-webkit-line-clamp:2;-webkit-box-orient:vertical;
  line-height:1.2 !important;font-size:clamp(26px,2.4vw,38px) !important;
  font-weight:650 !important;letter-spacing:-.02em !important;
  color:var(--text) !important;
}
.now-page .now-cover-panel__artist{font-size:14px !important;font-weight:500 !important;color:var(--now-muted) !important;opacity:1 !important}
.now-page .now-cover-panel__badges{gap:8px !important}
.now-page .now-cover-panel__badges span{
  padding:5px 11px !important;border-radius:8px !important;
  background:color-mix(in srgb, var(--text) 5%, transparent) !important;border:1px solid var(--now-line) !important;
  font-size:11px !important;font-weight:600 !important;letter-spacing:.02em !important;
  color:var(--now-muted) !important;
}
.now-page .now-chip{
  border-radius:8px !important;border:1px solid var(--now-line) !important;
  background:color-mix(in srgb, var(--text) 5%, transparent) !important;font-size:13px !important;font-weight:600 !important;
  color:var(--text) !important;
  padding:9px 16px !important;min-height:38px !important;
  transition:background .18s ease,border-color .18s ease,color .18s ease !important;
}
.now-page .now-chip:hover{background:color-mix(in srgb, var(--text) 10%, transparent) !important;border-color:color-mix(in srgb, var(--text) 28%, transparent) !important;color:var(--text) !important}
.now-page .now-chip.is-active{background:rgb(var(--now-glow)) !important;border-color:transparent !important;color:var(--on-accent, #fff) !important}

/* 4) 歌词：当前行用主题文字色 + 主题色强调，上下自然渐隐，垂直居中由 JS 跟随 */
.now-page .now-lyrics{
  text-align:center !important;
  -webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 10%,#000 90%,transparent 100%) !important;
  mask-image:linear-gradient(to bottom,transparent 0,#000 10%,#000 90%,transparent 100%) !important;
}
.now-page .now-lyrics__line,
.now-page .now-lyrics__text,
.now-page .music-lyric-text{justify-content:center !important;text-align:center !important}
.now-page .now-lyrics__line.is-active,
.now-page .now-lyrics__line.is-upcoming{
  opacity:1 !important;font-size:clamp(22px,2vw,30px) !important;font-weight:700 !important;
  color:var(--text) !important;text-shadow:none !important;transform:none !important;
}
.now-page .now-lyrics__line.is-near{opacity:.68 !important;color:var(--text) !important}
.now-page .now-lyrics__line.is-mid{opacity:.5 !important;color:var(--text) !important}
.now-page .now-lyrics__line.is-far{opacity:.34 !important;color:var(--text) !important}
.now-page .now-lyrics__line.is-active .now-lyrics__text,
.now-page .now-lyrics__line.is-active .music-lyric-text{color:var(--text) !important;font-weight:700 !important;text-shadow:none !important}
.now-page .now-lyrics__empty{
  min-height:60% !important;gap:16px !important;padding:40px !important;
  color:var(--now-muted) !important;font-size:15px !important;
  background:transparent !important;border-radius:16px !important;
}
.now-page .now-lyrics__empty:before{
  content:"♪";display:flex;align-items:center;justify-content:center;
  width:70px;height:70px;border-radius:50%;font-size:32px;color:rgb(var(--now-glow));
  background:rgba(var(--now-glow),.1);
  box-shadow:0 0 0 1px rgba(var(--now-glow),.24);margin-bottom:8px;
}

/* 5) 队列项 / 抽屉：去玻璃化，统一圆角，颜色走主题变量 */
.now-page .now-queue-item{transition:background .18s ease !important;border-radius:8px !important}
.now-page .now-queue-item:hover{background:color-mix(in srgb, var(--text) 6%, transparent) !important;transform:none !important}
.now-page .now-queue-item__pill{background:rgb(var(--now-glow)) !important;color:var(--on-accent, #fff) !important;border-color:transparent !important}
.now-page .now-queue-drawer__sheet{
  background:var(--panel, color-mix(in srgb, var(--bg) 94%, transparent)) !important;border:1px solid var(--now-line) !important;
  backdrop-filter:none !important;-webkit-backdrop-filter:none !important;
}

/* ===== 桌面端（>=900px）：克制顶栏 + 左封面右歌词两栏 ===== */
@media (min-width:900px){
  /* 6) 顶栏 */
  .now-page .now-topbar{height:58px !important;padding:0 clamp(20px,3vw,44px) !important;border-bottom:1px solid var(--now-line) !important;background:transparent !important}
  .now-page .now-topbar__center{gap:3px !important}
  .now-page .now-topbar__center::before{content:"正在播放";display:inline-flex;font-size:12px !important;font-weight:650 !important;letter-spacing:.18em !important;color:var(--text) !important}
  .now-page .now-topbar__source{font-size:11px !important;letter-spacing:.02em !important;color:var(--now-muted) !important}
  .now-page .now-topbar__btn{
    min-height:34px !important;height:34px !important;padding:0 12px !important;border-radius:8px !important;
    border:1px solid var(--now-line) !important;background:color-mix(in srgb, var(--text) 4%, transparent) !important;
    color:var(--now-muted) !important;font-size:12px !important;font-weight:600 !important;
    transition:color .18s ease,background .18s ease,border-color .18s ease !important;
  }
  .now-page .now-topbar__btn--icon{width:34px !important;padding:0 !important}
  .now-page .now-topbar__btn:hover,
  .now-page .now-topbar__btn.is-active{background:color-mix(in srgb, var(--text) 9%, transparent) !important;border-color:color-mix(in srgb, var(--text) 24%, transparent) !important;color:var(--text) !important}
  .now-page .now-topbar__btn--back{justify-self:start !important}
  .now-page .now-topbar__right{gap:6px !important}
  .now-page .now-topbar__right .now-topbar__btn--icon:last-child:hover{background:rgba(255,59,48,.14) !important;border-color:rgba(255,59,48,.4) !important;color:#ff5b5b !important}

  /* 7) 主体两栏：左封面、右歌词，更大留白 */
  .now-page .now-main{
    display:grid !important;grid-template-columns:minmax(300px,40%) minmax(0,60%) !important;
    align-items:center !important;gap:clamp(32px,5vw,88px) !important;
    padding:clamp(20px,3vh,36px) clamp(32px,6vw,96px) !important;overflow:hidden !important;
  }
  .now-page .now-cover-panel{border-right:0 !important;padding:0 !important;display:flex !important;align-items:center !important;justify-content:center !important;min-width:0}
  .now-page .now-cover-panel__inner{width:100%;max-width:460px;gap:clamp(14px,2vh,22px)}
  .now-page .now-stage{display:flex !important;justify-content:center !important}
  .now-page .now-cover{width:min(46vh,400px) !important;height:min(46vh,400px) !important;aspect-ratio:auto !important}
  .now-page .now-cover-panel__title,
  .now-page .now-cover-panel__artist{text-align:center !important}
  .now-page .now-cover-panel__artist,
  .now-page .now-cover-panel__badges,
  .now-page .now-cover-panel__actions{justify-content:center !important}
  .now-page .now-lyric-teaser{display:none !important}
  .now-page .now-lyrics-panel{display:flex !important;flex-direction:column !important;justify-content:flex-start !important;border-right:0 !important;padding:0 !important;min-width:0;max-height:78vh}
  .now-page .now-lyrics-panel__head{display:none !important}
  .now-page .now-lyrics{padding:0 clamp(16px,3vw,56px) !important}
  .now-page .now-upnext,
  .now-page .now-mobile-tabs{display:none !important}

  /* 8) 底栏：主播放键走主题强调色，去掉彩色发光 */
  .now-page .now-footer{border-top-color:transparent !important;background:transparent !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;padding:0 clamp(24px,3vw,48px) 24px !important}
  .now-page .now-footer__center{width:min(560px,60%) !important}
  .now-page .now-progress__time{font-size:11px !important;color:var(--now-muted) !important;font-variant-numeric:tabular-nums !important}
  .now-page .now-ctrl{color:var(--now-muted) !important;transition:color .18s ease,transform .18s ease !important}
  .now-page .now-ctrl:hover{color:var(--text) !important;transform:scale(1.08) !important}
  .now-page .now-ctrl--primary{
    width:52px !important;height:52px !important;border-radius:50% !important;
    background:#fff !important;color:#111 !important;
    box-shadow:0 8px 24px rgba(0,0,0,.28) !important;
  }
  [data-theme=light] .now-page .now-ctrl--primary{box-shadow:0 0 0 1px rgba(var(--now-glow),.55),0 6px 18px rgba(0,0,0,.16) !important}
  .now-page .now-ctrl--primary:hover{transform:scale(1.05) !important;color:#111 !important;background:#fff !important}
  .now-page .now-ctrl--primary svg{color:#111 !important;fill:currentColor}
  .now-page .now-range::-webkit-slider-runnable-track{height:3px !important;border-radius:3px !important}
  .now-page .now-range::-webkit-slider-thumb{margin-top:-4.5px !important}
  .now-page .now-range::-moz-range-track{height:3px !important}
  .now-page .now-range::-moz-range-progress{height:3px !important}
}`;

/* 正在播放歌词垂直居中跟随 + 清理旧版残留标记 */
const NOW_PLAYER_JS = `
(function () {
  function centerLyric() {
    var box = document.querySelector('.now-page .now-lyrics');
    if (!box) return;
    var active = box.querySelector('.now-lyrics__line.is-active')
              || box.querySelector('.now-lyrics__line.is-upcoming');
    if (!active) return;
    var br = box.getBoundingClientRect();
    var ar = active.getBoundingClientRect();
    if (!br.height || !ar.height) return;
    var delta = (ar.top + ar.height / 2) - (br.top + br.height / 2);
    if (Math.abs(delta) > 2) box.scrollTop += delta;
  }
  var t = setInterval(centerLyric, 400);
  centerLyric();
  setTimeout(function () { clearInterval(t); }, 30 * 60 * 1000);

  // 「我的歌单」详情页：移除历史遗留的「播放本页」按钮，只保留「全部播放」。
  // 点播放即播整个歌单，与其它详情页（播放全部）行为一致。
  function stripPageOnlyPlay() {
    var btns = document.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var label = (btns[i].textContent || '').trim();
      if (label === '\u64ad\u653e\u672c\u9875') {
        btns[i].style.setProperty('display', 'none', 'important');
      }
    }
  }
  stripPageOnlyPlay();
  if (window.MutationObserver) {
    var mo = new MutationObserver(function () { stripPageOnlyPlay(); });
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true });
  }
  var t2 = setInterval(stripPageOnlyPlay, 500);
  setTimeout(function () { clearInterval(t2); }, 30 * 60 * 1000);
})();
`;

function injectNowPageCss(html) {
  if (!html || typeof html !== 'string') return html
  const tag = `<style data-now-enhance="1">\n${NOW_PLAYER_CSS}\n</style>`
  const withStyle = html.replace(/<\/head>/i, `  ${tag}\n  </head>`)
  const script = `<script data-now-apple="1">\n${NOW_PLAYER_JS}\n</script>`
  return withStyle.replace(/<\/body>/i, `  ${script}\n  </body>`)
}

async function renderIndexHtml(pathname) {
  const html = renderIndexHtmlSync(pathname)
  const token = matchShareToken(pathname)
  if (!token) return injectNowPageCss(html)
  const data = await fetchShareMeta(token)
  return injectNowPageCss(data ? injectShareMeta(html, pathname, data) : html)
}

function replaceMeta(html, attr, key, value) {
  const re = new RegExp(`<meta\\s+${attr}="${key}"[^>]*>`, 'i')
  const tag = `<meta ${attr}="${key}" content="${value}" />`
  return re.test(html) ? html.replace(re, tag) : html.replace(/<\/head>/i, `  ${tag}\n  </head>`)
}

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

    if (await xuecheng.handle(req, res, requestUrl)) return

    if (/^\/kb(?:\/|$)/.test(requestUrl.pathname)) {
      res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(await renderIndexHtml(requestUrl.pathname))
      return
    }

    if (requestUrl.pathname === '/healthz') {
      sendJson(res, 200, { ok: 'true' })
      return
    }

    if (requestUrl.pathname === '/_image') {
      await handleRemoteAssetProxy(req, res, requestUrl, {
        markerHeader: 'X-Image-Proxy',
        markerValue: 'ecs',
        requestHeaders: imageRequestHeaders,
        responseHeaders: imageResponseHeaders,
        validateTarget: validateImageTarget,
        upstreamFailureMessage: 'Failed to fetch upstream image.',
      })
      return
    }

    if (requestUrl.pathname === '/_media') {
      await handleCachedMediaProxy(req, res, requestUrl)
      return
    }

    if (requestUrl.pathname === MUSIC_INSTALLER_ROUTE) {
      if (req.method !== 'GET') {
        sendJson(res, 405, { message: 'Method not allowed.' })
        return
      }

      const data = await resolveMusicInstallerRelease()
      sendJson(res, 200, {
        code: 0,
        message: 'ok',
        data,
      })
      return
    }

    if (requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/')) {
      await handleApiProxy(req, res, requestUrl)
      return
    }

    await serveStatic(req, res, requestUrl)
  } catch (error) {
    console.error(error)
    sendJson(res, 500, { message: 'Internal server error.' })
  }
})

server.listen(port, host, () => {
  console.log(`ECS server listening on http://${host}:${port}`)
  console.log(`Serving static files from ${distDir}`)
  console.log(`API upstream: ${backendUrl ? backendUrl.origin + backendUrl.pathname.replace(/\/$/, '') : '(not configured)'}`)
})

function normalizeBackendUrl(value) {
  const trimmed = value?.trim().replace(/\/+$/, '')
  if (!trimmed) return null

  try {
    return new URL(trimmed)
  } catch {
    return null
  }
}

async function handleApiProxy(req, res, incomingUrl) {
  if (!backendUrl) {
    sendJson(res, 500, { message: 'BACKEND_URL is required for ECS API proxy.' })
    return
  }

  const upstreamUrl = new URL(backendUrl)
  upstreamUrl.pathname = `${backendUrl.pathname.replace(/\/$/, '')}${incomingUrl.pathname}`
  upstreamUrl.search = incomingUrl.search

  const headers = buildApiHeaders(req)
  const controller = new AbortController()
  let abortCause = null
  let timeoutId = null

  const abortUpstream = (cause) => {
    if (controller.signal.aborted) return
    abortCause = cause
    controller.abort(
      new Error(
        cause === 'timeout'
          ? `API proxy upstream timed out after ${apiProxyTimeoutMs}ms`
          : 'API proxy client disconnected',
      ),
    )
  }
  const onRequestAborted = () => abortUpstream('client')
  const onResponseClose = () => {
    if (!res.writableEnded) abortUpstream('client')
  }

  req.once('aborted', onRequestAborted)
  res.once('close', onResponseClose)
  timeoutId = setTimeout(() => abortUpstream('timeout'), apiProxyTimeoutMs)
  timeoutId.unref?.()

  if (req.aborted || res.destroyed) abortUpstream('client')

  const init = {
    method: req.method,
    headers,
    redirect: 'manual',
    signal: controller.signal,
  }

  if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
    init.body = req
    init.duplex = 'half'
  }

  try {
    const upstream = await fetch(upstreamUrl, init)
    clearTimeout(timeoutId)
    timeoutId = null
    await sendFetchResponse(res, upstream, { copyHeaders: 'all' })
  } catch (error) {
    if (abortCause !== 'client') {
      console.error('API proxy failed:', error)
      if (!res.headersSent && !res.destroyed && !res.writableEnded) {
        sendJson(res, 502, { message: 'Failed to fetch upstream API.' })
      } else if (!res.destroyed && !res.writableEnded) {
        res.destroy()
      }
    }
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
    req.off('aborted', onRequestAborted)
    res.off('close', onResponseClose)
  }
}

function positiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

function buildApiHeaders(req) {
  const headers = new Headers()
  const forwardedHeaders = new Set([
    'cf-connecting-ip',
    'forwarded',
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-proto',
    'x-real-ip',
  ])

  for (const [name, value] of Object.entries(req.headers)) {
    const lowerName = name.toLowerCase()
    if (!value || hopByHopHeaders.has(lowerName)) continue
    if (['host', 'origin', 'referer'].includes(lowerName) || forwardedHeaders.has(lowerName)) continue

    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item)
    } else {
      headers.set(name, value)
    }
  }

  const host = req.headers.host
  const clientIp = normalizeClientIp(req.headers['x-real-ip']) || normalizeClientIp(req.socket.remoteAddress)
  if (host) headers.set('x-forwarded-host', host)
  if (clientIp) {
    headers.set('x-real-ip', clientIp)
    headers.set('x-forwarded-for', clientIp)
  }
  headers.set('x-forwarded-proto', 'https')

  return headers
}

function normalizeClientIp(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || trimmed.includes(',') || trimmed.includes('\r') || trimmed.includes('\n')) return ''
  return trimmed.slice(0, 45)
}

async function handleRemoteAssetProxy(req, res, incomingUrl, options) {
  if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
    sendJson(res, 405, { message: 'Method not allowed.' })
    return
  }

  const targetValue = incomingUrl.searchParams.get('url')?.trim()
  if (!targetValue) {
    sendJson(res, 400, { message: 'Missing `url` query parameter.' })
    return
  }

  let target
  try {
    target = new URL(targetValue)
  } catch {
    sendJson(res, 400, { message: 'Invalid target url.' })
    return
  }

  const validationError = options.validateTarget(target)
  if (validationError) {
    sendJson(res, validationError.status, { message: validationError.message })
    return
  }

  const headers = new Headers()
  for (const name of options.requestHeaders) {
    const value = req.headers[name]
    if (typeof value === 'string') headers.set(name, value)
  }

  let upstream
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      redirect: 'follow',
    })
  } catch (error) {
    if (isOreateCdnTarget(target)) {
      console.warn('Asset proxy fetch failed for Oreate CDN, retrying with node https fallback:', error?.message || error)
      await proxyRemoteAssetViaNodeRequest(req, res, target, options, true)
      return
    }
    console.error('Asset proxy failed:', error)
    sendJson(res, 502, { message: options.upstreamFailureMessage })
    return
  }

  sendFetchResponse(res, upstream, {
    copyHeaders: options.responseHeaders,
    extraHeaders: [[options.markerHeader, options.markerValue]],
    headOnly: req.method === 'HEAD',
  })
}

function isOreateCdnTarget(target) {
  const hostname = target.hostname.toLowerCase()
  return hostname === 'cdn.oreateai.com' || hostname.endsWith('.oreateai.com')
}

function proxyRemoteAssetViaNodeRequest(req, res, target, options, allowInsecureTls = false) {
  return new Promise((resolve) => {
    const client = target.protocol === 'https:' ? https : http
    const requestOptions = {
      method: req.method || 'GET',
      headers: Object.fromEntries(
        Array.from(options.requestHeaders || [])
          .map((name) => [name, req.headers[name]])
          .filter(([, value]) => typeof value === 'string')
      ),
    }

    if (target.protocol === 'https:' && allowInsecureTls) {
      requestOptions.agent = new https.Agent({ rejectUnauthorized: false })
    }

    const upstreamReq = client.request(target, requestOptions, (upstreamRes) => {
      const responseHeaders = {}
      for (const name of options.responseHeaders || []) {
        const value = upstreamRes.headers[name.toLowerCase()]
        if (value) responseHeaders[name] = Array.isArray(value) ? value.join(', ') : value
      }
      for (const [name, value] of options.extraHeaders || [[options.markerHeader, options.markerValue]]) {
        responseHeaders[name] = value
      }
      if (!responseHeaders['cache-control'] && !responseHeaders['Cache-Control']) {
        responseHeaders['Cache-Control'] = 'public, max-age=3600'
      }
      res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
      if (req.method === 'HEAD') {
        upstreamRes.resume()
        res.end()
        resolve()
        return
      }
      upstreamRes.on('end', resolve)
      upstreamRes.on('error', (error) => {
        console.error('Asset proxy fallback stream failed:', error)
        if (!res.headersSent) sendJson(res, 502, { message: options.upstreamFailureMessage })
        else res.end()
        resolve()
      })
      upstreamRes.pipe(res)
    })

    upstreamReq.on('error', (error) => {
      console.error('Asset proxy fallback failed:', error)
      if (!res.headersSent) sendJson(res, 502, { message: options.upstreamFailureMessage })
      else res.end()
      resolve()
    })
    upstreamReq.setTimeout(30000, () => upstreamReq.destroy(new Error('Asset proxy fallback timeout')))
    upstreamReq.end()
  })
}

function validateImageTarget(target) {
  if (!['http:', 'https:'].includes(target.protocol)) {
    return { status: 400, message: 'Unsupported target protocol.' }
  }

  if (target.username || target.password) {
    return { status: 400, message: 'Target auth info is not allowed.' }
  }

  if (hasBlockedHostname(target.hostname)) {
    return { status: 403, message: 'Target host is not allowed.' }
  }

  return null
}

// Allow-list of third-party music CDNs/gateways that may be relayed through this
// same-origin proxy. Restricted/corporate networks often block these hosts directly,
// so the backend rewrites external play URLs to /_media?url=... and we fetch them here.
// Matching is on the INITIAL target only; fetch(redirect:'follow') handles CDN hops.
const MEDIA_PROXY_ALLOWED_HOSTS = [
  'kuwo.cn',
  'tunefree.sayqz.com',
  'wx.music.tc.qq.com',
  'music.126.net',
]

function validateMediaTarget(target) {
  if (!['http:', 'https:'].includes(target.protocol)) {
    return { status: 400, message: 'Unsupported target protocol.' }
  }

  const hostname = target.hostname.toLowerCase()
  const allowed = MEDIA_PROXY_ALLOWED_HOSTS.some(
    (h) => hostname === h || hostname.endsWith('.' + h),
  )
  if (!allowed) {
    return { status: 403, message: 'Target host is not allowed.' }
  }

  return null
}

// ---------------------------------------------------------------------------
// Media cache
//
// The backend rewrites external play URLs to /_media?url=... because corporate
// networks block the music CDNs directly. Every byte therefore crosses this
// 3 Mbps ECS box. A single song is usually fetched many times (initial play,
// seek/range requests, replay, multiple listeners). We cache the full audio
// body on local disk keyed by the (stable, within-ticket) play URL so repeated
// requests are served locally and never hit the upstream again.
//
// Key: sha256 of the full target URL. The play ticket is part of the URL and is
// stable for its ~300s lifetime; TTL eviction handles the rest.
// ---------------------------------------------------------------------------
const MEDIA_CACHE_DIR = resolve(process.env.MEDIA_CACHE_DIR || join(rootDir, 'data', 'media-cache'))
const MEDIA_CACHE_TTL_MS = positiveInteger(process.env.MEDIA_CACHE_TTL_MS, 6 * 60 * 60 * 1000) // 6h
const MEDIA_CACHE_MAX_BYTES = positiveInteger(process.env.MEDIA_CACHE_MAX_BYTES, 1024 * 1024 * 1024) // 1 GiB
const mediaInflight = new Map() // key -> Promise<cache entry | null>

function mediaCacheEnsureDir() {
  try {
    mkdirSync(MEDIA_CACHE_DIR, { recursive: true })
    return true
  } catch (error) {
    console.error('Media cache init failed:', error?.message || error)
    return false
  }
}

function mediaCacheKey(target) {
  return createHash('sha256').update(target.toString()).digest('hex')
}

function mediaCacheEntryPaths(key) {
  const dir = join(MEDIA_CACHE_DIR, key)
  return { dir, body: join(dir, 'body'), meta: join(dir, 'meta.json') }
}

function mediaCacheLoadMeta(key) {
  const { body, meta } = mediaCacheEntryPaths(key)
  try {
    const raw = JSON.parse(readFileSync(meta, 'utf8'))
    if (!raw || typeof raw.size !== 'number' || raw.size <= 0) return null
    if (Date.now() - Number(raw.createdAt || 0) > MEDIA_CACHE_TTL_MS) return null
    if (!existsSync(body) || statSync(body).size !== raw.size) return null
    return raw
  } catch {
    return null
  }
}

function mediaCacheSaveMeta(key, meta) {
  const { dir, meta: metaPath } = mediaCacheEntryPaths(key)
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(metaPath + '.tmp', JSON.stringify(meta))
    renameSync(metaPath + '.tmp', metaPath)
  } catch (error) {
    console.warn('Media cache meta write failed:', error?.message || error)
  }
}

// Remove expired / oversized entries. Called at startup and after each write.
function mediaCacheSweep() {
  try {
    if (!existsSync(MEDIA_CACHE_DIR)) return
    const now = Date.now()
    const entries = []
    let total = 0
    for (const name of readdirSync(MEDIA_CACHE_DIR)) {
      const { dir, meta, body } = mediaCacheEntryPaths(name)
      try {
        if (statSync(dir).isDirectory() && existsSync(meta) && existsSync(body)) {
          const raw = JSON.parse(readFileSync(meta, 'utf8'))
          const size = Number(raw.size) || 0
          const createdAt = Number(raw.createdAt) || 0
          const lastAccess = Number(raw.lastAccess || createdAt)
          entries.push({ name, dir, size, createdAt, lastAccess })
          total += size
        }
      } catch {
        // Ignore malformed / partially written entries.
      }
    }

    for (const entry of entries) {
      if (now - entry.createdAt > MEDIA_CACHE_TTL_MS) {
        try { rmSync(entry.dir, { recursive: true, force: true }) } catch {}
        total -= entry.size
      }
    }

    if (total > MEDIA_CACHE_MAX_BYTES) {
      entries.sort((a, b) => a.lastAccess - b.lastAccess)
      for (const entry of entries) {
        if (total <= MEDIA_CACHE_MAX_BYTES) break
        try { rmSync(entry.dir, { recursive: true, force: true }) } catch {}
        total -= entry.size
      }
    }
  } catch (error) {
    console.warn('Media cache sweep failed:', error?.message || error)
  }
}

function parseRangeHeader(value, total) {
  if (!value || typeof value !== 'string') return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim())
  if (!match) return null
  let start
  let end
  if (match[1] === '') {
    // suffix range: bytes=-500
    const suffix = Number(match[2])
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, total - suffix)
    end = total - 1
  } else {
    start = Number(match[1])
    end = match[2] === '' ? total - 1 : Number(match[2])
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) return null
  end = Math.min(end, total - 1)
  return { start, end }
}

function buildMediaHeaders(meta, range, markerValue) {
  const total = meta.size
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type': meta.contentType || 'application/octet-stream',
    'Cache-Control': 'public, max-age=3600',
  }
  if (meta.etag) headers.ETag = meta.etag
  if (meta.lastModified) headers['Last-Modified'] = meta.lastModified
  if (meta.disposition) headers['Content-Disposition'] = meta.disposition
  headers['X-Media-Proxy'] = markerValue === undefined ? 'ecs' : markerValue
  if (range) {
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${total}`
    headers['Content-Length'] = range.end - range.start + 1
  } else {
    headers['Content-Length'] = total
  }
  return headers
}

function serveCacheFile(req, res, key, meta, markerValue) {
  const { body } = mediaCacheEntryPaths(key)
  const range = parseRangeHeader(req.headers['range'], meta.size)
  const status = range ? 206 : 200
  const headers = buildMediaHeaders(meta, range, markerValue)
  headers['X-Media-Cache'] = 'HIT'
  res.writeHead(status, headers)

  // Touch lastAccess for LRU (best-effort, throttled by low write frequency).
  try {
    meta.lastAccess = Date.now()
    mediaCacheSaveMeta(key, meta)
  } catch {}

  if (req.method === 'HEAD') {
    res.end()
    return
  }

  const streamOptions = range ? { start: range.start, end: range.end } : {}
  const stream = createReadStream(body, streamOptions)
  stream.on('error', (error) => {
    console.error('Media cache read failed:', error?.message || error)
    if (!res.writableEnded) res.destroy(error)
  })
  stream.pipe(res)
}

async function handleCachedMediaProxy(req, res, incomingUrl) {
  if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
    sendJson(res, 405, { message: 'Method not allowed.' })
    return
  }

  const targetValue = incomingUrl.searchParams.get('url')?.trim()
  if (!targetValue) {
    sendJson(res, 400, { message: 'Missing `url` query parameter.' })
    return
  }

  let target
  try {
    target = new URL(targetValue)
  } catch {
    sendJson(res, 400, { message: 'Invalid target url.' })
    return
  }

  const validationError = validateMediaTarget(target)
  if (validationError) {
    sendJson(res, validationError.status, { message: validationError.message })
    return
  }

  const key = mediaCacheKey(target)

  // Cache hit.
  const cached = mediaCacheLoadMeta(key)
  if (cached) {
    serveCacheFile(req, res, key, cached, 'ecs')
    return
  }

  // Deduplicate concurrent misses for the same URL.
  const existing = mediaInflight.get(key)
  if (existing) {
    try {
      await existing
    } catch {}
    const metaAfter = mediaCacheLoadMeta(key)
    if (metaAfter) {
      serveCacheFile(req, res, key, metaAfter, 'ecs')
      return
    }
    // In-flight failed; fall through and try our own fetch.
  }

  const fetchTask = (async () => {
    // Request the FULL body (no Range) so the cache is reusable for any seek.
    // tunefree/tc.qq/NetEase gateways all accept a plain GET.
    const headers = new Headers()
    const accept = req.headers['accept']
    if (typeof accept === 'string') headers.set('accept', accept)

    let upstream
    try {
      upstream = await fetch(target, { method: 'GET', headers, redirect: 'follow' })
    } catch (error) {
      console.error('Media cache upstream fetch failed:', error?.message || error)
      return null
    }

    if (!upstream.ok && upstream.status !== 206) {
      // Upstream rejected: transparently relay its status to the client.
      if (!res.headersSent) {
        res.writeHead(upstream.status, {
          'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
          'X-Media-Proxy': 'ecs',
          'X-Media-Cache': 'MISS',
        })
      }
      res.end()
      return null
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream'
    const etag = upstream.headers.get('etag') || ''
    const lastModified = upstream.headers.get('last-modified') || ''
    const disposition = upstream.headers.get('content-disposition') || ''
    const contentRange = upstream.headers.get('content-range') || ''
    // Full body expected; if upstream forced a partial 206, we can't cache it.
    const contentLength = Number(upstream.headers.get('content-length') || 0)
    const forcedPartial = upstream.status === 206 && /(?:^|\s)\d+\s*-\s*\d+\s*\//.test(contentRange) && !/^\s*bytes\s+0\s*-/.test(contentRange)

    if (!upstream.body || forcedPartial || contentLength <= 0) {
      // Fallback: transparent stream (no cache), preserving client Range.
      const rangeHeaders = new Headers()
      for (const name of mediaRequestHeaders) {
        const value = req.headers[name]
        if (typeof value === 'string') rangeHeaders.set(name, value)
      }
      let passthrough
      try {
        passthrough = await fetch(target, { method: req.method, headers: rangeHeaders, redirect: 'follow' })
      } catch (error) {
        console.error('Media passthrough failed:', error?.message || error)
        if (!res.headersSent) sendJson(res, 502, { message: 'Failed to fetch upstream media.' })
        return null
      }
      await sendFetchResponse(res, passthrough, {
        copyHeaders: mediaResponseHeaders,
        extraHeaders: [['X-Media-Proxy', 'ecs'], ['X-Media-Cache', 'MISS']],
        headOnly: req.method === 'HEAD',
      })
      return null
    }

    const total = contentLength
    const canCache = mediaCacheEnsureDir()
    const { dir, body } = mediaCacheEntryPaths(key)
    // The entry directory must exist before createWriteStream, otherwise the
    // stream fails with ENOENT and the commit silently loses the cache.
    if (canCache) {
      try { mkdirSync(dir, { recursive: true }) } catch {}
    }
    const tmpBody = body + '.tmp-' + process.pid + '-' + Date.now()
    const clientRange = parseRangeHeader(req.headers['range'], total)
    const responseHeaders = buildMediaHeaders(
      { size: total, contentType, etag, lastModified, disposition },
      clientRange,
      'ecs',
    )
    responseHeaders['X-Media-Cache'] = 'MISS'
    res.writeHead(clientRange ? 206 : 200, responseHeaders)

    let written = 0
    let streamError = null
    const writer = canCache ? createWriteStream(tmpBody) : null
    if (writer) {
      writer.on('error', (error) => {
        streamError = error
        console.warn('Media cache write failed:', error?.message || error)
      })
    }

    try {
      for await (const chunk of upstream.body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        written += buf.length

        if (writer) writer.write(buf)

        if (req.method !== 'HEAD' && clientRange) {
          const chunkStart = written - buf.length
          const sliceStart = Math.max(clientRange.start, chunkStart)
          const sliceEnd = Math.min(clientRange.end, written - 1)
          if (sliceStart <= sliceEnd && !res.destroyed) {
            res.write(buf.subarray(sliceStart - chunkStart, sliceEnd - chunkStart + 1))
          }
        } else if (req.method !== 'HEAD' && !clientRange && !res.destroyed) {
          res.write(buf)
        }
      }
      if (writer) {
        await new Promise((resolve) => {
          writer.end(() => resolve())
        })
      }
    } catch (error) {
      streamError = error
      console.error('Media cache stream failed:', error?.message || error)
    }

    // Commit the cache BEFORE ending the response. Bytes were already streamed
    // to the client during the loop, so first-play latency is unaffected; but
    // committing first guarantees an immediate follow-up Range request (e.g.
    // a browser seek) finds the entry instead of racing a second upstream fetch.
    if (canCache && !streamError && written === total && written > 0) {
      try {
        mkdirSync(dir, { recursive: true })
        renameSync(tmpBody, body)
        mediaCacheSaveMeta(key, {
          size: written,
          contentType,
          etag,
          lastModified,
          disposition,
          createdAt: Date.now(),
          lastAccess: Date.now(),
        })
        mediaCacheSweep()
      } catch (error) {
        console.warn('Media cache commit failed:', error?.message || error)
        try { unlinkSync(tmpBody) } catch {}
      }
    } else if (canCache) {
      try { unlinkSync(tmpBody) } catch {}
    }

    if (!res.writableEnded && !res.destroyed) res.end()

    return null
  })()

  mediaInflight.set(key, fetchTask)
  try {
    await fetchTask
  } finally {
    mediaInflight.delete(key)
  }
}

mediaCacheEnsureDir()
mediaCacheSweep()

function isIpv4(hostname) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)
}

function parseIpv4(hostname) {
  if (!isIpv4(hostname)) return null
  const parts = hostname.split('.').map((part) => Number(part))
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return parts
}

function isBlockedIpv4(parts) {
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a >= 224) return true
  return false
}

function hasBlockedHostname(hostname) {
  const lower = hostname.toLowerCase()
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower === '0.0.0.0'
  ) {
    return true
  }

  if (lower.startsWith('[') && lower.endsWith(']')) return true

  const ipv4 = parseIpv4(lower)
  return ipv4 ? isBlockedIpv4(ipv4) : false
}

async function serveStatic(req, res, requestUrl) {
  if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
    sendJson(res, 405, { message: 'Method not allowed.' })
    return
  }

  const pathname = decodePathname(requestUrl.pathname)
  if (!pathname) {
    sendJson(res, 400, { message: 'Invalid path.' })
    return
  }

  const filePath = resolveFilePath(pathname)
  const candidate = filePath && getExistingFile(filePath)

  // SPA 路由回退：没有对应的真实文件、或解析到的就是 index.html（含首页 "/")时，
  // 返回带逐路由 meta 的 index.html，让爬虫无需执行 JS 即可读到正确的
  // title/description/canonical。真实静态资源（js/css/图片等）走原样直发。
  const servesIndexHtml =
    !candidate || normalize(candidate) === normalize(join(distDir, 'index.html'))
  if (servesIndexHtml) {
    const indexPath = join(distDir, 'index.html')
    if (!existsSync(indexPath)) {
      sendJson(res, 404, { message: 'Not found.' })
      return
    }
    const html = await renderIndexHtml(pathname)
    const body = Buffer.from(html, 'utf8')
    res.writeHead(200, {
      'Content-Length': String(body.byteLength),
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
    return
  }

  const finalPath = candidate

  if (!isInsideDist(finalPath) || !existsSync(finalPath)) {
    sendJson(res, 404, { message: 'Not found.' })
    return
  }

  const stat = statSync(finalPath)
  const ext = extname(finalPath).toLowerCase()
  const headers = {
    'Content-Length': String(stat.size),
    'Content-Type': contentTypes.get(ext) || 'application/octet-stream',
    'Cache-Control': cacheControlFor(finalPath),
  }

  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }

  createReadStream(finalPath).pipe(res)
}

function decodePathname(pathname) {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return null
  }
}

function resolveFilePath(pathname) {
  const withoutLeadingSlash = pathname.replace(/^\/+/, '')
  const normalized = normalize(withoutLeadingSlash)
  const filePath = resolve(distDir, normalized)
  return isInsideDist(filePath) ? filePath : null
}

function getExistingFile(filePath) {
  if (!existsSync(filePath)) return null
  const stat = statSync(filePath)
  if (stat.isFile()) return filePath

  const indexPath = join(filePath, 'index.html')
  if (stat.isDirectory() && existsSync(indexPath) && statSync(indexPath).isFile()) {
    return indexPath
  }

  return null
}

function isInsideDist(filePath) {
  const relative = normalize(filePath).slice(distDir.length)
  return filePath === distDir || relative.startsWith(sep) || relative === ''
}

function cacheControlFor(filePath) {
  const normalizedPath = filePath.replace(/\\/g, '/')
  if (normalizedPath.includes('/assets/') || normalizedPath.includes('/models/')) {
    return 'public, max-age=31536000, immutable'
  }
  if (normalizedPath.includes('/bank-nav/static/')) {
    return 'public, max-age=604800, stale-while-revalidate=86400'
  }
  return 'no-cache'
}

async function sendFetchResponse(res, upstream, options = {}) {
  const responseHeaders = {}

  if (options.copyHeaders === 'all') {
    upstream.headers.forEach((value, name) => {
      if (!hopByHopHeaders.has(name.toLowerCase())) responseHeaders[name] = value
    })
  } else {
    for (const name of options.copyHeaders || []) {
      const value = upstream.headers.get(name)
      if (value) responseHeaders[name] = value
    }
  }

  for (const [name, value] of options.extraHeaders || []) {
    responseHeaders[name] = value
  }

  res.writeHead(upstream.status, responseHeaders)

  if (options.headOnly || !upstream.body) {
    res.end()
    return
  }

  for await (const chunk of upstream.body) {
    res.write(chunk)
  }
  res.end()
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
    'Content-Type': 'application/json; charset=utf-8',
  })
  res.end(payload)
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    const timeout = setTimeout(() => process.exit(0), 5000); timeout.unref()
    xuecheng.close().finally(() => server.close(() => process.exit(0)))
  })
}
