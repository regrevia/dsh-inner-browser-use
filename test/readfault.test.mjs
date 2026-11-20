import { test } from 'node:test'
import assert from 'node:assert/strict'

import { readPage, renderPage, article, readArticle, blocks, terms, rank, readRelevant, readTabs, finder, findOnPage, sentences, evidence } from '../read.js'

/** A page whose Runtime.evaluate answers with a thrown page script. */
function throwingPage(description = 'Error: hostile page broke the DOM reader\n    at <anonymous>:1:1') {
  return {
    url: 'https://example.com/hostile',
    title: 'hostile page',
    cdp: { send: async () => ({ result: {}, exceptionDetails: { exception: { description } } }) },
  }
}

test('a page script that throws is reported, not read as empty', async () => {
  const read = await readPage(throwingPage())
  assert.equal(read.controls.length, 0)
  assert.match(String(read.fault), /page's own script failed/)
  assert.match(String(read.fault), /hostile page broke the DOM reader/)
  assert.equal(read.url, 'https://example.com/hostile')
})

test('the fault reaches the rendered read as one line', async () => {
  const read = await readPage(throwingPage())
  const text = renderPage(read, { mode: 'text', maxChars: 1200 })
  assert.match(text, /did not answer when read/)
  assert.match(text, /hostile page broke the DOM reader/)
})

test('a frame that is gone is reported as not answering', async () => {
  const page = {
    url: 'https://example.com/a',
    title: 'a',
    cdp: { send: async () => { throw new Error('Cannot find context with specified id') } },
  }
  const read = await readPage(page)
  assert.match(String(read.fault), /did not answer/)
  assert.match(String(read.fault), /Cannot find context/)
})

test('only the first line of a page error is kept', async () => {
  const read = await readPage(throwingPage('Error: first line\nsecond line\nthird'))
  assert.match(String(read.fault), /first line/)
  assert.doesNotMatch(String(read.fault), /second line/)
})


/** A page that answers the article script with a fixed JSON payload. */
function articlePage(said) {
  return {
    url: 'https://example.com/story',
    title: 'story',
    cdp: { send: async (method, params) => {
      const value = String(params.expression).includes('document.title') ? 'Story' : JSON.stringify(said)
      return { result: { value } }
    } },
  }
}

test('the article script is valid JavaScript even with quotes in the budget', () => {
  for (const budget of [400, 6000, 24000]) {
    assert.doesNotThrow(() => new Function(`return ${article(budget)}`), `budget ${budget}`)
  }
})

test('browser_read says what the page says, in Markdown, and says when it was cut', async () => {
  const said = { text: '## Where\n\nthe words', chars: 18, linkCount: 4, truncated: true }
  const read = await readArticle(articlePage(said), { maxChars: 900 })
  assert.equal(read.url, 'https://example.com/story')
  assert.equal(read.title, 'Story')
  assert.equal(read.text, '## Where\n\nthe words')
  assert.equal(read.truncated, true)
  assert.equal(read.linkCount, 4)
})

test('a page that will not answer is a fault, not an empty page', async () => {
  const read = await readArticle(throwingPage(), { maxChars: 900 })
  assert.equal(read.text, '')
  assert.match(String(read.fault), /hostile page/)
})


test('the finder script is valid JavaScript and quotes its query safely', () => {
  for (const query of ['sign in', "it's", 'a/b\n']) {
    assert.doesNotThrow(() => new Function(`return ${finder(query, false, 8)}`), query)
    assert.doesNotThrow(() => new Function(`return ${finder(query, true, 8)}`), `regex ${query}`)
  }
})

test('finding words returns controls with refs and plain text without one', async () => {
  const said = { matches: [
    { ref: 7, name: 'Sign in', tag: 'a', x: 12, y: 40, view: true },
    { ref: 0, name: 'signed in as a person', tag: 'p', x: 3, y: 500, view: false },
  ] }
  const page = {
    url: 'https://example.com/login',
    title: 'login',
    cdp: { send: async () => ({ result: { value: JSON.stringify(said) } }) },
  }
  const found = await findOnPage(page, 'sign', { limit: 8 })
  assert.deepEqual(found.matches, said.matches)
})

test('a finder that gets no answer is a fault', async () => {
  const found = await findOnPage(throwingPage(), 'sign')
  assert.deepEqual(found.matches, [])
  assert.match(String(found.fault), /hostile page/)
})


test('the block reader script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(`return ${blocks(4000)}`))
})

