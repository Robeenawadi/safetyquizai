import { getStore } from '@netlify/blobs'

const COOKIE_NAME = '__Host-safetyquiz_access'
const DEVICE_COOKIE_NAME = '__Host-safetyquiz_device'
const CLAIMS_STORE_NAME = 'safetyquiz-access-claims-v1'
const encoder = new TextEncoder()
const DAY_MS = 24 * 60 * 60 * 1000
const DEVICE_MAX_AGE = Math.floor((90 * DAY_MS) / 1000)

function env(name) {
  return globalThis.Netlify?.env?.get(name) || ''
}

function bytesToBase64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function textToBase64Url(text) {
  return bytesToBase64Url(encoder.encode(text))
}

function base64UrlToBytes(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index]
  return difference === 0
}

async function digestText(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return bytesToBase64Url(new Uint8Array(digest))
}

async function digestCode(code) {
  return digestText(code)
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))))
}

function readCookie(request, name) {
  const header = request.headers.get('cookie') || ''
  for (const part of header.split(';')) {
    const [key, ...value] = part.trim().split('=')
    if (key === name) return value.join('=')
  }
  return null
}

function readCodes() {
  try {
    const parsed = JSON.parse(env('ACCESS_CODES_JSON'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function newDeviceToken() {
  return crypto.randomUUID()
}

async function deviceBinding(request, deviceToken) {
  const userAgent = request.headers.get('user-agent') || 'unknown'
  return digestText(`${deviceToken}|${userAgent}`)
}

function claimsStore() {
  return getStore(CLAIMS_STORE_NAME)
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`
}

function responseHeaders() {
  return {
    'cache-control': 'no-store, no-cache, must-revalidate',
    'content-type': 'text/html; charset=utf-8',
  }
}

function gatePage(message = '') {
  const escaped = message.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>כניסה לתרגול בטיחות</title>
  <style>
    :root { color-scheme: light; font-family: Arial, sans-serif; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101b2d; color: #101b2d; padding: 24px; }
    main { width: min(100%, 430px); background: #fffdf8; border-radius: 22px; padding: 34px 26px; box-shadow: 0 18px 60px #0005; text-align: center; }
    .mark { width: 58px; height: 58px; margin: 0 auto 18px; border-radius: 50%; display: grid; place-items: center; background: #e9b949; color: #101b2d; font-size: 25px; font-weight: 800; }
    h1 { margin: 0 0 12px; font-size: 27px; }
    p { margin: 0 0 24px; color: #596273; line-height: 1.6; }
    label { display: block; text-align: right; font-weight: 700; margin-bottom: 8px; }
    input { width: 100%; padding: 14px 15px; border: 1px solid #ccd3df; border-radius: 12px; font-size: 18px; letter-spacing: .08em; text-align: center; direction: ltr; }
    button { width: 100%; margin-top: 16px; padding: 14px; border: 0; border-radius: 12px; background: #e9b949; color: #101b2d; font-size: 17px; font-weight: 800; cursor: pointer; }
    .error { margin: 0 0 16px; padding: 10px 12px; border-radius: 10px; background: #ffe4e1; color: #9d241b; font-weight: 700; }
    small { display: block; margin-top: 18px; color: #7a8492; line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <div class="mark">50</div>
    <h1>תרגול בטיחות למנהל עבודה</h1>
    <p>האתר פרטי. הזן את קוד הכניסה האישי שקיבלת כדי להתחיל את התרגול.</p>
    ${escaped ? `<div class="error" role="alert">${escaped}</div>` : ''}
    <form method="post" action="/__access/verify">
      <label for="code">קוד אישי</label>
      <input id="code" name="code" required autocomplete="one-time-code" autofocus>
      <button type="submit">כניסה לתרגול</button>
    </form>
    <small>כל קוד ניתן להפעלה פעם אחת ונקשר למכשיר הראשון. תוקף הקוד: 90 יום.</small>
  </main>
</body>
</html>`
}

function gateResponse(message, deviceToken, status = 401) {
  const headers = responseHeaders()
  headers['set-cookie'] = cookie(DEVICE_COOKIE_NAME, deviceToken, DEVICE_MAX_AGE)
  return new Response(gatePage(message), { status, headers })
}

async function validSession(request, secret, codes, store) {
  const token = readCookie(request, COOKIE_NAME)
  const deviceToken = readCookie(request, DEVICE_COOKIE_NAME)
  if (!token || !deviceToken) return false
  const [payloadPart, signaturePart] = token.split('.')
  if (!payloadPart || !signaturePart) return false
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart)))
    if (!payload.id || !Number.isInteger(payload.exp) || payload.exp <= Date.now()) return false
    const code = codes.find((entry) => entry.id === payload.id)
    if (!code || Number(code.expiresAt) <= Date.now()) return false
    const claim = await store.get(`claim:${payload.id}`, { type: 'json' })
    if (!claim || claim.bindingHash !== await deviceBinding(request, deviceToken)) return false
    const expected = await sign(payloadPart, secret)
    return constantTimeEqual(base64UrlToBytes(signaturePart), base64UrlToBytes(expected))
  } catch {
    return false
  }
}

