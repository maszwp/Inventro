'use strict'

// Run against an installation made with Inventro-Setup.exe --silent --test-root <temp folder>.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { chromium } = require('playwright')

const root = path.resolve(process.argv[2] || '')
assert(root.toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase() + path.sep))
const outside = [], errors = []
let browser

async function openShortcut(shortcut, profile) {
  const portFile = path.join(profile, 'DevToolsActivePort')
  await fs.rm(portFile, { force: true })
  const script = [
    "$ErrorActionPreference='Stop'",
    "$flags=@(('--user-data-dir=' + [char]34 + $env:INVENTRO_QA_PROFILE + [char]34),'--remote-debugging-port=0','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>')",
    "Start-Process -FilePath $env:INVENTRO_QA_SHORTCUT -ArgumentList $flags",
  ].join('\n')
  execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
    windowsHide: true, env: { ...process.env, INVENTRO_QA_PROFILE: profile, INVENTRO_QA_SHORTCUT: shortcut },
  })
  for (let attempt = 0; attempt < 160; attempt++) {
    try {
      const port = Number((await fs.readFile(portFile, 'utf8')).split(/\r?\n/)[0])
      if (port) { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port); break }
    } catch {}
    await delay(250)
  }
  assert(browser, 'The installed shortcut did not start its own browser engine.')
  const context = browser.contexts()[0]
  context.on('request', request => { if (/^(https?|wss?):/.test(request.url())) outside.push(request.url()) })
  const page = context.pages().find(tab => tab.url().startsWith('inventro:')) ||
    context.pages()[0] || await context.waitForEvent('page', { timeout: 45000 })
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(20000)
  await page.waitForURL('inventro://app/#shop', { timeout: 45000 })
  await context.setOffline(true)
  await page.reload()
  await page.getByText('Shop by category', { exact: true }).waitFor()
  await page.getByRole('heading', { name: 'New arrivals' }).scrollIntoViewIfNeeded()
  assert.equal(await page.locator('.store-home-category').count(), 6)
  assert.equal(await page.locator('.store-home-products .storecard').count(), 4)
  assert(await page.locator('.store-home-art').evaluate(image => image.complete && image.naturalWidth > 0))
  assert.equal(await page.locator('input[type=url]').count(), 0)
  return page
}

async function closeWindow() {
  if (!browser) return
  const current = browser
  browser = undefined
  if (!current.isConnected()) return
  const closed = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The desktop window did not close.')), 15000)
    current.once('disconnected', () => { clearTimeout(timer); resolve() })
  })
  const session = await current.newBrowserCDPSession()
  void session.send('Browser.close').catch(() => {})
  await closed
}

async function signInAsAdmin(page) {
  await page.getByRole('link', { name: 'Team sign in' }).click()
  assert.equal(await page.locator('input[name=email]').inputValue(), 'admin@store.test')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('link', { name: 'Customer orders' }).click()
}

async function main() {
  const profile = await fs.mkdtemp(path.join(root, 'test-profile-'))
  console.log('Isolated test data:', profile)
  const start = path.join(root, 'Start Menu', 'Inventro', 'Inventro.lnk')
  const desktop = path.join(root, 'Desktop', 'Inventro.lnk')
  let page = await openShortcut(start, profile)
  console.log('PASS Start shortcut, offline home, six categories and four rendered new arrivals')
  const stock = () => page.evaluate(async () => (await (await fetch('/api/products/1')).json()).product.stock_qty)
  const before = await stock()
  await page.locator('.store-home-category').filter({ hasText: 'Phone Cases' }).click()
  await page.getByRole('heading', { name: 'Clear Silicone Case', exact: true }).click()
  await page.getByRole('link', { name: 'Sign in to add to cart' }).click()
  assert.equal(await page.locator('input[name=email]').inputValue(), 'customer@store.test')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Quantity').fill('2')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.getByRole('link', { name: 'View cart' }).click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await page.locator('textarea[name=address]').fill('University test room')
  await page.locator('input[name=phone]').fill('123456789')
  await page.getByRole('button', { name: 'Place order' }).click()
  await page.getByRole('button', { name: 'Simulate successful payment' }).click()
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor()
  const number = await page.locator('.complete h2').innerText()
  assert(number.length > 4)
  assert.equal(await stock(), before - 2)
  await signInAsAdmin(page)
  await page.getByText(number, { exact: true }).first().waitFor()
  console.log('PASS offline customer purchase, payment, admin order', number, before, '->', before - 2)
  await closeWindow()
  page = await openShortcut(desktop, profile)
  assert.equal(await stock(), before - 2)
  await signInAsAdmin(page)
  await page.getByText(number, { exact: true }).first().waitFor()
  for (const section of ['Products', 'Categories', 'Inventory', 'Suppliers', 'Reports']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await page.locator('main h1').first().waitFor()
    if (section === 'Inventory') await page.getByText('Clear Silicone Case', { exact: true }).first().waitFor()
  }
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.locator('input[name=email]').fill('staff@store.test')
  await page.locator('input[name=password]').fill('Staff12345')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('link', { name: 'Order queue', exact: true }).click()
  await page.locator('tr').filter({ hasText: number }).getByRole('button', { name: 'View order' }).click()
  const detail = page.getByRole('dialog')
  await detail.getByRole('button', { name: 'Start preparing' }).click()
  await detail.getByRole('button', { name: 'Mark ready for dispatch' }).waitFor()
  assert((await fs.stat(path.join(profile, 'data', 'store.db'))).size > 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(outside, [])
  console.log('PASS desktop shortcut, cold offline restart, durable order and stock, admin screens, staff fulfilment and zero external requests')
}

const deadline = setTimeout(() => { console.error('Installed app test did not finish.'); process.exit(1) }, 180000)
main().catch(async error => {
  if (browser) {
    const page = browser.contexts()[0]?.pages()[0]
    if (page) console.error('Current view:', page.url(), (await page.locator('body').innerText({timeout:3000}).catch(()=>'')).slice(0,950))
  }
  console.error(error); process.exitCode = 1
}).finally(closeWindow).finally(() => clearTimeout(deadline))