test('terms keep words and single CJK characters alike', () => {
  assert.deepEqual(terms('Node.js 运行时 LTS'), ['node', 'js', '运', '行', '时', 'lts'])
})

test('ranking puts the passage that answers the query first', () => {
  const blocks = [
    { h: 'Install', t: 'Use the LTS installer for Windows and macOS.', d: 0 },
    { h: 'Menu', t: 'Home Download LTS About', d: 0.9 },
    { h: 'API', t: 'The http module listens on a port.', d: 0 },
  ]
  const ranked = rank(blocks, 'which LTS should I install')
  assert.equal(ranked[0].block.t, 'Use the LTS installer for Windows and macOS.')
  assert.ok(ranked[0].score > ranked[1].score)
})

test('sentences cut Latin and Chinese the same way', () => {
  assert.deepEqual(sentences('One thing happens. Then another thing happens.'), ['One thing happens.', 'Then another thing happens.'])
  assert.deepEqual(sentences('第一句话在这里。第二句话在这里。'), ['第一句话在这里。', '第二句话在这里。'])
  assert.deepEqual(sentences('   '), [])
})

test('a fragment left by an abbreviation stays with its sentence', () => {
  const parts = sentences('Use e.g. this one for the small case. It is enough.')
  assert.equal(parts.length, 2)
  assert.match(parts[0], /e\.g\. this one/)
})

test('evidence keeps the sentence that answers and drops the menu', () => {
  const blocks = [
    { h: 'Meetings', t: 'The team met on Tuesday. The team met on Wednesday.', d: 0 },
    { h: 'Billing', t: 'Refunds are accepted within 30 days of purchase. Anything older is handled by the finance team.', d: 0 },
    { h: 'Menu', t: 'Home Download LTS About', d: 0.9 },
  ]
  const picked = evidence(blocks, 'how long do I have to get a refund', { maxChars: 900 })
  assert.ok(picked.matched >= 1)
  assert.match(picked.rows[0].text, /30 days/)
  assert.ok(picked.rows.every((row) => row.heading !== 'Menu'))
})

test('evidence never spends more characters than it was given', () => {
  const blocks = Array.from({ length: 30 }, (_, i) => ({ h: 'Part', t: `Refund rule number ${i + 1} says the money comes back within 30 days, always.`, d: 0 }))
  const picked = evidence(blocks, 'refund within 30 days', { maxChars: 240 })
  const used = picked.rows.reduce((sum, row) => sum + row.heading.length + row.text.length, 0)
  assert.ok(used <= 240, `used ${used}`)
  assert.ok(picked.rows.length >= 1)
})

test('one block the size of a book still costs only the budget', () => {
  /* Small blocks cannot catch a read that spends the whole passage: the
     arithmetic never has to clamp one. A single enormous paragraph does. */
  const picked = evidence([{ h: 'Refunds', t: `refund ${'x'.repeat(60_000)}`, d: 0, q: 0.5 }], 'refund', { maxChars: 2000 })
  const used = picked.rows.reduce((sum, row) => sum + row.heading.length + row.text.length, 0)
  assert.ok(used <= 2000, `used ${used}`)
  assert.equal(picked.rows.length, 1)
})

