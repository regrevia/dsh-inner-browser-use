# dsh-inner-browser-use

A Chrome that the agent owns, mirrored into the right column of DeepSeek Harness.

The agent opens pages, reads them, clicks, types and scrolls. The browser is a separate
Chrome with its own profile on disk, not the tab the product ships: the column shows a
live picture of that browser, and your own cursor keeps working on the picture.

## Tools

| Tool | What it does |
| --- | --- |
| `browser_open` | Starts the browser (or reuses the running one) and opens an address. `headless: false` shows a real window on the desktop instead. |
| `browser_view` | Returns the address, the title, every control as `1 … 120`, and the visible text. |
| `browser_read` | Reads the page the way a person does: one Markdown block of headings, paragraphs, lists and links, no controls. Far fewer tokens than a snapshot on long pages, and the links stay usable. Give it a `query` and only the sentences that answer it come back: BM25 over Readability-style blocks, then per-sentence scoring with heading, position and link-density priors, idf-weighted coverage, MMR de-duplication and a character budget — 92% fewer tokens on a long page in the bench. A question the page cannot answer returns the nearest passages and says so instead of pasting the page (79% fewer tokens in the bench). When the tab has no answer, the other tabs this chat holds are read in the same call and the answer comes back with the tab it came from — one read instead of switch-and-read-again (90% fewer characters in the bench); `across: false` stays on this tab. |
| `browser_find` | Finds words (or a regex) anywhere on the page: matching controls come back with a clickable number, matching text with its point, each saying whether it is on screen. |
| `browser_extract` | Returns the items a CSS selector matches, one compact line each with its link, instead of the whole page. |
| `browser_click` | Clicks a numbered control, or an `x`/`y` point. `double: true` double-clicks. A cookie banner or modal over the control is cleared first, then the click happens. |
| `browser_type` | Types text into the focused field, or clicks a numbered control first. Chinese goes in as one string. `submit: true` presses Enter. |
| `browser_key` | Presses one key: Enter, Tab, Escape, Backspace, Delete, Insert, arrows, Home, End, PageUp, PageDown, F1-F12, the numeric keypad, letters, digits, punctuation and every shifted symbol, plus ContextMenu, CapsLock, PrintScreen and media keys. `Ctrl`/`Alt`/`Shift`/`Meta`/`Mod` modifiers, chords with `+`, and `Ctrl+C/X/V/A/Z/Y` run the real editing commands. |
| `browser_scroll` | Scrolls the wheel at the centre of the page, or at `x`/`y`. `dy: 600` is about a screen down. |
| `browser_shot` | Saves a full-size PNG into `~/.dsh-inner-browser-use/screenshots` and returns the path. |
| `browser_look` | Looks at a page that draws itself — a game, a canvas, a Flash movie — and returns it as a grid of letters, one per block of screen, the same letter for the same colour: 12×8 costs about 200 characters, so a picture costs no image tokens. A second look reports only the cells that changed. `browser_shot` is still the tool for colour, layout and anything a person should see. |
| `browser_media` | Lists the video and sound the page already fetched, with sizes, the one its own player shows first and marked `main`; `save: <row>`, `save: main` or part of the address keeps one. Ads and beacons stay out unless `all: true`; `watch: false` stops remembering the page. A stream is followed to its pieces and joined, so nothing has to be installed. |
| `browser_login` | Keeps a sign-in by name: `save` stores this window's cookies and each site's local storage, `list` shows what is kept, `use` signs that account back in and reopens the page, `import` takes a sign-in that is already in Chrome, Brave, Edge or Chromium on this Mac and keeps it under a name, `drop` forgets it. Names survive a restart and belong to the browser rather than to one chat, so two accounts on one site are two names. What sits on disk is encrypted, with the key in the system keychain. |
| `browser_state` | Reports whether the browser runs, which profile it uses, its address and title, how many columns are showing it, how much memory it holds right now and when it would close on its own if left alone. |

A site you read twice is remembered by origin in `~/.dsh/inner-browser-use/sites.json` (override with `DSH_INNER_BROWSER_STATE_DIR`). After two reads, a site whose page text or control count is big opens in `browser_view` as a `map:` of what is there, and a site whose articles are long has `browser_read` cut at 3,500 characters with a line saying so. Both come with one sentence naming the measurement, and both yield to an explicit `mode`, `query` or `max_chars` — learning changes the default, not the answer to a direct question. `scripts/check-sites.mjs` is the live proof: three views of a 300-button page and three reads of a 12,000-character document, saying where the cut fell.

