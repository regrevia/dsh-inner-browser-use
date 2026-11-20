import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

/* The state directory is read when the driver module loads, so point it at a
   scratch place before importing: nothing here starts Chrome. */
const dir = mkdtempSync(join(tmpdir(), 'dshib-query-'))
process.env.DSH_INNER_BROWSER_STATE_DIR = dir

const { sidecarTools } = await import('../tools.js')

/** The page the read answers with. @param {any[]} controls - numbered controls. */
const snapOf = (controls) => ({
  url: 'http://x/shop',
  title: 'Shop',
  text: 'The spring catalogue is open from Monday.',
  textChars: 41,
  controls,
  frames: [],
  cursor: '',
  scanned: controls.length,
  bytes: 40,
})

/** A page that answers a read with one snapshot.
 *  @param {any} snap - what the read sees. @returns {any} a page-shaped stub. */
function pageOf(snap) {
  const said = JSON.stringify(snap)
  return {
    url: snap.url,
    title: snap.title,
    wantUrl: snap.url,
    evaluate: async () => said,
    frameList: async () => [],
    send: async () => ({}),
    cdp: { send: async (method) => (method === 'Runtime.evaluate' ? { result: { value: said } } : {}), closed: false },
    crashing: () => false,
    troubleOf: () => '',
  }
}

/** A sidecar over one page that answers every read the same way.
 *  @param {any} snap - what a read returns. */
function rig(snap) {
  const page = pageOf(snap)
  const sidecar = { headless: true, flash: false, ensure: async () => page, holdOf: () => '' }
  Object.defineProperty(sidecar, 'alive', { get: () => true })
  const tools = sidecarTools(sidecar, { last: undefined })
  return { view: tools.find((tool) => tool.name === 'browser_view'), click: tools.find((tool) => tool.name === 'browser_click') }
}

/** A shop page: one cart button, one help link, and six unrelated numbers. */
const SHOP = snapOf([
  { ref: 1, kind: 'button', name: 'Add to cart', tag: 'button', value: '', checked: null, disabled: false, view: true, x: 10, y: 10 },
  { ref: 2, kind: 'link', name: 'Help', tag: 'a', value: '', checked: null, disabled: false, view: true, x: 10, y: 40, href: '/help' },
  ...Array.from({ length: 6 }, (_, at) => ({ ref: at + 3, kind: 'button', name: `Unit ${at + 1}`, tag: 'button', value: '', checked: null, disabled: false, view: true, x: 10, y: 70 + at * 20 })),
])

test('a query lists the controls it matched and says how many it left out', async () => {
  const said = String((await rig(SHOP).view.execute({ query: 'cart' })).text)
  /* The matched control is there with its number, and the ones the query
     never mentioned are not printed line by line. */
  assert.match(said, /^\d+ \[btn\] Add to cart$/m)
  assert.doesNotMatch(said, /^\d+ \[btn\] Unit 1$/m)
  /* The count is above the list, and it says the numbers still work. */
  assert.match(said, /7 controls do not carry the words asked for/)
  assert.match(said, /every one of their numbers still works/)
  /* The words on the page are not a control, so the query does not cost them. */
  assert.match(said, /spring catalogue is open from Monday/)
})

test('a number the query left out still clicks', async () => {
  const one = rig(SHOP)
  const printed = String((await one.view.execute({ query: 'cart' })).text)
  /* Unit 2 is ref 4. The query did not print it, and it still numbers it: the
     filter is in what is printed, never in what is addressable. */
  assert.match(printed, /Add to cart/)
  assert.doesNotMatch(printed, /Unit 2/)
  const said = String((await one.click.execute({ ref: 4 })).text)
  assert.doesNotMatch(said, /nothing numbered 4/)
})

test('no query is no filter', async () => {
  const said = String((await rig(SHOP).view.execute({})).text)
  assert.match(said, /^\d+ \[btn\] Unit 1$/m)
  assert.match(said, /^\d+ \[link\] Help$/m)
  assert.doesNotMatch(said, /do not carry the words asked for/)
})