test('a heading that is a paragraph is cut to a label, not carried whole', () => {
  /* A heading long enough to fill the read is not a heading: it gets the
     label's allowance, so the passage it names is still paid for. */
  const picked = evidence([{ h: 'H'.repeat(900), t: 'Refunds are accepted within 30 days of purchase.', d: 0, q: 0.9 }], 'refund', { maxChars: 400 })
  assert.equal(picked.rows.length, 1)
  assert.ok(picked.rows[0].heading.length <= 120, `heading ${picked.rows[0].heading.length}`)
  assert.match(picked.rows[0].text, /30 days/)
})

test('a heading that fits the read is still cut to a label', () => {
  /* The heading above is so long that the floor drops it entirely, which would
     pass with no cap at all. This one is short enough to be printed, so the
     only thing that can shorten it is the label allowance itself. */
  const h = `Refund policy ${'and returns '.repeat(30)}`.trim()
  const picked = evidence([{ h, t: 'Refunds are accepted within 30 days of purchase.', d: 0, q: 0.9 }], 'refund', { maxChars: 2000 })
  assert.equal(picked.rows.length, 1)
  assert.ok(picked.rows[0].heading.length <= 120, `heading ${picked.rows[0].heading.length} of ${h.length}`)
  assert.ok(picked.rows[0].heading.length > 0, 'the heading is still printed')
  assert.match(picked.rows[0].text, /30 days/)
})

test('evidence picks sentences that add something, not the same one twice', () => {
  const blocks = [
    { h: 'A', t: 'The refund goes back to the card. The refund goes back to the card in full.', d: 0 },
    { h: 'B', t: 'The refund arrives within 30 days of the request.', d: 0 },
  ]
  const picked = evidence(blocks, 'refund card 30 days', { maxChars: 900 })
  const texts = picked.rows.map((row) => row.text)
  assert.equal(new Set(texts).size, texts.length)
  assert.ok(texts.some((text) => /30 days/.test(text)), texts.join(' | '))
})

test('a query now costs the evidence, not the paragraphs around it', async () => {
  const filler = 'The team met on Tuesday to look at the numbers and agree what to do next. Nothing was decided. '
  const blocks = [
    ...Array.from({ length: 12 }, (_, i) => ({ h: 'Meetings', t: `${i + 1}. ${filler}`, d: 0 })),
    { h: 'Billing', t: 'Refunds are accepted within 30 days of purchase, and the money goes back to the same card.', d: 0 },
  ]
  const page = { url: 'https://example.com/story', title: 'Story', cdp: { send: async () => ({ result: { value: JSON.stringify({ title: 'Story', blocks }) } }) } }
  const whole = await readRelevant(page, 'how long do I have to get a refund', { maxChars: 2000, sentences: false })
  const near = await readRelevant(page, 'how long do I have to get a refund', { maxChars: 2000 })
  assert.match(near.text, /30 days/)
  assert.ok(near.chars < whole.chars, `evidence ${near.chars} vs paragraphs ${whole.chars}`)
  assert.ok(near.chars < whole.chars * 0.6, `expected a real saving, got ${near.chars} of ${whole.chars}`)
})

test('a query reads only the passages, not the page', async () => {
  const said = { title: 'Node', blocks: [
    { h: 'LTS', t: 'Install the LTS release.', d: 0 },
    { h: 'Other', t: 'Unrelated words about sockets.', d: 0 },
  ] }
  const page = { url: 'https://example.com/x', title: 'Node', cdp: { send: async () => ({ result: { value: JSON.stringify(said) } }) } }
  const read = await readRelevant(page, 'LTS install', { maxChars: 900 })
  assert.equal(read.matched, 1)
  assert.match(read.text, /Install the LTS release/)
  assert.equal(read.total, 2)
})

test('a query the page never answers says so instead of inventing text', async () => {
  const said = { title: 'Node', blocks: [{ h: '', t: 'nothing about the question', d: 0 }] }
  const page = { url: 'https://example.com/x', title: 'Node', cdp: { send: async () => ({ result: { value: JSON.stringify(said) } }) } }
  const read = await readRelevant(page, 'quantum chromodynamics', { maxChars: 900 })
  assert.equal(read.text, '')
  assert.equal(read.matched, 0)
  /* A miss still says what the page is about, in a few hundred characters
     rather than a whole page. */
  assert.ok(read.nearby.length >= 1 && read.nearby.length <= 3)
  assert.match(read.nearby[0].text, /nothing about the question/)
  assert.ok(read.nearby.every((row) => row.text.length <= 261))
})