`browser_read` on the same page is the words only, in Markdown (measured: 4,520
characters of an about page against 2,987 characters of snapshot — and the
snapshot spends most of its budget on controls; on a long article the gap grows
with the number of controls skipped). `browser_view` answers with one page of text:

```
https://example.com
Example Domain

1 [a] More information
7 [input] Search
```

Numbers stay valid until the next read. Anything that changes the page returns a fresh read.

## The column

The pane is a picture of the browser, sent as JPEG over the session's own stream: quality 72,
every frame, about 82 KB and 25 per second on a page at rest. The page is laid out at the size
of the column, so the picture fills the frame instead of sitting letterboxed inside it.

Two pointers live on that picture:

- **The black arrow** is the agent. It marks where its last click landed, and it moves the
  moment a new one is dispatched, without waiting for the page to repaint.
- **Your cursor** is the real one. Hovering, clicking, the wheel and keystrokes are sent to
  the browser as real mouse and keyboard input, so a site that rejects scripted clicks still
  works. Moving your mouse never moves the black arrow.

The address row above the picture is an address bar: type an address and press Enter, or use
back, forward and reload. The field follows the page except while you are editing it.

Typing arrives two ways: composed text (Chinese, emoji, anything the input method produces)
lands as one insertion, and keys arrive as themselves, so Backspace deletes one character on
the page.

The pane opens only in the session that asked for it. A tool call in another session drives
the same browser without taking the column that someone else is reading.

## Logins

The profile is a directory of its own: `~/.dsh/inner-browser-use/chrome/default`. It sits
outside the product's browser storage, which is created per process and gone on restart, so a
sign-in here is still there the next day.

- **Plugin reload.** A reload adopts the Chrome that is still running, with the page it was on.
- **Harness restart.** The same directory is opened again, so cookies, `localStorage` and
  passwords that Chrome saved all survive.
- **Shutdown.** The browser is asked to close rather than killed, which is when Chrome writes
  the last of its cookies.

## Borrowing the sign-ins of the Chrome already on this Mac

What starts here is the same Google Chrome binary, only with `--user-data-dir` pointed at the
directory above, so cookies are stored and encrypted exactly the way the Chrome you use every
day stores them — a sign-in can simply be carried over: open the site, then one
`browser_login {action:"import", name:"work"}`. The plugin reads Chrome's cookie store from a
copy (the live file is left alone and Chrome does not have to be closed), opens that site's
cookies with the Chrome Safe Storage key from the keychain, and seals them into its own vault;
`use` puts them back and reopens the page, and they survive restarts.

The profile directory is never shared: Chrome holds a single-instance lock on it, so it cannot be
opened while yours is running, and opening it would rewrite your data across extension and
version differences. Only that site's cookies are carried (localStorage too, when `save` takes
the sign-in) — never the whole profile, and never off this machine.

