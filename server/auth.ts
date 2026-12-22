import { parseCookie, stringifySetCookie } from 'cookie'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { SignJWT, jwtVerify } from 'jose'
import { findUser, upsertUser } from './db.js'

export const COOKIE_NAME = 'webdev_app_session'
const OAUTH_STATE_COOKIE = '__Host-oauth_state'
const ONE_YEAR_MS = 1000 * 60 * 60 * 24 * 365

type Session = { openId: string; appId: string; name: string }
type OAuthUser = { openId: string; name?: string | null; email?: string | null; loginMethod?: string | null }

type OAuthState = { redirectUri: string; nonce: string }

function env(name: string): string {
  return process.env[name] ?? ''
}

function sessionSecret(): Uint8Array {
  const secret = env('MANUS_JWT_SECRET')
  if (!secret) throw new Error('MANUS_JWT_SECRET is not configured')
  return new TextEncoder().encode(secret)
}

function encodeState(state: OAuthState): string {
  return Buffer.from(JSON.stringify(state), 'utf8').toString('base64url')
}

function decodeState(raw: string): OAuthState | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<OAuthState>
    if (typeof parsed.redirectUri === 'string' && typeof parsed.nonce === 'string') return parsed as OAuthState
  } catch {
    // Invalid state is rejected by the nonce check below.
  }
  return null
}

function publicOrigin(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim()
  const host = (forwarded || req.headers.host || '').trim()
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  return `${isLocal ? 'http' : 'https'}://${host}`
}

function isPublicRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim()
  const host = (forwarded || req.headers.host || '').trim()
  return !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
}

function stateCookieName(req: Request): string {
  return isPublicRequest(req) ? OAUTH_STATE_COOKIE : 'oauth_state'
}

function oauthApi(path: string): string {
  return `${env('MANUS_OAUTH_API_URL').replace(/\/+$/, '')}${path}`
}

async function oauthPost<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(oauthApi(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`OAuth request failed with HTTP ${response.status}`)
  return response.json() as Promise<T>
}

function setCookie(res: Response, name: string, value: string, maxAge: number, httpOnly: boolean, req?: Request): void {
  const secure = req ? isPublicRequest(req) : true
  res.setHeader('Set-Cookie', stringifySetCookie({ name, value,
    httpOnly,
    maxAge: Math.floor(maxAge / 1000),
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  }))
}

function clearCookie(res: Response, name: string, req?: Request): void {
  const secure = req ? isPublicRequest(req) : true
  res.setHeader('Set-Cookie', stringifySetCookie({ name, value: '',
    expires: new Date(0),
    httpOnly: name === COOKIE_NAME,
    maxAge: 0,
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  }))
}

async function createSessionToken(openId: string, name: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({ openId, appId: env('MANUS_PROJECT_ID'), name })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(now)
    .setExpirationTime(now + Math.floor(ONE_YEAR_MS / 1000))
    .sign(sessionSecret())
}

async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ['HS256'] })
    const { openId, appId, name } = payload as Record<string, unknown>
    if (typeof openId !== 'string' || !openId || appId !== env('MANUS_PROJECT_ID') || typeof name !== 'string') return null
    return { openId, appId: String(appId), name }
  } catch {
    return null
  }
}

export async function getSession(req: Request): Promise<Session | null> {
  const cookies = parseCookie(req.headers.cookie ?? '')
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice('Bearer '.length)
    : undefined
  return verifySession(cookies[COOKIE_NAME] ?? bearer)
}

export async function requireSession(req: Request, res: Response): Promise<Session | null> {
  const session = await getSession(req)
  if (!session) {
    res.status(401).json({ error: 'login_required' })
    return null
  }
  return session
}

export async function registerAuthRoutes(app: import('express').Express): Promise<void> {
  app.get('/api/auth/me', async (req, res) => {
    const session = await getSession(req)
    if (!session) {
      res.json({ user: null })
      return
    }
    try {
      const user = await findUser(session.openId)
      res.json({ user: {
        openId: session.openId,
        name: user?.name ?? session.name,
        email: user?.email ?? null,
      } })
    } catch {
      res.json({ user: { openId: session.openId, name: session.name, email: null } })
    }
  })

  app.post('/api/auth/logout', (req, res) => {
    clearCookie(res, COOKIE_NAME, req)
    res.json({ ok: true })
  })

  app.get('/api/oauth/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : ''
    const rawState = typeof req.query.state === 'string' ? req.query.state : ''
    const state = decodeState(rawState)
    const incomingError = typeof req.query.error === 'string' ? req.query.error : ''
    const cookies = parseCookie(req.headers.cookie ?? '')
    const callbackStateCookie = stateCookieName(req)
    const expectedNonce = cookies[callbackStateCookie]
    const fail = (reason: string) => res.redirect(302, `/?login_error=${encodeURIComponent(reason)}`)

    if (incomingError && !code) {
      clearCookie(res, callbackStateCookie, req)
      fail(incomingError === 'access_denied' ? 'access_denied' : 'server_error')
      return
    }
    if (!code || !state || !expectedNonce || state.nonce !== expectedNonce) {
      clearCookie(res, callbackStateCookie, req)
      fail('server_error')
      return
    }

    try {
      const token = await oauthPost<{ accessToken: string }>(
        '/webdev.v1.WebDevAuthPublicService/ExchangeToken',
        { clientId: env('MANUS_PROJECT_ID'), grantType: 'authorization_code', code, redirectUri: state.redirectUri },
      )
      const user = await oauthPost<OAuthUser>(
        '/webdev.v1.WebDevAuthPublicService/GetUserInfo',
        { accessToken: token.accessToken },
      )
      if (!user.openId) throw new Error('OAuth user identity missing')
      await upsertUser(user)
      const sessionToken = await createSessionToken(user.openId, user.name ?? '')
      clearCookie(res, callbackStateCookie, req)
      setCookie(res, COOKIE_NAME, sessionToken, ONE_YEAR_MS, true, req)
      res.redirect(302, '/')
    } catch (error) {
      console.error('[OAuth] callback failed:', error instanceof Error ? error.message : 'unknown error')
      clearCookie(res, callbackStateCookie, req)
      fail('server_error')
    }
  })
}

export function authMiddleware(handler: (session: Session, req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler {
  return async (req, res, next) => {
    const session = await getSession(req)
    if (!session) {
      res.status(401).json({ error: 'login_required' })
      return
    }
    try {
      await handler(session, req, res, next)
    } catch (error) {
      next(error)
    }
  }
}

export { clearCookie, OAUTH_STATE_COOKIE, publicOrigin, setCookie }
