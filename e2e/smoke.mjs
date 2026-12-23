// Drives the built site in a real browser with the real engine. Chess.com is
// replaced with canned answers so the test never depends on its servers.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'

const { chromium } = createRequire(import.meta.url)('playwright')
const path = (name) => fileURLToPath(new URL(name, import.meta.url))
const output = path('./output/')
mkdirSync(output, { recursive: true })
const fixture = readFileSync(path('../tests/fixtures/mixed.pgn'), 'utf8')

const server = await preview({ root: path('..'), preview: { port: 4199, strictPort: true }, logLevel: 'error' })
const browser = await chromium.launch()
const errors = []
const requests = []
let page

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  context.setDefaultTimeout(8_000)
  page = await context.newPage()
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url()
    requests.push(url)
    const headers = { 'access-control-allow-origin': '*' }
    if (url.endsWith('/archives')) {
      const months = ['2026/10', '2026/11'].map((month) => `https://api.chess.com/pub/player/samplehero/games/${month}`)
      return route.fulfill({ json: { archives: months }, headers })
    }
    return route.fulfill({ body: url.includes('2026/11') ? fixture.split('[Event "Broken"]')[0] : '', headers })
  })

  // Import from Chess.com, then again: finished months are not downloaded twice.
  await page.goto('http://localhost:4199/')
  await page.getByLabel('Chess.com username').fill('SampleHero')
  await page.getByRole('button', { name: 'Find games' }).click()
  await page.getByRole('button', { name: 'Download games' }).click()
  await page.getByText('Added 2 new games.').waitFor()
  await page.getByRole('button', { name: 'Download games' }).click()
  await page.getByText('Added 0 new games. 2 months already downloaded.').waitFor()
  assert.equal(requests.filter((url) => url.endsWith('/pgn')).length, 2)

  // Filters follow the player.
  await page.getByLabel('Colour').selectOption('black')
  assert.equal(await page.locator('.games tbody tr').count(), 1)
  await page.getByLabel('Colour').selectOption('')

  // Upload the same games as a file, with two that cannot be read.
  await page.getByLabel(/PGN files/).setInputFiles(path('../tests/fixtures/mixed.pgn'))
  await page.getByText('Added 0 new games. 2 games already in your library. 2 games could not be read.').waitFor()

  // Analyse the sample game with the real engine.
  await page.getByRole('button', { name: 'Add a famous sample game' }).click()
  await page.getByText('Added 1 new game.').waitFor()
  await page.screenshot({ path: `${output}home.png`, fullPage: true })
  await page.getByLabel('Time per position').selectOption('250')
  await page.locator('.games tbody a').first().click()
  await page.getByRole('button', { name: 'Analyse this game' }).click()
  await page.getByText(/Analysed by Stockfish 19 lite/).waitFor({ timeout: 90_000 })
  await page.locator('.chart .main-svg').first().waitFor()
  assert.ok((await page.locator('.turning-points li').count()) > 0)

  // Morphy's queen sacrifice must be shown and must not be called an error.
  await page.getByRole('button', { name: /Qb8\+/ }).click()
  await page.getByText(/Qb8\+ is (Stockfish’s first choice|a sound move)/).waitFor()
  await page.getByLabel('Show').selectOption('both')
  await page.locator('.turning-points button').first().click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${output}report.png`, fullPage: true })

  // Results survive a reload.
  await page.reload()
  await page.getByText(/Analysed by Stockfish 19 lite/).waitFor()

  await page.keyboard.press('End')
  await page.getByText(/17\. Rd8# is checkmate/).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 0, `page is ${overflow}px too wide on a phone`)
  await page.screenshot({ path: `${output}phone.png`, fullPage: true })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${output}dark.png`, fullPage: true })

  assert.deepEqual(errors, [])
  console.log('Browser test passed')
} catch (error) {
  await page?.screenshot({ path: `${output}failure.png` }).catch(() => {})
  console.error('Page errors:', errors)
  throw error
} finally {
  await browser.close()
  await server.close()
}
