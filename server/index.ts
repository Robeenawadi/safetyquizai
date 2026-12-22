import 'dotenv/config'
import express from 'express'
import { createServer } from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'
import { authMiddleware, registerAuthRoutes } from './auth.js'
import { listQuizResults, migrate, normalizeAnswers, insertQuizResult, parseStoredAnswers } from './db.js'
import { isValidResultPayload } from './resultValidation.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')

function publicPlatformConfig() {
  return {
    projectId: process.env.MANUS_PROJECT_ID ?? '',
    oauthPortalUrl: process.env.MANUS_OAUTH_PORTAL_URL ?? '',
    apiUrl: process.env.MANUS_API_URL ?? '',
    apiBrowserKey: process.env.MANUS_API_BROWSER_KEY ?? '',
  }
}

async function startServer() {
  const app = express()
  const httpServer = createServer(app)
  app.use(express.json({ limit: '256kb' }))
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
  app.get('/api/platform/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(publicPlatformConfig())
  })
  app.get('/api/platform/config.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.type('application/javascript').send(`window.__MANUS_CONFIG__=${JSON.stringify(publicPlatformConfig()).replace(/</g, '\\u003c')};`)
  })

  await registerAuthRoutes(app)

  app.get('/api/results', authMiddleware(async (session, _req, res) => {
    const rows = await listQuizResults(session.openId)
    res.json({ results: rows.map((row) => ({
      id: row.id,
      examIndex: row.exam_index,
      examTitle: row.exam_title,
      score: row.score,
      correctAnswers: row.correct_answers,
      totalQuestions: row.total_questions,
      answers: parseStoredAnswers(row.answers_json),
      completedAt: row.completed_at,
    })) })
  }))

  app.post('/api/results', authMiddleware(async (session, req, res) => {
    if (!isValidResultPayload(req.body)) {
      res.status(400).json({ error: 'invalid_result' })
      return
    }
    const answers = normalizeAnswers(req.body.answers)
    if (!answers) {
      res.status(400).json({ error: 'invalid_answers' })
      return
    }
    const id = await insertQuizResult({
      userOpenId: session.openId,
      examIndex: req.body.examIndex,
      examTitle: req.body.examTitle.trim(),
      score: req.body.score,
      correctAnswers: req.body.correctAnswers,
      totalQuestions: 50,
      answers,
    })
    res.status(201).json({ ok: true, id })
  }))

  if (process.env.NODE_ENV === 'development') {
    const vite = await createViteServer({
      root: projectRoot,
      server: { middlewareMode: true, hmr: { server: httpServer }, allowedHosts: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
    app.use(async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) return next()
      try {
        const template = await fs.readFile(path.join(projectRoot, 'index.html'), 'utf8')
        const transformed = await vite.transformIndexHtml(req.originalUrl, template)
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed)
      } catch (error) {
        vite.ssrFixStacktrace(error as Error)
        next(error)
      }
    })
  } else {
    const distPath = path.join(projectRoot, 'dist')
    app.use(express.static(distPath))
    app.use((_req, res) => res.sendFile(path.join(distPath, 'index.html')))
  }

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Server]', error instanceof Error ? error.message : 'unknown error')
    if (!res.headersSent) res.status(500).json({ error: 'server_error' })
  })

  if (process.env.DATABASE_URL) {
    await migrate()
    console.log('[Database] migrations ready')
  } else {
    console.warn('[Database] DATABASE_URL is not set; cloud result APIs will be unavailable')
  }

  const port = Number(process.env.PORT || 3000)
  httpServer.listen(port, '0.0.0.0', () => console.log(`SafetyQuiz server listening on ${port}`))
}

startServer().catch((error) => {
  console.error('[Startup]', error instanceof Error ? error.message : error)
  process.exit(1)
})
