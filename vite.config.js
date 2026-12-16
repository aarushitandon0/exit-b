import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import readMapHandler from './api/read-map.js'
import { MAPREAD } from './src/game/constants.js'

/**
 * Mounts api/read-map.js at /api/read-map during `npm run dev`, so local
 * development needs no Vercel CLI. Also copies non-VITE_ variables from .env
 * into process.env on the dev server only — they are never exposed to the
 * client bundle (Vite only inlines VITE_* vars).
 */
function readMapDevApi() {
  return {
    name: 'exit-b-read-map-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '')
      for (const [key, value] of Object.entries(env)) {
        if (key.startsWith('VITE_')) continue
        if (process.env[key] === undefined) process.env[key] = value
      }

      const limit = MAPREAD.image.maxBodyBytes
      server.middlewares.use('/api/read-map', (req, res) => {
        if (req.method !== 'POST') {
          readMapHandler(req, res).catch(() => {
            if (!res.writableEnded) {
              res.statusCode = 500
              res.end(JSON.stringify({ ok: false, error: { code: 'SERVER_ERROR', message: 'Server error.' } }))
            }
          })
          return
        }
        const chunks = []
        let size = 0
        let tooLarge = false
        req.on('data', (chunk) => {
          if (tooLarge) return
          size += chunk.length
          if (size > limit) {
            tooLarge = true
            res.statusCode = 413
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(
              JSON.stringify({
                ok: false,
                error: { code: 'TOO_LARGE', message: 'The photo is too large. Keep the request under about 4 MB.' },
              }),
            )
            return
          }
          chunks.push(chunk)
        })
        req.on('end', () => {
          if (tooLarge) return
          req.body = Buffer.concat(chunks).toString('utf8')
          readMapHandler(req, res).catch(() => {
            if (!res.writableEnded) {
              res.statusCode = 500
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ ok: false, error: { code: 'SERVER_ERROR', message: 'Server error.' } }))
            }
          })
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), readMapDevApi()],
})