async function claimCode(store, match, request, deviceToken) {
  const bindingHash = await deviceBinding(request, deviceToken)
  const key = `claim:${match.id}`
  const existing = await store.get(key, { type: 'json' })
  if (existing) return existing.bindingHash === bindingHash
  const result = await store.setJSON(key, {
    bindingHash,
    claimedAt: Date.now(),
    expiresAt: Number(match.expiresAt),
  }, { onlyIfNew: true })
  if (result.modified) return true
  const winner = await store.get(key, { type: 'json' })
  return Boolean(winner && winner.bindingHash === bindingHash)
}

async function verifySubmittedCode(request, secret, codes, store, deviceToken) {
  const form = await request.formData()
  const code = String(form.get('code') || '').trim().toUpperCase()
  if (!code) return { error: 'הקוד שגוי או שפג תוקפו.' }
  const hash = await digestCode(code)
  const match = codes.find((entry) => entry.codeHash === hash && Number(entry.expiresAt) > Date.now())
  if (!match) return { error: 'הקוד שגוי או שפג תוקפו.' }
  const claimed = await claimCode(store, match, request, deviceToken)
  if (!claimed) return { error: 'הקוד כבר הופעל במכשיר אחר.' }
  const payloadPart = textToBase64Url(JSON.stringify({ id: match.id, exp: Number(match.expiresAt) }))
  const signature = await sign(payloadPart, secret)
  return {
    token: `${payloadPart}.${signature}`,
    maxAge: Math.max(1, Math.floor((Number(match.expiresAt) - Date.now()) / 1000)),
  }
}

export default async (request, context) => {
  const url = new URL(request.url)
  const secret = env('ACCESS_SIGNING_SECRET')
  const codes = readCodes()
  const deviceToken = readCookie(request, DEVICE_COOKIE_NAME) || newDeviceToken()

  if (url.pathname === '/__access/verify' && request.method === 'POST') {
    if (!secret || codes.length === 0) return gateResponse('מערכת הקודים עדיין לא הוגדרה.', deviceToken, 503)
    try {
      const result = await verifySubmittedCode(request, secret, codes, claimsStore(), deviceToken)
      if (result.error) return gateResponse(result.error, deviceToken, 401)
      const headers = new Headers({
        location: '/',
        'cache-control': 'no-store',
      })
      headers.append('set-cookie', cookie(DEVICE_COOKIE_NAME, deviceToken, DEVICE_MAX_AGE))
      headers.append('set-cookie', cookie(COOKIE_NAME, result.token, result.maxAge))
      return new Response(null, {
        status: 303,
        headers,
      })
    } catch {
      return gateResponse('שירות רישום המכשירים אינו זמין כרגע. נסה שוב מאוחר יותר.', deviceToken, 503)
    }
  }

  if (url.pathname === '/__access/logout') {
    return new Response(null, {
      status: 303,
      headers: {
        location: '/',
        'cache-control': 'no-store',
        'set-cookie': cookie(COOKIE_NAME, '', 0),
      },
    })
  }

  if (!secret || codes.length === 0) return gateResponse('מערכת הקודים עדיין לא הוגדרה.', deviceToken, 503)
  try {
    if (await validSession(request, secret, codes, claimsStore())) return context.next()
  } catch {
    return gateResponse('שירות רישום המכשירים אינו זמין כרגע. נסה שוב מאוחר יותר.', deviceToken, 503)
  }
  return gateResponse('', deviceToken)
}

export const config = { path: '/*', onError: 'fail' }
