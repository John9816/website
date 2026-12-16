const ALLOWED_HOSTS = [
  'kuwo.cn',
  'tunefree.sayqz.com',
  'wx.music.tc.qq.com',
  'music.126.net',
  '74520.xyz',
] as const
const AUDIO_FORMAT_MIME_TYPES: Record<string, string> = {
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  webm: 'audio/webm',
}
const FORWARDED_REQUEST_HEADERS = ['accept', 'if-range', 'range'] as const
const FORWARDED_RESPONSE_HEADERS = [
  'accept-ranges',
  'cache-control',
  'content-disposition',
  'content-length',
  'content-range',
  'content-type',
  'etag',
  'last-modified',
] as const

type PagesContext = {
  request: Request
}

function isAllowedTarget(target: URL) {
  const hostname = target.hostname.toLowerCase()
  return ALLOWED_HOSTS.some((host) => hostname === host || hostname.endsWith('.' + host))
}

function inferContentType(target: URL, upstreamContentType: string | null) {
  const normalized = (upstreamContentType || '').split(';')[0].trim().toLowerCase()
  if (normalized && normalized !== 'application/octet-stream' && normalized !== 'binary/octet-stream') {
    return upstreamContentType!
  }
  const formatParam = (target.searchParams.get('format') || '').trim().toLowerCase()
  if (formatParam && AUDIO_FORMAT_MIME_TYPES[formatParam]) {
    return AUDIO_FORMAT_MIME_TYPES[formatParam]
  }
  const extMatch = /\.([a-z0-9]{2,5})$/i.exec(target.pathname)
  const ext = extMatch ? extMatch[1].toLowerCase() : ''
  if (ext && AUDIO_FORMAT_MIME_TYPES[ext]) {
    return AUDIO_FORMAT_MIME_TYPES[ext]
  }
  return upstreamContentType || 'application/octet-stream'
}

function json(status: number, body: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
}

function buildUpstreamHeaders(request: Request) {
  const headers = new Headers()

  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }

  return headers
}

async function proxy(request: Request, method: 'GET' | 'HEAD') {
  const targetValue = new URL(request.url).searchParams.get('url')?.trim()
  if (!targetValue) {
    return json(400, { message: 'Missing `url` query parameter.' })
  }

  let target: URL
  try {
    target = new URL(targetValue)
  } catch {
    return json(400, { message: 'Invalid target url.' })
  }

  if (!['http:', 'https:'].includes(target.protocol)) {
    return json(400, { message: 'Unsupported target protocol.' })
  }

  if (!isAllowedTarget(target)) {
    return json(403, { message: 'Target host is not allowed.' })
  }

  let upstream: Response
  try {
    upstream = await fetch(target, {
      method,
      headers: buildUpstreamHeaders(request),
      redirect: 'follow',
    })
  } catch {
    return json(502, { message: 'Failed to fetch upstream media.' })
  }

  const headers = new Headers()

  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name)
    if (value) headers.set(name, name === 'content-disposition' ? value.replace(/^\s*attachment\b/i, 'inline') : value)
  }

  headers.set('Content-Type', inferContentType(target, upstream.headers.get('content-type')))
  headers.set('X-Media-Proxy', 'cloudflare-pages')

  return new Response(method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers,
  })
}

export function onRequest({ request }: PagesContext) {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return proxy(request, request.method)
  }

  return json(405, { message: 'Method not allowed.' })
}
