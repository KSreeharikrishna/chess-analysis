// Copies the one Stockfish build the site uses out of the npm package, so the
// other builds (up to 94 MB each) never reach the website.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules', 'stockfish')
const to = join(root, 'public', 'engine')

mkdirSync(to, { recursive: true })
for (const name of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(from, 'bin', name), join(to, name))
}
copyFileSync(join(from, 'Copying.txt'), join(to, 'COPYING.txt'))