macOS blocks the read: Chrome's profile is protected, so a direct read is `Operation not
permitted`. Turn on **System Settings → Privacy & Security → Full Disk Access** for DSH. Without
it the tool says so instead of failing quietly.

## What it costs

Measured on the same machine, same fixture, same headless Chrome, against four
others: Playwright MCP, Chrome DevTools MCP, Stagehand and browser-use — all on
their model-free paths, since a model call would only measure inference. Idle RSS
**459–552 MB** (1265–1672), idle CPU **0.03–0.47 %** (36–51 %), a wake in
**0.39–0.59 s** instead of a 4.6–5.1 s restart, and the same page read as **2302
characters** instead of 5662–21396. With six tabs open it is **864–922 MB**, about
+2 MB per tab, still four renderer processes and 0.9 % of a core idle (0.24 % once
the pages settle). A tab on a browser that is already up costs a median of
**42–54 ms** end to end; inside `openTab` the tab start itself is **20 ms**
(24–33 ms for browser-use's raw `new_page`). A screenshot takes **51 ms**, the
same 48–71 ms all four pay — the cost is Chrome's own capture — and what comes
back is a path plus 223 characters instead of the 100–383 KB of base64 they
inline. Cold start is the one place we do not lead: **840 ms** (701–936) against
Stagehand 760 and browser-use 713, because both own Chrome in-process.
`npm run bench` and `npm run tabs` reproduce all of it; the five-way tables are in
`docs/BENCH.md` (五家对照).

## When nobody is looking

A browser used every two seconds rests after two minutes; one used every ninety seconds waits
nine. The window is p95 of the person's own last 64 gaps, × 6 for rest and × 2 for a reversible
pause, so it is learned rather than configured. Close the column and the rest is one minute
away; leave it open and the page is frozen instead (DOM, scroll and sign-ins kept, screenshot
stream stopped). A wake is 0.3–1.1 s and lands on the same address. `npm run rest` checks the
whole chain headlessly; `docs/RESOURCES.md` has the memory ladder and how the neighbours do it.

Screenshots are the only thing written outside the profile:
`~/.dsh-inner-browser-use/screenshots/`.

## Measured

| | |
| --- | --- |
| Navigate to first frame | ~850 ms, network included |
| Frame | 1440×900 JPEG, ~82 KB |
| Stream | ~25 frames per second |
| Pointer move to arrow | 0.8–7 ms |
| Read, dense page | 444 tokens (1510 chars, 90 controls) |
| Read round trip | 1–4 ms |
| Click round trip | 2 ms |
| Key round trip | 7 ms |
| Key to next frame | 15–18 ms |
| Screenshot | 75 ms, 115 KB |

## Install

```bash
dsh plugin --profile desktop add dsh-inner-browser-use   # desktop app
dsh plugin --profile web add dsh-inner-browser-use       # dsh web
```

In the app: **Plugins → Install from folder**, and pick a clone of this repository.

The plugin appears under **Plugins** as *Background browser*. It needs Google Chrome or
Chromium on the machine; see [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## When it opens

Only when the person asks for it by name: "in the browser", "on the web page",
"open this site", "click it for me". A link on its own is not a request.

- A public article, one link's text, docs, a GitHub repo or PR: read it with
  `web_fetch` or Envoy. No browser, no Chrome process.
- If the page needs a login, is an empty shell to `web_fetch`, or needs a click,
  say why and ask once instead of starting a browser on your own.
- Asked for, it starts without a question and never opens a second, external
  Chrome. The picture stays in this chat's right column and stays open when the
  work is done.

One browser is shared by every chat (see [Sharing](#sharing)), so opening one is
a tab, not a second Chrome.

## Use

1. Open the chat you want the agent to browse for.
2. Ask for something on a page: *"open example.com and tell me the title"*.

The first call starts the browser and puts its mirror in this chat's right column. Nothing
opens before a call: a chat that never asked for a page keeps its column as it was.

## Sharing

Every chat uses the same background Chrome: one process, one tab per chat, and
each tab's address saved so it can be closed and reopened cheaply. Past six
chats the oldest tab nobody is watching is closed (a watched tab — the one on
someone's screen — never is). Tabs an earlier plugin load left behind are closed
on first use: one profile used for weeks otherwise keeps a renderer per chat that
ever opened it. Nothing is launched per chat, and the browser itself is closed 15
minutes after the last mirror is detached.

## Frames, downloads, network

- **Frames are read, including cross-site ones.** Controls inside an iframe are numbered like
  the page's own, whether Chrome shares the page's process or runs the frame apart; a click in
  either lands where the frame actually sits.
- **A download lands on disk.** A click that saves a file writes it into the browser's own
  profile folder, and `browser_downloads` names it, its size and when it arrived.
- **The network is visible.** `browser_network` lists what the page asked for, newest first,
  so a page that fills itself in from an address can be understood without a screenshot.
- **An overlay does not eat the action.** A cookie banner over the button is cleared the way a
  person would clear it, then the click lands — in the same call, and in every step of a
  `browser_do` batch. Anything offering to delete, pay or sign out is reported instead.

## What it does not do

- **It does not touch your Chrome.** The browser runs from a separate profile with no
  connection to the window you are using.
- **The layout viewport is the column, nothing more.** Desktop layout, no mobile emulation, no
touch emulation; a very narrow column is laid out narrow rather than zoomed out.
- **One page at a time.** A link that opens a tab is followed — the mirror lands on the new
  page and the popup closes — so there is never a second page to choose between.

## Compatibility

| | |
| --- | --- |
| Harness | 0.2.0 or newer |
| Chrome | Google Chrome, Chromium or Canary, 112 or newer |
| Runtime | Node 20 or newer |
| License | MIT |

Details in [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md); how the halves connect in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Development

```bash
node --test test/*.test.mjs
```

The server half is zero-dependency ESM, the page half is a client module loaded at runtime.
Neither has a build step.

## Listing

This project authorises [DSH Plugin](https://dsh-plugin.org/) to list this repository and show plugin information there.

## More from the same author

Other DSH plugins published here, each with its install line: <https://regrevia.com/plugins/>

If what you want is the whole seeing-and-acting set at once, one install brings four of them (`envoy-dsh`, `oxrail-dsh`, `dsh-unlag`, `dsh-inner-browser-use`):

```bash
dsh plugin --profile desktop add dsh-regrevia
```

## License

MIT © regrevia
