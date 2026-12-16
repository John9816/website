import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'

const DEV_MEDIA_ALLOWED_HOSTS = [
  'kuwo.cn',
  'tunefree.sayqz.com',
  'wx.music.tc.qq.com',
  'music.126.net',
  '74520.xyz',
]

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

function inferDevMediaContentType(target: URL, upstreamContentType: string | null): string {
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

function devMediaProxyPlugin(extraAllowedHostsRaw?: string): Plugin {
  const allowedHosts = Array.from(
    new Set([
      ...DEV_MEDIA_ALLOWED_HOSTS,
      ...(extraAllowedHostsRaw || '')
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ]),
  )
  const forwardReqHeaders = ['accept', 'if-range', 'range'] as const
  const forwardResHeaders = [
    'accept-ranges',
    'cache-control',
    'content-length',
    'content-range',
    'etag',
    'last-modified',
  ] as const

  return {
    name: 'dev-media-proxy',
    configureServer(server) {
      server.middlewares.use('/_media', async (req, res) => {
        const method = (req.method || 'GET').toUpperCase()
        if (method !== 'GET' && method !== 'HEAD') {
          res.statusCode = 405
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ message: 'Method not allowed.' }))
          return
        }

        const parsed = new URL(req.url || '/', 'http://localhost')
        const targetValue = parsed.searchParams.get('url')?.trim()
        if (!targetValue) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ message: 'Missing `url` query parameter.' }))
          return
        }

        let target: URL
        try {
          target = new URL(targetValue)
        } catch {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ message: 'Invalid target url.' }))
          return
        }

        if (target.protocol !== 'http:' && target.protocol !== 'https:') {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ message: 'Unsupported target protocol.' }))
          return
        }

        const hostname = target.hostname.toLowerCase()
        const allowed = allowedHosts.some((host) => hostname === host || hostname.endsWith('.' + host))
        if (!allowed) {
          res.statusCode = 403
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ message: `Target host is not allowed: ${hostname}` }))
          return
        }

        const controller = new AbortController()
        req.on('close', () => controller.abort())

        const headers = new Headers()
        for (const name of forwardReqHeaders) {
          const val = req.headers[name]
          if (typeof val === 'string' && val) headers.set(name, val)
        }

        let upstream: Response
        try {
          upstream = await fetch(target, {
            method,
            headers,
            redirect: 'follow',
            signal: controller.signal,
          })
        } catch (error) {
          if (controller.signal.aborted || res.destroyed) return
          console.error('[dev-media-proxy] upstream fetch failed:', error)
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ message: 'Failed to fetch upstream media.' }))
          return
        }

        const responseHeaders: Record<string, string> = {
          'Content-Type': inferDevMediaContentType(target, upstream.headers.get('content-type')),
          'X-Media-Proxy': 'vite-dev',
        }
        for (const name of forwardResHeaders) {
          const val = upstream.headers.get(name)
          if (val) responseHeaders[name] = val
        }
        const disposition = upstream.headers.get('content-disposition')
        if (disposition) {
          responseHeaders['Content-Disposition'] = disposition.replace(/^\s*attachment\b/i, 'inline')
        }

        res.writeHead(upstream.status, responseHeaders)
        if (method === 'HEAD' || !upstream.body) {
          res.end()
          return
        }

        try {
          const reader = upstream.body.getReader()
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (res.destroyed || res.writableEnded) {
              await reader.cancel().catch(() => {})
              return
            }
            const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
            if (!res.write(chunk)) {
              await new Promise<void>((resolve) => res.once('drain', resolve))
            }
          }
          if (!res.writableEnded && !res.destroyed) res.end()
        } catch {
          if (!res.writableEnded && !res.destroyed) res.end()
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.VITE_PROXY_TARGET || 'http://localhost:8080'

  return {
    plugins: [
      devMediaProxyPlugin(env.MEDIA_PROXY_ALLOWED_HOSTS),
      react(),
      legacy({
        targets: ['Android >= 5', 'Chrome >= 39', 'iOS >= 10'],
        additionalLegacyPolyfills: [
          'whatwg-fetch',
          'abortcontroller-polyfill/dist/polyfill-patch-fetch',
          'intersection-observer',
        ],
        modernPolyfills: false,
        renderLegacyChunks: true,
      }),
    ],
    build: {
      target: 'es2018',
      cssTarget: 'chrome61',
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/')
            if (!normalizedId.includes('/node_modules/')) return
            if (
              normalizedId.includes('/node_modules/react/') ||
              normalizedId.includes('/node_modules/react-dom/') ||
              normalizedId.includes('/node_modules/react-router-dom/') ||
              normalizedId.includes('/node_modules/@remix-run/router/') ||
              normalizedId.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react'
            }
            // Deliberately do NOT force antd/@ant-design/rc-* into one chunk.
            // Forcing the merge made Rollup hoist *every* antd component used by
            // any route (Table, Form, ColorPicker, Upload, ...) into a single
            // 1.18MB chunk that index.html statically modulepreloads on every
            // page. Measured A/B at 3Mbps cold cache: dropping this rule lets
            // Rollup code-split by actual reference, so heavy components stay in
            // their lazy route chunks; first-screen JS fell ~290KB and LCP
            // improved ~0.75s on both / and /music, with antd theme, locale,
            // cssinjs tokens and message/modal context verified unchanged.
            if (normalizedId.includes('/node_modules/@tiptap/') || normalizedId.includes('/node_modules/prosemirror')) {
              return 'vendor-editor'
            }
            if (
              normalizedId.includes('/node_modules/react-markdown/') ||
              normalizedId.includes('/node_modules/remark-') ||
              normalizedId.includes('/node_modules/rehype-') ||
              normalizedId.includes('/node_modules/unified/') ||
              normalizedId.includes('/node_modules/micromark') ||
              normalizedId.includes('/node_modules/mdast-') ||
              normalizedId.includes('/node_modules/hast-') ||
              normalizedId.includes('/node_modules/unist-') ||
              normalizedId.includes('/node_modules/vfile') ||
              normalizedId.includes('/node_modules/bail/') ||
              normalizedId.includes('/node_modules/ccount/') ||
              normalizedId.includes('/node_modules/character-') ||
              normalizedId.includes('/node_modules/comma-separated-tokens/') ||
              normalizedId.includes('/node_modules/decode-named-character-reference/') ||
              normalizedId.includes('/node_modules/devlop/') ||
              normalizedId.includes('/node_modules/html-url-attributes/') ||
              normalizedId.includes('/node_modules/is-alphabetical/') ||
              normalizedId.includes('/node_modules/is-alphanumerical/') ||
              normalizedId.includes('/node_modules/is-decimal/') ||
              normalizedId.includes('/node_modules/is-hexadecimal/') ||
              normalizedId.includes('/node_modules/markdown-table/') ||
              normalizedId.includes('/node_modules/property-information/') ||
              normalizedId.includes('/node_modules/space-separated-tokens/') ||
              normalizedId.includes('/node_modules/trim-lines/') ||
              normalizedId.includes('/node_modules/trough/') ||
              normalizedId.includes('/node_modules/zwitch/')
            ) {
              return 'vendor-markdown'
            }
          },
        },
      },
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/editor/api': { target: env.VITE_EDITOR_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true },
        '/editor/files': { target: env.VITE_EDITOR_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true },
        '/api': {
          target,
          changeOrigin: true,
          secure: false,
          xfwd: true,
          configure(proxy) {
            proxy.on('proxyReq', (proxyReq, req) => {
              // Strip browser origin metadata in local development so the backend
              // treats proxied requests as same-site requests from the dev server.
              proxyReq.removeHeader('origin')
              proxyReq.removeHeader('referer')

              if (req.headers.host) {
                proxyReq.setHeader('x-forwarded-host', req.headers.host)
              }

              proxyReq.setHeader('x-forwarded-proto', 'http')
            })
          },
        },
      },
    },
  }
})
