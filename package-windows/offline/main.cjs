'use strict'

const { app, BrowserWindow, dialog, Menu, protocol, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const LocalStore = require('./backend.cjs')

const origin = 'inventro://app'
const web = path.join(__dirname, 'web')
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
app.setName('Inventro')
app.setAppUserModelId('Inventro.Desktop')
const dataDirectory = app.commandLine.getSwitchValue('user-data-dir') ||
  path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'InventroDesktop')
fs.mkdirSync(dataDirectory, { recursive: true })
app.setPath('userData', dataDirectory)
app.commandLine.appendSwitch('disable-background-networking')
protocol.registerSchemesAsPrivileged([{
  scheme: 'inventro', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}])

let window, store
const logFile = path.join(dataDirectory, 'startup.log')
function log(message) {
  try { fs.appendFileSync(logFile, new Date().toISOString() + ' ' + String(message).trim() + '\n') } catch {}
}

async function serve(request) {
  const url = new URL(request.url)
  if (url.host !== 'app' || url.username || url.password) return new Response(null, { status: 403 })
  if (url.pathname.startsWith('/api/')) {
    try {
      const result = await store.request({
        path: url.pathname + url.search, method: request.method,
        authorization: request.headers.get('authorization') || '', body: await request.text(),
      })
      return new Response(result.body || null, {
        status: result.status, headers: { 'Content-Type': result.type, 'Cache-Control': 'no-store' },
      })
    } catch (error) {
      log(error.message)
      return Response.json({ error: 'The local store could not complete this request. Reopen Inventro.' }, { status: 503 })
    }
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
  try {
    const name = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.slice(1))
    if (!/^[\w./-]+$/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..')) {
      return new Response(null, { status: 404 })
    }
    const type = types[path.extname(name)]
    if (!type) return new Response(null, { status: 404 })
    const bytes = await fs.promises.readFile(path.join(web, name))
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: { 'Content-Type': type, 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff' },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

async function start() {
  Menu.setApplicationMenu(null)
  const current = session.defaultSession
  current.protocol.handle('inventro', serve)
  current.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  current.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, callback) => callback({ cancel: true }))
  store = new LocalStore(path.join(process.resourcesPath, 'store'), dataDirectory, log)
  await store.ready
  window = new BrowserWindow({
    title: 'Inventro', width: 1160, height: 800, minWidth: 520, minHeight: 420,
    show: false, backgroundColor: '#151827', icon: path.join(__dirname, 'Inventro.ico'),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (!String(event.url || url).startsWith(origin + '/')) event.preventDefault()
  })
  window.once('ready-to-show', () => window.show())
  await window.loadURL(origin + '/#shop')
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => { if (store) store.close() })
  app.whenReady().then(start).catch(error => {
    log(error.stack || error.message)
    dialog.showErrorBox('Inventro', 'The offline store could not start.\n\n' + error.message + '\n\n' + logFile)
    app.quit()
  })
}