test('a map says what a big page is made of without its words', async () => {
  const page = {
    url: 'https://example.com/big',
    title: 'big page',
    cdp: {
      send: async () => ({
        result: {
          value: JSON.stringify({
            url: 'https://example.com/big',
            title: 'big page',
            text: 'word '.repeat(2000),
            textChars: 10000,
            controls: [
              { ref: 1, kind: 'link', name: 'Docs', href: '/docs', view: true },
              { ref: 2, kind: 'link', name: 'Docs', href: '/more', view: true },
              { ref: 3, kind: 'button', name: 'Install', view: true },
              { ref: 4, kind: 'input', name: 'Search', view: true },
            ],
            scroll: { y: 0, top: true, bottom: false, height: 20000 },
          }),
        },
      }),
    },
  }
  const read = await readPage(page, { mode: 'map', maxChars: 2000 })
  const text = renderPage(read, { mode: 'map', maxChars: 2000 })
  assert.match(text, /map: 4 controls — link×2, btn×1, input×1/)
  assert.match(text, /1 \[link\] Docs/)
  assert.ok(!text.includes('Docs\n2 [link] Docs'), 'a repeated name is listed once on a map')
  assert.match(text, /words: 10000 characters/)
  assert.ok(!text.includes('word word word'), 'the map does not carry the page text')
})

/** A tab whose page-side reader answers with these paragraphs. */
function tabPage(title, bodies) {
  return {
    url: `https://example.com/${title}`,
    title,
    cdp: {
      send: async () => ({
        result: { value: JSON.stringify({ title, blocks: bodies.map((t) => ({ h: '', t, d: 0 })) }) },
      }),
    },
  }
}

const NEWS = 'The city council met on Tuesday. The budget was approved after a long debate. Road repairs start in spring.'
const HELP = 'You have 30 days to ask for a refund. Send the order number to support. Refunds arrive within five working days.'

test('a question is answered from the tab that has it, and the row names the tab', async () => {
  const read = await readTabs([tabPage('news', [NEWS]), tabPage('help', [HELP])], 'how long do I have for a refund', { maxChars: 1200 })
  assert.equal(read.rows.length > 0, true)
  assert.match(read.rows.map((row) => row.text).join(' '), /30 days/)
  const answer = read.rows.find((row) => /30 days/.test(row.text))
  assert.ok(answer !== undefined && answer.tab === 'help')
  assert.equal(read.tabs.length, 2)
  assert.equal(read.nearby.length, 0)
  assert.ok(read.chars <= 1200)
})

test('one tab that will not answer does not lose the answer in the other', async () => {
  const quiet = { url: 'https://example.com/quiet', title: 'quiet', cdp: { send: async () => { throw new Error('no answer from this tab') } } }
  const read = await readTabs([quiet, tabPage('help', [HELP])], 'how long do I have for a refund', { maxChars: 1200 })
  assert.equal(read.tabs.length, 2)
  assert.match(String(read.tabs[0].fault), /no answer from this tab/)
  assert.equal(read.tabs[1].fault, undefined)
  assert.match(read.rows.map((row) => row.text).join(' '), /30 days/)
})

test('when no tab answers, the nearest passage of every tab is offered', async () => {
  const read = await readTabs([tabPage('news', [NEWS]), tabPage('help', [HELP])], 'quantum chromodynamics', { maxChars: 1200 })
  assert.equal(read.rows.length, 0)
  assert.equal(read.nearby.length, 2)
  assert.equal(read.nearby[0].tab, 'news')
  assert.equal(read.nearby[1].tab, 'help')
  assert.equal(read.nearby.every((row) => row.text.length <= 261), true)
})
