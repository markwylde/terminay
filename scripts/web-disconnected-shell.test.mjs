import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const webEntrySource = await readFile(new URL('../src/web/main.tsx', import.meta.url), 'utf8')
const webStyleSource = await readFile(new URL('../src/web/index.css', import.meta.url), 'utf8')

// The disconnected connect-modal shell, its saved-profile list and archived
// profile recovery were removed when the web host adopted canonical pairing and
// device reconnect (de349058b). What remains is the connection state view.
test('server connection loading state is centered and branded', () => {
  assert.match(webEntrySource, /browser-host-shell__connection-state/u)
  assert.match(webEntrySource, /browser-host-shell__connection-logo/u)
  assert.match(webEntrySource, /<TerminayMark className="browser-host-shell__connection-logo" \/>/u)
  assert.match(webEntrySource, /browser-host-shell__loading-dots/u)
  assert.match(webEntrySource, /Array\.from\(\{ length: 5 \}/u)
  assert.match(webEntrySource, /aria-busy=\{phase === 'connecting'\}/u)
  assert.match(webEntrySource, /desktopContext\?\.profile\?\.isLocal === false/u)
  assert.match(webEntrySource, /phase !== 'connecting' \|\| showConnectingMessage/u)
  assert.match(webStyleSource, /\.browser-host-shell__connection-state\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*0;[\s\S]*?place-content:\s*center;/u)
  assert.match(webStyleSource, /#db5757[\s\S]*#c1db57[\s\S]*#57db8c[\s\S]*#578cdb[\s\S]*#c157db/u)
  assert.match(webStyleSource, /@media \(prefers-reduced-motion: reduce\)/u)
})
