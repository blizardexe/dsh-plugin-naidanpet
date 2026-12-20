/**
 * Tiny local preview server for preview.html (no dependencies).
 * Live2D models need HTTP rather than file://; this serves the plugin folder
 * from 127.0.0.1 so the full preview works locally.
 *
 *   npm run preview        -> http://127.0.0.1:8787/preview.html
 *   PORT=9000 npm run preview
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const PORT = Number(process.env.PORT) || 8787
const HOST = '127.0.0.1'
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.wav': 'audio/wav',
}

const server = createServer(async (request, response) => {
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('Method not allowed')
      return
    }
    const url = new URL(request.url, `http://${HOST}:${PORT}`)
    const pathname = url.pathname === '/' ? '/preview.html' : url.pathname
    let relative
    try {
      relative = decodeURIComponent(pathname)
    } catch {
      response.writeHead(400).end('Malformed path')
      return
    }
    if (relative.includes('\0')) {
      response.writeHead(404).end('Not found')
      return
    }
    const file = resolve(ROOT, relative.replace(/^\/+/, ''))
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      response.writeHead(404).end('Not found')
      return
    }
    let data
    try {
      data = await readFile(file)
    } catch (error) {
      const code = error && typeof error === 'object' ? error.code : undefined
      response.writeHead(code === 'ENOENT' || code === 'EISDIR' ? 404 : 500)
      response.end('Not found')
      return
    }
    response.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': data.byteLength,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    })
    response.end(request.method === 'HEAD' ? undefined : data)
  } catch (error) {
    response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('Preview server error')
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Naiwa pet preview: http://${HOST}:${PORT}/preview.html`)
})