test('a query the page never answers still leaves a numbered control', async () => {
  const said = String((await rig(SHOP).view.execute({ query: 'wheelbarrow' })).text)
  /* A read that printed no control at all would look like a page with nothing
     on it, and a number is the only handle a write has: the first control
     stays, and the count says the rest are still numbered. */
  assert.match(said, /^1 \[btn\] Add to cart$/m)
  assert.match(said, /7 controls do not carry the words asked for/)
  assert.match(said, /spring catalogue is open from Monday/)
})

test('the read stores every control, not only the ones the query printed', async () => {
  const refs = { last: undefined }
  const snap = SHOP
  const page = pageOf(snap)
  const sidecar = { headless: true, flash: false, ensure: async () => page, holdOf: () => '' }
  Object.defineProperty(sidecar, 'alive', { get: () => true })
  const tools = sidecarTools(sidecar, refs)
  await tools.find((tool) => tool.name === 'browser_view').execute({ query: 'cart' })
  assert.equal(refs.last.controls.length, SHOP.controls.length)
  assert.equal(refs.last.omitted, undefined)
})

/** A sidecar whose page changes between two reads.
 *  @param {any[]} first - the controls of the first read.
 *  @param {any[]} second - the controls of the second read. */
function rigChanging(first, second) {
  const one = snapOf(first)
  const two = snapOf(second)
  const page = pageOf(one)
  const said = { now: one }
  page.cdp.send = async (method) => (method === 'Runtime.evaluate' ? { result: { value: JSON.stringify(said.now) } } : {})
  const sidecar = { headless: true, flash: false, ensure: async () => page, holdOf: () => '' }
  Object.defineProperty(sidecar, 'alive', { get: () => true })
  const tools = sidecarTools(sidecar, { last: undefined })
  return { view: tools.find((tool) => tool.name === 'browser_view'), turn: () => { said.now = two } }
}

test('a changed read says what changed, not what a query left out', async () => {
  const before = [
    { ref: 1, kind: 'button', name: 'Add to cart', tag: 'button', value: '', checked: null, disabled: false, view: true, x: 10, y: 10 },
    { ref: 2, kind: 'link', name: 'Help', tag: 'a', value: '', checked: null, disabled: false, view: true, x: 10, y: 40, href: '/help' },
    ...Array.from({ length: 6 }, (_, at) => ({ ref: at + 3, kind: 'button', name: `Unit ${at + 1}`, tag: 'button', value: '', checked: null, disabled: false, view: true, x: 10, y: 70 + at * 20 })),
  ]
  /* One control the query would have dropped goes away, one stays the same,
     and the matched control is renamed: the diff must report the rename only. */
  const after = [
    { ref: 1, kind: 'button', name: 'Add to basket', tag: 'button', value: '', checked: null, disabled: false, view: true, x: 10, y: 10 },
    { ref: 2, kind: 'link', name: 'Help', tag: 'a', value: '', checked: null, disabled: false, view: true, x: 10, y: 40, href: '/help' },
    ...Array.from({ length: 5 }, (_, at) => ({ ref: at + 3, kind: 'button', name: `Unit ${at + 1}`, tag: 'button', value: '', checked: null, disabled: false, view: true, x: 10, y: 70 + at * 20 })),
  ]
  const rigged = rigChanging(before, after)
  await rigged.view.execute({ query: 'cart' })
  /* The page changes only once the first read is done, so the diff has a real
     before and a real after to compare. */
  rigged.turn()
  const said = String((await rigged.view.execute({ query: 'cart', changed_only: true })).text)
  /* The rename is a change, and the control that really left the page is a
     removal. The five that stayed are neither, so a diff taken against what
     the query printed would have invented five removals here. */
  assert.match(said, /^~ 1 Add to basket$/m)
  assert.match(said, /^- 8 Unit 6$/m)
  assert.doesNotMatch(said, /Unit 1\b/)
  assert.doesNotMatch(said, /do not carry the words asked for/)
})
