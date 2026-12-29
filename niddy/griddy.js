'use strict';
/* =========================================================================
   griddy.js — the griddy engine. Loaded by griddy.html after the markup,
   styled by griddy.css. Sections, top to bottom:

     1. grid geometry           7. keyword effects ($rock, colours, ...)
     2. cell registry           8. persistence ($keep / $beam / $resile)
     3. palette + paint         9. snapshot renderer ($snap / $yank / $share)
     4. grid build              10. restore, input core, pointer, keyboard
     5. PatternEngine           11. copy / clear / load
     6. chore animations        12. demo animations + init

   At the bottom, window.griddy exposes the main entry points for the
   console or future scripts.
   ========================================================================= */

// ================= grid geometry (dynamic) =================
const DEFAULT_COLS = 12, DEFAULT_ROWS = 24;
const MIN_COLS = 1, MAX_COLS = 111, MAX_ROWS = 24;   // hard bounds
let cols  = DEFAULT_COLS;
let rows  = DEFAULT_ROWS;
let total = cols * rows;

const gridsEl  = document.getElementById('grids');
const loader   = document.getElementById('loader');
const paste    = document.getElementById('paste');
const frame    = document.getElementById('frame');
const bgLayer  = document.getElementById('bgLayer');
const fileIn   = document.getElementById('fileIn');
const cap      = document.getElementById('cap');
const panelsEl = document.querySelector('.panels');
let gridEl     = null;                      // the built .grid element

// ================= cell registry =================
let cells = [];
let vals  = [];
let cursorIdx = 0;
let cellBlack = false;                      // $cc: opaque black cell backgrounds behind glyphs

const rowOf = i => Math.floor(i / cols);
const colOf = i => i % cols;

function setVal(i, ch) {
  vals[i] = ch ? ch[0] : '';
  if (cells[i]) {
    cells[i].textContent = vals[i];
    if (cellBlack) cells[i].style.background = vals[i] ? PALETTE.k.hex : '';
  }
}

// re-apply the $cc cell background to every cell (used after $cc/$uncc and rebuilds)
function applyCellBg() {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) cells[i].style.background = (cellBlack && vals[i]) ? PALETTE.k.hex : '';
  }
}

// $cc gap-fill: in each row, paint the background of any run of 2 or fewer
// non-glyph cells that lies between two cells which already have the $cc
// black background. Runs of 3+ are left alone.
function fillBlackGaps() {
    if (!cellBlack) return;
    const blacked = i => !!(cells[i] && cells[i].style.background);
    for (let r = 0; r < rows; r++) {
        const base = r * cols;
        for (let c = 0; c < cols; c++) {
            const i = base + c;
            // only start here: previous cell black, this one not
            if (!blacked(i - 1) || blacked(i)) continue;
            // find the end of the run of non-black cells
            let end = i;
            while (end < base + cols && !blacked(end)) end++;
            // must be bounded on the right by a black cell within the row
            if (end >= base + cols) continue;
            const runLen = end - i;
            if (runLen > 2) continue;
            for (let j = i; j < end; j++) cells[j].style.background = PALETTE.k.hex;
        }
    }
}

function setCursor(i) {
  if (i < 0 || i >= cells.length) return;
  if (cells[cursorIdx]) cells[cursorIdx].classList.remove('cur');
  cursorIdx = i;
  cells[i].classList.add('cur');
  cells[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function engageGrid(i) {
  setCursor(i);
  cap.focus();
}

function resetToOrigin(){ engageGrid(0); }

// wipe every glyph immediately (no animation)
function clearAllGlyphs() {
  for (let i = 0; i < total; i++) {
    if (cells[i]) cells[i].classList.remove('glow');
    setVal(i, '');
  }
}

// ================= palette =================
// single source of truth for colour and its keyword handle (22 entries)
// 'a' = amber (the default glyph colour); aqua now lives on 'q'
const PALETTE = {
  r:{name:'griddy red',   hex:'#7a1a1a'},  u:{name:'soft blue',     hex:'#6b9bb0'},
  g:{name:'griddy green', hex:'#27ae60'},  o:{name:'true orange',   hex:'#ce5c00'},
  p:{name:'purple',       hex:'#6b3488'},  m:{name:'magenta',       hex:'#f70cbc'},
  d:{name:'dark grey',    hex:'#2b2b2b'},  w:{name:'white',         hex:'#F4EEE0'},
  n:{name:'vibe green',   hex:'#587c02'},  y:{name:'youth yellow',  hex:'#f9951b'},
  h:{name:'hot pink',     hex:'#fc5899'},  t:{name:'terra nova',    hex:'#d13000'},
  q:{name:'aqua',         hex:'#00B49B'},  f:{name:'faded purple',  hex:'#8C4C62'},
  c:{name:'cream',        hex:'#e8d8b7'},  b:{name:'brown',         hex:'#6B3E26'},
  s:{name:'strong blue',  hex:'#064F6E'},  l:{name:'lowkey red',    hex:'#C55347'},
  k:{name:'black',        hex:'#000000'},  a:{name:'amber',         hex:'#fca40c'},
  e:{name:'eraser pink',  hex:'#f92f6c'},  v:{name:'velvet brick',  hex:'#9b0039'}
};
const COLOR_KEYS = Object.keys(PALETTE);

// paint state
const PAINT_DEFAULT = { mode: 'default', a: null, b: null };
let paint = { ...PAINT_DEFAULT };

// shadow state: 'default' (dark outline + halo) | 'glow' (deep cream bloom, no outline)
//               | 'bling' (no shadow at all + thin solid amber outline)
let shadowMode = 'default';
function applyShadow() {
  frame.classList.toggle('glowtext',  shadowMode === 'glow');
  frame.classList.toggle('blingtext', shadowMode === 'bling');
}

// background image dimness (0..1) — shared by the CSS var and the canvas renderer
const PEEP_DIM_DEFAULT = 0.37;
let peepDim = PEEP_DIM_DEFAULT;
function applyPeepDim() {
  frame.style.setProperty('--peep-dim', String(peepDim));
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3
    ? h.split('').map(c => c + c).join('')
    : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToCss([r, g, b]) { return `rgb(${r},${g},${b})`; }
function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
}
function gradientRowCss(r, rowsCount, aKey, bKey) {
  const t = rowsCount > 1 ? r / (rowsCount - 1) : 0;
  return rgbToCss(mixRgb(hexToRgb(PALETTE[aKey].hex), hexToRgb(PALETTE[bKey].hex), t));
}

// push the current paint state onto the DOM.
function applyPaint() {
  const root = document.documentElement;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] && cells[i].style.color) cells[i].style.color = '';
  }
  if (paint.mode === 'solid' && PALETTE[paint.a]) {
    root.style.setProperty('--glyph', PALETTE[paint.a].hex);
    return;
  }
  root.style.removeProperty('--glyph');
  if (paint.mode === 'grad' && PALETTE[paint.a] && PALETTE[paint.b]) {
    for (let r = 0; r < rows; r++) {
      const css = gradientRowCss(r, rows, paint.a, paint.b);
      for (let c = 0; c < cols; c++) {
        const cell = cells[r * cols + c];
        if (cell) cell.style.color = css;
      }
    }
    return;
  }
  if (paint.mode === 'alt' && PALETTE[paint.a] && PALETTE[paint.b]) {
    for (let r = 0; r < rows; r++) {
      const css = PALETTE[(r % 2 === 0) ? paint.a : paint.b].hex;
      for (let c = 0; c < cols; c++) {
        const cell = cells[r * cols + c];
        if (cell) cell.style.color = css;
      }
    }
  }
}

// colour for a glyph at cell index i — shared by DOM paint and canvas render
function glyphCssAt(i) {
  if (paint.mode === 'grad' && PALETTE[paint.a] && PALETTE[paint.b]) {
    return gradientRowCss(rowOf(i), rows, paint.a, paint.b);
  }
  if (paint.mode === 'alt' && PALETTE[paint.a] && PALETTE[paint.b]) {
    return PALETTE[(rowOf(i) % 2 === 0) ? paint.a : paint.b].hex;
  }
  if (paint.mode === 'solid' && PALETTE[paint.a]) return PALETTE[paint.a].hex;
  return PALETTE.a.hex;                           // default amber
}

function setSolid(key) {
  if (!PALETTE[key]) return;
  paint = { mode: 'solid', a: key, b: null };
  applyPaint();
}
function setGradient(aKey, bKey) {
  if (!PALETTE[aKey] || !PALETTE[bKey] || aKey === bKey) return;
  paint = { mode: 'grad', a: aKey, b: bKey };
  applyPaint();
}
function setAlternating(aKey, bKey) {
  if (!PALETTE[aKey] || !PALETTE[bKey] || aKey === bKey) return;
  paint = { mode: 'alt', a: aKey, b: bKey };
  applyPaint();
}
function resetPaint() {
  paint = { ...PAINT_DEFAULT };
  applyPaint();
}

// ================= build / rebuild grid =================
function renderGrid({ cols: newCols = cols, rows: newRows = rows, preserve = false } = {}) {
  const oldCols = cols, oldRows = rows, oldVals = vals;

  cols  = Math.max(1, newCols | 0);
  rows  = Math.max(1, newRows | 0);
  total = cols * rows;

  engine.reset();

  gridsEl.innerHTML = '';
  cells = [];
  vals  = new Array(total).fill('');

  gridEl = document.createElement('div');
  gridEl.className = 'grid';
  gridEl.style.gridTemplateColumns = `repeat(${cols}, var(--cell))`;
  for (let i = 0; i < total; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    gridEl.appendChild(cell);
    cells.push(cell);
  }
  gridsEl.appendChild(gridEl);

  if (preserve) {
    const rmax = Math.min(oldRows, rows);
    const cmax = Math.min(oldCols, cols);
    for (let r = 0; r < rmax; r++) {
      for (let c = 0; c < cmax; c++) {
        const v = oldVals[r * oldCols + c];
        if (v) setVal(r * cols + c, v);
      }
    }
  }

  if (cursorIdx < 0 || cursorIdx >= total) cursorIdx = 0;
  if (cells[cursorIdx]) cells[cursorIdx].classList.add('cur');

  syncLayoutVars();
  applyCellBg();
  applyPaint();
  applyPeepDim();
}

function syncLayoutVars() {
  const root = document.documentElement;
  root.style.setProperty('--rows', String(rows));
  root.style.setProperty('--cols', String(cols));
  if (panelsEl) panelsEl.style.width = `calc(var(--cell) * ${Math.min(cols, DEFAULT_COLS)})`;
}

// =====================================================================
// PATTERN-TRIGGER ENGINE — longest-match-wins, armed persistence
// =====================================================================
const mkNode = () => ({ children: new Map(), handler: null });

class PatternEngine {
  constructor(trigger, hooks = {}, reader = null) {
    this.trigger = trigger;
    this.hooks = hooks;
    this.reader = reader;
    this.root = mkNode();
    this.registered = new Map();
    this.maxWordLen = 0;
    this._idle();
  }

  register(word, handler) {
    let n = this.root;
    for (const ch of word) {
      if (!n.children.has(ch)) n.children.set(ch, mkNode());
      n = n.children.get(ch);
    }
    n.handler = handler;
    this.registered.set(word, handler);
    if (word.length > this.maxWordLen) this.maxWordLen = word.length;
  }

  _idle() {
    this.state   = 'idle';
    this.node    = null;
    this.path    = [];
    this.start   = -1;
    this.end     = -1;
    this.expected= -1;
    this.handler = null;
  }

  get isArmed() { return this.state === 'armed'; }

  reset() {
    const wasLive = this.state !== 'idle';
    this._idle();
    if (wasLive && this.hooks.onDisarm) this.hooks.onDisarm();
  }

  feed(index, ch) {
    if (!ch) return this.erase(index);

    if (ch === this.trigger) return this._begin(index);

    if (this.state === 'idle') return;

    if (this.state === 'armed' && index !== this.expected) return;

    if (index !== this.expected) return this._abort();

    const next = this.node.children.get(ch);
    if (!next) return this._abort();

    this.node = next;
    this.path.push(next);
    this.end = index;
    this.expected = index + 1;

    if (next.handler) {
      this.state = 'armed';
      this.handler = next.handler;
      if (this.hooks.onArm) this.hooks.onArm();
    } else {
      this.state = 'matching';
      this.handler = null;
      if (this.hooks.onMatch) this.hooks.onMatch();
    }
  }

  erase(index) {
    if (this.start >= 0 && index >= this.start && index <= this.end) {
      if (index === this.start) { this._abort(); return; }
      const kept = index - this.start - 1;
      this.path.length = kept;
      this.node = kept ? this.path[kept - 1] : this.root;
      this.end = index - 1;
      this.expected = index;
      this.handler = null;
      if (kept > 0 && this.node.handler) {
        this.state = 'armed';
        this.handler = this.node.handler;
        if (this.hooks.onArm) this.hooks.onArm();
      } else {
        this.state = 'matching';
        if (this.hooks.onMatch) this.hooks.onMatch();
      }
      return;
    }
    this.tryResurrect(index);
  }

  tryResurrect(index) {
    if (this.state !== 'idle' || !this.reader || !this.maxWordLen) return;

    let str = '';
    let i = index - 1;
    while (i >= 0 && str.length <= this.maxWordLen) {
      const ch = this.reader(i);
      if (!ch) return;
      str = ch + str;
      if (ch === this.trigger) break;
      i--;
    }
    if (i < 0 || str[0] !== this.trigger) return;

    let n = this.root;
    const p = [];
    for (let k = 1; k < str.length; k++) {
      const nx = n.children.get(str[k]);
      if (!nx) return;
      n = nx; p.push(nx);
    }

    this.start = i;
    this.end = index - 1;
    this.expected = index;
    this.node = n;
    this.path = p;

    if (n.handler) {
      this.state = 'armed';
      this.handler = n.handler;
      if (this.hooks.onArm) this.hooks.onArm();
    } else {
      this.state = 'matching';
      this.handler = null;
      if (this.hooks.onMatch) this.hooks.onMatch();
    }
  }

  _begin(index) {
    this.state = 'matching';
    this.node = this.root;
    this.path = [];
    this.start = index;
    this.end = index;
    this.expected = index + 1;
    this.handler = null;
    if (this.hooks.onMatch) this.hooks.onMatch();
  }

  _abort() {
    const was = this.state;
    this._idle();
    if (was !== 'idle' && this.hooks.onDisarm) this.hooks.onDisarm();
  }

  activate() {
    if (this.state !== 'armed') return false;
    const a = this.start, b = this.end, h = this.handler;
    this._idle();
    if (this.hooks.onDisarm) this.hooks.onDisarm();
    if (this.hooks.consume) this.hooks.consume(a, b);
    h();
    return true;
  }
}

// ================= echo / flourish chores =================
let choreRun = 0;
let choreBusy = false;
let choreTimer = null;

function cancelChore() {
  choreRun++;
  if (choreTimer) { clearTimeout(choreTimer); choreTimer = null; }
  choreBusy = false;
}

function choreSleep(ms, runId) {
  return new Promise(res => {
    choreTimer = setTimeout(() => { choreTimer = null; res(); }, ms);
  }).then(() => runId === choreRun);
}

function glowCell(i) {
  const cell = cells[i];
  if (!cell) return;
  cell.classList.remove('glow');
  void cell.offsetWidth;
  cell.classList.add('glow');
}

// Echo text across cells a..b, hold, then put back whatever was there.
// The restore is essential: an echo that is LONGER than the keyword that
// triggered it (e.g. $# -> "# 12", $#s00 -> "# whatd you say about ma mama?")
// spills onto neighbouring cells, and those must survive intact.
async function echoSpan(a, b, text, { perCell = 60, hold = 300 } = {}) {
  cancelChore();
  const runId = choreRun;
  choreBusy = true;
  const chars = Array.from(text);
  const n = Math.min(chars.length, b - a + 1);

  // snapshot the cells we are about to cover
  const saved = [];
  for (let k = 0; k < n; k++) {
    const i = a + k;
    saved.push((i >= 0 && i < total) ? vals[i] : '');
  }

  for (let k = 0; k < n; k++) {
    const i = a + k;
    if (i < 0 || i >= total) continue;
    setVal(i, chars[k]);
    glowCell(i);
    if (!await choreSleep(perCell, runId)) return;
  }
  if (!await choreSleep(hold, runId)) return;

  for (let k = 0; k < n; k++) {
    const i = a + k;
    if (i < 0 || i >= total) continue;
    setVal(i, saved[k]);            // restore the underlying glyphs
    glowCell(i);
    if (!await choreSleep(perCell, runId)) return;
  }
  choreBusy = false;
}

async function animatePattern(indices, { perCell = 55, hold = 350 } = {}) {
  cancelChore();
  const runId = choreRun;
  choreBusy = true;

  for (const i of indices) {
    if (i < 0 || i >= total) continue;
    setVal(i, engine.trigger);
    glowCell(i);
    if (!await choreSleep(perCell, runId)) return;
  }
  if (!await choreSleep(hold, runId)) return;

  for (const i of indices) {
    if (i < 0 || i >= total) continue;
    setVal(i, '');
    glowCell(i);
    if (!await choreSleep(perCell, runId)) return;
  }
  choreBusy = false;
}

// writes text into consecutive cells starting at `start`, glow per cell,
// and LEAVES the glyphs in place (no clearing phase). Used by $wiki.
// perCell is 7.5ms — six times faster than the original 45ms pass.
async function typeIn(start, text, { perCell = 7.5 } = {}) {
  cancelChore();
  const runId = choreRun;
  choreBusy = true;
  const chars = Array.from(text);
  for (let k = 0; k < chars.length; k++) {
    const i = start + k;
    if (i >= total) break;
    setVal(i, chars[k]);
    glowCell(i);
    if (!await choreSleep(perCell, runId)) return false;
  }
  choreBusy = false;
  return true;
}

// echo function: fills EVERY row of the grid with `text`, per cell,
// leaving the glyphs in place. Returns false if the chore was cancelled.
async function echoRows(text, { perCell = 6 } = {}) {
  cancelChore();
  const runId = choreRun;
  choreBusy = true;
  const chars = Array.from(text);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      setVal(i, c < chars.length ? chars[c] : '');
      glowCell(i);
      if (!await choreSleep(perCell, runId)) return false;
    }
  }
  choreBusy = false;
  return true;
}

// a falling-star asterisk down one column, top row to bottom row.
// Each step lights the next cell and empties the one above it; the last
// asterisk is emptied too, so nothing is left behind.
async function fallStar(col = 7, { step = 45, hold = 220 } = {}) {
  cancelChore();
  const runId = choreRun;
  choreBusy = true;
  if (col >= cols) col = cols - 1;

  for (let r = 0; r < rows; r++) {
    const i = r * cols + col;
    if (i >= total) break;
    if (r > 0) {
      const prev = (r - 1) * cols + col;
      setVal(prev, '');
      glowCell(prev);
    }
    setVal(i, '*');
    glowCell(i);
    if (!await choreSleep(step, runId)) return false;
  }
  if (!await choreSleep(hold, runId)) return false;

  const last = (rows - 1) * cols + col;
  if (last >= 0 && last < total) {
    setVal(last, '');
    glowCell(last);
  }
  choreBusy = false;
  return true;
}

// ================= background image plumbing =================
let imageActive = false;
let bareTimer   = null;
let peepImg     = null;

function setBorder(state) {
  frame.classList.toggle('peeped', imageActive);
  frame.classList.toggle('match', state === 'matching');
  frame.classList.toggle('armed',  state === 'armed');
}

const setImage = url => { bgLayer.style.backgroundImage = url ? `url("${url}")` : ''; };

// ================= engine instance + keyword effects =================
const engine = new PatternEngine('$', {
  onMatch()  { setBorder('matching'); },
  onArm()    { setBorder('armed');    },
  onDisarm() { setBorder(); },
  consume(a, b) {
    for (let i = a; i <= b; i++) setVal(i, '');
    setCursor(a);
  }
}, i => vals[i]);

// ---- keyword descriptions (single source of truth for $help) ----
const KEYWORD_DOCS = [
  ['peep',  'open the system upload prompt; chosen image sits behind the grid (display only), replacing any previous image. grid border turns black'],
  ['yeet',  'discard the image data and return the grid to its usual presentation. grid border returns to default'],
  ['bare',  'momentarily hide the image for 2.5 seconds, letting the dark page background show in the grid. no effect if not peeped'],
  ['dark',  'dim the peeped background image to 11% opacity; no visible effect until an image is loaded'],
  ['dim',   'set the peeped background image to its default 37% opacity'],
  ['soso',  'set the peeped background image to 63% opacity'],
  ['full',  'show the peeped background image at full 100% brightness'],
  ['hide',  'hide grid lines in all modes'],
  ['show',  'show grid lines in all modes'],
  ['glow',  'switch the glyph shadow to a deep cream bloom (#e8d8b7) with no outline, in every mode — lifts dark letters off dark backgrounds'],
  ['wolg',  'restore the default shadow (dark outline + halo, heavier while peeped)'],
  ['bling', 'remove the glyph shadow/bloom entirely and draw a thin solid amber (#fca40c) outline around each glyph, with no blur'],
  ['psych', 'cycle the glyph treatment: default dark outline/halo, then cream bloom, then plain amber outline (same three states as $wolg, $glow and $bling)'],
  ['snap',  'snapshot the current state of the grid and save it as a PNG image file'],
  ['yank',  'snapshot the current state of the grid and copy it to the clipboard as an image (falls back to saving a file)'],
  ['share', 'snapshot the grid and hand it to the native OS share sheet (save to photos, messages, apps); falls back to saving a file where the share sheet is unavailable'],
  ['fits',  'cycle cell size: comfortable, cozy, compact; safe on mobile either way'],
  ['keep',  'save the grid text and shape to this device; restored automatically the next time the page opens'],
  ['beam',  'encode the grid text and shape into the page address as a shareable link; opening the link rebuilds the grid (the image does not travel)'],
  ['resile', 'full reset: wipe every cell, clear saved persistence on this device (localStorage and any beam hash in the address bar), restore default glyph colour, default shadow, grid lines, cell size and image dimness'],
  ['half',  'reduce the grid to 12 rows, discarding rows below 12 (content in the top 12 rows is preserved); echoes #cute where $half was typed (or #nope if the grid already has 12 rows)'],
  ['back',  'restore the 24-row grid from a 12-row one, writing a pattern of $ glyphs into the new rows and then clearing them; no effect if already 24 rows'],
  ['#',     'echo the current column count into the grid as "# N"'],
  ['#aNO',  'add NN columns, NN being any two-digit number 00–99 (e.g. $#a05 adds five), capped at 111 columns; echoes the new column total; $#a00 adds nothing and echoes # no u'],
  ['#sNO',  'subtract NN columns, NN being any two-digit number 00–99 (e.g. $#s12 removes twelve), floored at 1 column; echoes the new column total; $#s00 subtracts nothing and echoes # whatd you say about ma mama?'],
  ['wiki',  'fetch a random Wikipedia article, take a random stretch of its plain text as long as the grid has cells, and write it into the grid one letter at a time; remembers the article URL and copies it to the clipboard'],
  ['link',  'copy the URL of the last $wiki article to the clipboard'],
  ['rock',  'scan the grid for a 5-digit zip code (default 96148), reset to 12x24 if needed, run the Weather Rock asterisk fall, then pull current and next-day conditions for that zip from Zippopotam.us and Open-Meteo and print them row by row, with em-dash bars under the Today and Tomrw headings'],
  ['colors', COLOR_KEYS.map(k => `$${k} = ${PALETTE[k].name}`).join(', ') + ' — set a solid glyph colour'],
  ['zXY',   '$z + two different colour letters (e.g. $zuh) renders a top-to-bottom gradient from the first colour to the second. same-letter pairs are not valid'],
  ['xXY',   '$x + two different colour letters (e.g. $xuh) alternates glyph colour by row: first colour on row 1, second on row 2, and so on down the grid. same-letter pairs are not valid'],
  ['cc',    'set the background of every cell that holds a glyph to opaque black (#000000); glyph colours, shadows and effects are unchanged; additionally fills gaps of ≤2 cells between opaque black background cells'],
  ['uncc',  'remove the $cc black cell backgrounds and return all cells to the default transparent background'],
  ['help',  'copy to the clipboard this list of available keywords and their functions']
];

engine.register('peep', () => {
  frame.classList.remove('bare');
  clearTimeout(bareTimer);
  bareTimer = null;
  fileIn.click();
});
engine.register('yeet', () => {
  imageActive = false;
  peepImg = null;
  setImage('');
  frame.classList.remove('bare');
  clearTimeout(bareTimer);
  bareTimer = null;
  setBorder();
});
engine.register('bare', () => {
  if (!imageActive) return;
  clearTimeout(bareTimer);
  frame.classList.add('bare');
  bareTimer = setTimeout(() => {
    frame.classList.remove('bare');
    bareTimer = null;
  }, 2500);
});

// ---- $dark / $dim / $soso / $full (background image dimness) ----
const PEEP_DIMS = { dark: 0.11, dim: 0.37, soso: 0.63, full: 1.0 };
for (const [word, alpha] of Object.entries(PEEP_DIMS)) {
  engine.register(word, () => { peepDim = alpha; applyPeepDim(); });
}

engine.register('hide', () => { frame.classList.add('nolines'); });
engine.register('show', () => { frame.classList.remove('nolines'); });

// ---- $glow / $wolg / $bling / $psych (glyph treatment) ----
engine.register('glow',  () => { shadowMode = 'glow';    applyShadow(); });
engine.register('wolg',  () => { shadowMode = 'default'; applyShadow(); });
engine.register('bling', () => { shadowMode = 'bling';   applyShadow(); });
const SHADOW_CYCLE = ['default', 'glow', 'bling'];
engine.register('psych', () => {
  const i = SHADOW_CYCLE.indexOf(shadowMode);
  shadowMode = SHADOW_CYCLE[(i + 1) % SHADOW_CYCLE.length];
  applyShadow();
});

// ---- $cc / $uncc (opaque black cell backgrounds behind glyphs + ≤2-cell gaps) ----
engine.register('cc', () => {
    cellBlack = true;
    applyCellBg();      // black under every glyphed cell (existing behaviour)
fillBlackGaps();    // then bridge short gaps between them
});
engine.register('uncc', () => {
    cellBlack = false;
    applyCellBg();
});

// ---- $half / $back ----
const BACK_PATTERN = [
  [14, [9]],
  [15, [1,3,5,6,8,9,10]],
  [16, [1,3,5,8]],
  [17, [1,2,3,5,6,8,9,10]],
  [18, [2,5,10]],
  [19, [2,5,8,10]],
  [20, [2,5,6,8,9,10]],
  [21, [9]]
];

engine.register('half', () => {
  const home = cursorIdx;
  if (rows === 12) {
    echoSpan(home, home + 4, '#nope');
    return;
  }
  renderGrid({ rows: 12, preserve: true });
  setCursor(home);
  echoSpan(home, home + 4, '#cute');
});

engine.register('back', () => {
  if (rows !== 12) return;
  renderGrid({ rows: 24, preserve: true });
  const indices = [];
  for (const [r, colsList] of BACK_PATTERN) {
    for (const c of colsList) {
      if (c < cols) indices.push(r * cols + c);
    }
  }
  animatePattern(indices);
});

// ---- $#aNN / $#sNN (add / subtract columns, NN = 00..99) ----
function setCols(targetCols) {
  const t = Math.min(MAX_COLS, Math.max(MIN_COLS, targetCols | 0));
  if (t === cols) return t;                     // 0 added / 0 removed / already clamped
  const home = cursorIdx;
  renderGrid({ cols: t, preserve: true });
  setCursor(Math.min(home, total - 1));         // keep the cursor index legal after a shrink
  return t;
}

function echoCols(home) {
  const start = Math.min(home, total - 1);
  const msg = `${cols} cols`;
  echoSpan(start, start + msg.length - 1, msg);
}

for (let n = 0; n <= 99; n++) {
  const nn = String(n).padStart(2, '0');
  engine.register('#a' + nn, () => {
    const home = cursorIdx;
    if (n === 0) {
      echoSpan(home, home + '# no u'.length - 1, '# no u');
      return;
    }
    setCols(cols + n);
    echoCols(home);
  });
  engine.register('#s' + nn, () => {
    const home = cursorIdx;
    if (n === 0) {
      echoSpan(home, home + '# whatd you say about ma mama?'.length - 1,
               '# whatd you say about ma mama?');
      return;
    }
    setCols(cols - n);
    echoCols(home);
  });
}

// ---- $# : echo the current column count ----
engine.register('#', () => {
  const start = Math.min(cursorIdx, total - 1);
  const msg = '# ' + cols;
  echoSpan(start, start + msg.length - 1, msg);
});

// ---- $wiki / $link : random Wikipedia plain text into the grid ----
let lastURL = '';

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (err) { return false; }
}

async function fetchRandomWiki() {
  const api = 'https://en.wikipedia.org/w/api.php';
  const r1 = await fetch(`${api}?action=query&list=random&rnnamespace=0&rnlimit=1&format=json&formatversion=2&origin=*`);
  if (!r1.ok) throw new Error('random failed');
  const j1 = await r1.json();
  const pick = j1 && j1.query && j1.query.random && j1.query.random[0];
  if (!pick) throw new Error('no random page');

  const title = pick.title;
  const r2 = await fetch(
    `${api}?action=query&prop=extracts%7Cinfo&inprop=url&explaintext=1` +
    `&titles=${encodeURIComponent(title)}&format=json&formatversion=2&origin=*`);
  if (!r2.ok) throw new Error('extract failed');
  const j2 = await r2.json();
  const page = j2 && j2.query && j2.query.pages && j2.query.pages[0];
  const url = (page && page.fullurl) ||
    ('https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')));
  return { title, text: (page && page.extract) || '', url };
}

engine.register('wiki', async () => {
  const home = Math.min(cursorIdx, total - 1);
  let info;
  try {
    info = await fetchRandomWiki();
  } catch (err) {
    echoSpan(home, home + 4, '#nope');
    return;
  }
  if (info.url) {
    lastURL = info.url;
    copyText(lastURL);
  }
  const clean = info.text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  if (!chars.length) return;

  let chunk;
  if (chars.length <= total) {
    chunk = chars.join('');
  } else {
    const st = Math.floor(Math.random() * (chars.length - total + 1));
    chunk = chars.slice(st, st + total).join('');
  }
  await typeIn(0, chunk);
});

engine.register('link', async () => {
  if (!lastURL) return;
  await copyText(lastURL);
});

// =====================================================================
// $rock — weather for a 5-digit zip found in the grid (default 96148)
// =====================================================================
const ROCK_ZIP_DEFAULT = '96148';

// WMO weather_code -> typical 12-char description
const WEATHER_CODES = {
  0:  'Clear Sky',
  1:  'Mainly Clear',
  2:  'Prtly Cloudy',
  3:  'Overcast',
  45: 'Fog',
  48: 'Rime Fog',
  51: 'Lt Drizzle',
  53: 'Drizzle',
  55: 'Hvy Drizzle',
  56: 'Frz Drizzle',
  57: 'Hvy Frz Drzl',
  61: 'Slight Rain',
  63: 'Rain',
  65: 'Heavy Rain',
  66: 'Frozen Rain',
  67: 'Hvy Frz Rain',
  71: 'Slight Snow',
  73: 'Snow',
  75: 'Heavy Snow',
  77: 'Snow Grains',
  80: 'Rain Showers',
  81: 'Mod Showers',
  82: 'Hvy Showers',
  85: 'Snow Showers',
  86: 'Hvy Snow Shw',
  95: 'Thunderstorm',
  96: 'Storm + Hail',
  99: 'Heavy Hail'
};
const WX_SNOW = [71, 73, 75, 77, 85, 86];
const WX_RAIN = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82];
const WX_HAIL = [96, 99];

const wxLabel = code => (WEATHER_CODES[code] || 'Unknown').slice(0, 12);

// Three-character numeric field, right-aligned with leading blanks. The blank
// cell(s) are simply left empty in the grid, so a three-digit datum (102, -12)
// drops straight in without shifting the rest of the row.
function fmt3(v) {
  let n = Math.round(Number(v));
  if (!isFinite(n)) n = 0;
  n = Math.max(-99, Math.min(999, n));
  return String(n).padStart(3, ' ');
}

// "2026-12-23T18:32" -> "1832"
function hhmm(iso) {
  const m = /T(\d{2}):(\d{2})/.exec(String(iso || ''));
  return m ? (m[1] + m[2]) : '----';
}
// 18 -> "06PM", 0 -> "12AM", 12 -> "12PM"
function to12(h) {
  const hh = (h % 12) || 12;
  return String(hh).padStart(2, '0') + (h >= 12 ? 'PM' : 'AM');
}
const numOr = (v, fb) => (typeof v === 'number' && isFinite(v)) ? v : fb;
const pickAt = (arr, i, fb) => (arr && arr[i] !== undefined && arr[i] !== null) ? arr[i] : fb;

// scan every row for a standalone run of exactly five digits
function findZip() {
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) line += (vals[r * cols + c] || ' ');
    const m = line.match(/(?:^|\D)(\d{5})(?!\d)/);
    if (m) return m[1];
  }
  return null;
}

// print a plain string across row r, column 0 onward. Blank characters are
// written as truly empty cells (they act as the padding slots).
function printRow(r, text) {
  if (r < 0 || r >= rows) return;
  const chars = Array.from(String(text));
  for (let c = 0; c < cols && c < chars.length; c++) {
    setVal(r * cols + c, chars[c] === ' ' ? '' : chars[c]);
  }
}

// a full-width bar of em-dashes across row r
const ROCK_BAR = '\u2014';
function printRowBar(r) {
  printRow(r, ROCK_BAR.repeat(cols));
}

function rockCondLine(code, pop, hhdt) {
  if (WX_SNOW.indexOf(code) >= 0) return `SNOW > ${hhdt}`;
  if (WX_RAIN.indexOf(code) >= 0) return `RAIN > ${hhdt}`;
  if (WX_HAIL.indexOf(code) >= 0) return `HAIL > ${hhdt}`;
  return `CHoP: ${fmt3(pop)}%`;
}

function buildRockWeather(zip, w) {
  const cur = w.current || {};
  const h   = w.hourly  || {};
  const d   = w.daily   || {};

  const times = h.time || [];
  const curKey = String(cur.time || '').slice(0, 13);
  let idx = times.findIndex(t => String(t).slice(0, 13) === curKey);
  if (idx < 0) idx = 0;
  const laterIdx = Math.min(idx + 6, Math.max(times.length - 1, 0));

  let laterHour = 0;
  if (times.length) {
    const parsed = parseInt(String(times[laterIdx]).slice(11, 13), 10);
    if (isFinite(parsed)) laterHour = parsed;
  }
  const laterDT = to12(laterHour);

  const code      = numOr(cur.weather_code, numOr(pickAt(d.weather_code, 0, 0), 0));
  const temp      = numOr(cur.temperature_2m, 0);
  const feels     = numOr(cur.apparent_temperature, temp);
  const wind      = numOr(cur.wind_speed_10m, 0);
  const pop       = numOr(pickAt(h.precipitation_probability, idx, 0), 0);
  const laterTemp = numOr(pickAt(h.temperature_2m, laterIdx, temp), temp);

  const tomCode = numOr(pickAt(d.weather_code, 1, code), code);
  const tHi     = numOr(pickAt(d.temperature_2m_max, 1, temp), temp);
  const tWind   = numOr(pickAt(d.wind_speed_10m_max, 1, wind), wind);
  const tPop    = numOr(pickAt(d.precipitation_probability_max, 1, 0), 0);

  return {
    zip,
    todayLabel: wxLabel(code),
    tomLabel:   wxLabel(tomCode),
    temp, feels, wind, pop,
    laterTemp, laterDT,
    condLine: rockCondLine(code, pop, laterDT),
    sunset:   hhmm(pickAt(d.sunset, 0, '')),
    sunrise2: hhmm(pickAt(d.sunrise, 1, '')),
    tHi, tWind, tPop
  };
}

async function fetchRockWeather(zip) {
  const zr = await fetch(`https://api.zippopotam.us/us/${encodeURIComponent(zip)}`);
  if (!zr.ok) throw new Error('zip lookup failed');
  const zj = await zr.json();
  const place = zj && zj.places && zj.places[0];
  if (!place) throw new Error('no place for zip');

  const lat = place.latitude, lon = place.longitude;
  const api = 'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`
    + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m'
    + '&hourly=temperature_2m,precipitation_probability'
    + '&daily=weather_code,temperature_2m_max,wind_speed_10m_max,'
    + 'precipitation_probability_max,sunrise,sunset'
    + '&temperature_unit=fahrenheit&wind_speed_unit=mph'
    + '&timezone=auto&forecast_days=2';

  const wr = await fetch(api);
  if (!wr.ok) throw new Error('weather fetch failed');
  return buildRockWeather(zip, await wr.json());
}

function printRockWeather(d) {
  printRow(0,     `Today @${d.zip}`);
  printRowBar(1);
  printRow(2,     d.todayLabel);
  printRow(4,     `${fmt3(d.temp)}° FL ${fmt3(d.feels)}°`);
  printRow(6,     `Wind:${fmt3(d.wind)} mph`);
  printRow(8,     d.condLine);
  printRow(10,    `${d.laterDT}: ${fmt3(d.laterTemp)}°`);
  printRow(12,    `Sunset: ${d.sunset}`);
  // a13 blank, a14 blank (row inserted after a13)
  printRow(15,    `Tomrw @${d.zip}`);
  printRowBar(16);
  printRow(17,    d.tomLabel);              // swapped: tomorrow label now above sunrise
  printRow(19,    `Sunrse: ${d.sunrise2}`);
  printRow(21,    `${fmt3(d.tHi)}° ${fmt3(d.tWind)} mph`);
  printRow(23,    `CHoP: ${fmt3(d.tPop)}%`);
}

engine.register('rock', async () => {
  // 1. read a 5-digit zip out of the grid BEFORE anything is wiped
  const zip = findZip() || ROCK_ZIP_DEFAULT;

  // 2. force the 12x24 shape if needed (renderGrid clears every glyph)
  if (cols !== DEFAULT_COLS || rows !== DEFAULT_ROWS) {
    renderGrid({ cols: DEFAULT_COLS, rows: DEFAULT_ROWS, preserve: false });
    setCursor(0);
  }

  // 3. start the network work immediately — it runs alongside the animation
  const dataP = fetchRockWeather(zip).catch(() => null);

  // 4. animation: fill every row with "Weather Rock", then let the asterisk fall
  if (!await echoRows('Weather Rock')) return;
  if (!await fallStar(7)) return;

  // 5. wait for the data, then clear the grid and print the report
  const token = choreRun;
  const data = await dataP;
  if (token !== choreRun) return;        // user typed / cleared while we waited

  clearAllGlyphs();
  if (!data) {
    printRow(0, `Today @${zip}`);
    printRowBar(1);
    printRow(2, 'NO DATA');
    setCursor(0);
    return;
  }
  printRockWeather(data);
  setCursor(0);
});

// ---- solid colour keywords ($r .. $k, including $a amber and $q aqua) ----
for (const key of COLOR_KEYS) {
  engine.register(key, () => setSolid(key));
}

// ---- gradient keywords ($zXY, X !== Y) ----
for (const a of COLOR_KEYS) {
  for (const b of COLOR_KEYS) {
    if (a === b) continue;
    engine.register('z' + a + b, () => setGradient(a, b));
  }
}

// ---- alternating-row keywords ($xXY, X !== Y) ----
for (const a of COLOR_KEYS) {
  for (const b of COLOR_KEYS) {
    if (a === b) continue;
    engine.register('x' + a + b, () => setAlternating(a, b));
  }
}

// ---- persistence constants ----
const KEEP_KEY = 'griddy.keep.v1';
const BEAM_TAG = 'g=';
const SHAPE_RE = /^(\d{1,4})x(\d{1,3}):/;

// ---- $resile: deep reset of the whole grid presentation ----
engine.register('resile', () => {
  cancelChore();

  // 1. persistence
  try { localStorage.removeItem(KEEP_KEY); } catch (err) {}
  if (location.hash.startsWith('#' + BEAM_TAG)) {
    try { history.replaceState(null, '', location.pathname + location.search); }
    catch (err) { location.hash = ''; }
  }

  // 2. glyph colour
  resetPaint();

  // 3. glyph treatment (shadow / glow / amber outline)
  shadowMode = 'default';
  applyShadow();

  // 4. background image dimness
  peepDim = PEEP_DIM_DEFAULT;
  applyPeepDim();

  // 5. grid lines
  frame.classList.remove('nolines');

  // 6. cell backgrounds
  cellBlack = false;

  // 7. cell size
  fitStep = 0;
  document.body.classList.remove('sz1', 'sz2');

  // 8. every cell back to empty, engine and cursor back to origin
  for (let i = 0; i < total; i++) {
    if (cells[i]) cells[i].classList.remove('glow');
    setVal(i, '');
  }
  applyCellBg();
  engine.reset();
  setCursor(0);
});

// ---- snapshot keywords ----
engine.register('snap', async () => {
  const blob = await renderGridBlob();
  if (blob) downloadBlob(blob, snapName());
});

engine.register('yank', async () => {
  const blobP = renderGridBlob();
  if (navigator.clipboard && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blobP })
      ]);
      return;
    } catch (err) { /* fall through */ }
  }
  const blob = await blobP;
  if (blob) downloadBlob(blob, snapName());
});

// $share runs the SAME blob pipeline as $snap and $yank, so the PNG it hands
// to the OS share sheet is byte-for-byte indistinguishable from the others.
engine.register('share', async () => {
  const blob = await renderGridBlob();
  if (!blob) return;
  const file = new File([blob], snapName(), { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (err) { /* fall through */ }
  }
  downloadBlob(blob, snapName());
});

const FIT_STEPS = ['', 'sz1', 'sz2'];
let fitStep = 0;
engine.register('fits', () => {
  fitStep = (fitStep + 1) % FIT_STEPS.length;
  document.body.classList.remove('sz1', 'sz2');
  if (FIT_STEPS[fitStep]) document.body.classList.add(FIT_STEPS[fitStep]);
});

// ---- persistence ----
function encodeState() {
  return `${cols}x${rows}:${gridText()}`;
}

function decodeState(raw) {
  const m = SHAPE_RE.exec(raw);
  if (!m) return { cols: DEFAULT_COLS, rows: DEFAULT_ROWS, text: raw };
  return {
    cols: Math.min(MAX_COLS, Math.max(MIN_COLS, parseInt(m[1], 10))),
    rows: Math.min(MAX_ROWS, Math.max(1, parseInt(m[2], 10))),
    text: raw.slice(m[0].length)
  };
}

engine.register('keep', () => {
  try { localStorage.setItem(KEEP_KEY, encodeState()); } catch (err) {}
});

engine.register('beam', () => {
  location.hash = BEAM_TAG + encodeURIComponent(encodeState());
});

engine.register('help', async () => {
  const lines = KEYWORD_DOCS.map(([w, d]) => `$${w} - ${d}`);
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const stamp = `${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}` +
                `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const text = lines.join('\n\n') +
    `\n\nThese are the keywords  for griddy as of ${stamp}. ~ ghostie ~`;
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e2) {}
    ta.remove();
  }
});

fileIn.addEventListener('change', () => {
  const f = fileIn.files && fileIn.files[0];
  fileIn.value = '';
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    imageActive = true;
    setImage(rd.result);
    const img = new Image();
    img.src = rd.result;
    peepImg = img;
    setBorder();
    hideDemo();
  };
  rd.readAsDataURL(f);
});
fileIn.addEventListener('cancel', setBorder);

// ================= snapshot renderer =================
const SNAP_CELL  = 28;
const SNAP_SCALE = 2;
const SNAP_MAX_DIM = 16384;   // stay under hard per-side canvas limits

// effective export scale: SNAP_SCALE unless the grid is so large it would
// overflow the canvas limit (at the 111-column cap this resolves to SNAP_SCALE)
function snapScale() {
  return Math.min(SNAP_SCALE, SNAP_MAX_DIM / (SNAP_CELL * Math.max(cols, rows)));
}

// --- shadow recipes, kept in lockstep with the CSS text-shadow rules ---
// default (no image): light dark outline + halo
const HALO_DEFAULT = [
  { blur: 3, dy: 0, alpha: 0.90 },
  { blur: 6, dy: 1, alpha: 0.80 }
];
// peeped: the heavier multi-layer dark halo
const HALO_PEEP = [
  { blur: 3,  dy: 0, alpha: 1.00 },
  { blur: 7,  dy: 0, alpha: 1.00 },
  { blur: 3,  dy: 1, alpha: 0.98 },
  { blur: 14, dy: 0, alpha: 0.85 },
  { blur: 22, dy: 0, alpha: 0.65 }
];
// $glow: no outline, deep cream bloom
const GLOW_BLOOM = [
  { blur: 6,  alpha: 0.85 },
  { blur: 14, alpha: 0.55 },
  { blur: 30, alpha: 0.30 }
];
const OUTLINE_W = 1.6;   // ring half-width in device px before scale

function renderGridCanvas() {
  const SC = snapScale();
  const S = SNAP_CELL * SC;
  const W = cols * S, H = rows * S;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');

  ctx.fillStyle = '#0c0e11';
  ctx.fillRect(0, 0, W, H);

  const peeped    = frame.classList.contains('peeped');
  const bare      = frame.classList.contains('bare');
  const nolines   = frame.classList.contains('nolines');
  const glowtext  = frame.classList.contains('glowtext');
  const blingtext = frame.classList.contains('blingtext');

  if (peeped && !bare && peepImg && peepImg.complete && peepImg.width) {
    const ir = peepImg.width / peepImg.height, gr = W / H;
    let dw, dh;
    if (ir > gr) { dh = H; dw = H * ir; } else { dw = W; dh = W / ir; }
    ctx.globalAlpha = peepDim;
    ctx.drawImage(peepImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.globalAlpha = 1;
  }

  // $cc: opaque black cell backgrounds, drawn above the image and under the grid lines
  if (cellBlack) {
    ctx.fillStyle = PALETTE.k.hex;
    for (let i = 0; i < total; i++) {
      if (!vals[i]) continue;
      ctx.fillRect(colOf(i) * S, rowOf(i) * S, S, S);
    }
  }

  if (!nolines) {
    const lw   = peeped ? 2 * SC : SC;
    const lcol = peeped ? 'rgba(5,8,12,.85)' : 'rgba(150,170,190,.08)';
    ctx.strokeStyle = lcol;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let c = 0; c <= cols; c++) { ctx.moveTo(c * S, 0); ctx.lineTo(c * S, H); }
    for (let r = 0; r <= rows; r++) { ctx.moveTo(0, r * S); ctx.lineTo(W, r * S); }
    ctx.stroke();
  }

  const fs = S * 0.79;
  ctx.font = fs + 'px "Cascadia Code","Cascadia Mono","Consolas","Menlo","Liberation Mono",monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap  = 'round';
  ctx.shadowOffsetX = 0;

  for (let i = 0; i < total; i++) {
    const v = vals[i];
    if (!v) continue;
    const ch = v[0];
    const x = (colOf(i) + 0.5) * S;
    const y = (rowOf(i) + 0.5) * S + fs * 0.03;
    const col = glyphCssAt(i);

    if (blingtext) {
      // no shadow of any kind: a flat 1 CSS px amber ring behind the fill,
      // mirroring -webkit-text-stroke:1px + paint-order:stroke fill
      ctx.shadowColor   = 'transparent';
      ctx.shadowBlur    = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineWidth     = SC;                  // 1 CSS px at export scale
      ctx.strokeStyle   = PALETTE.a.hex;       // = --amber
      ctx.strokeText(ch, x, y);
      ctx.fillStyle = col;
      ctx.fillText(ch, x, y);
    } else if (glowtext) {
      // no outline: stacked blurred fills build a deep cream bloom under the glyph
      ctx.fillStyle = col;
      for (const l of GLOW_BLOOM) {
        ctx.shadowColor   = `rgba(232,216,183,${l.alpha})`;
        ctx.shadowBlur    = l.blur * SC;
        ctx.shadowOffsetY = 0;
        ctx.fillText(ch, x, y);
      }
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur  = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillText(ch, x, y);                 // crisp fill on top
    } else {
      // 1. dark halo: blurred copies of the FILLED glyph (matches CSS text-shadow)
      ctx.fillStyle = '#000';
      for (const l of (peeped ? HALO_PEEP : HALO_DEFAULT)) {
        ctx.shadowColor   = `rgba(0,0,0,${l.alpha})`;
        ctx.shadowBlur    = l.blur * SC;
        ctx.shadowOffsetY = l.dy * SC;
        ctx.fillText(ch, x, y);
      }
      // 2. solid dark outline ring, drawn over the halo
      ctx.shadowColor   = 'transparent';
      ctx.shadowBlur    = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineJoin      = 'round';
      ctx.lineCap       = 'round';
      ctx.lineWidth     = OUTLINE_W * SC;
      ctx.strokeStyle   = '#000';
      ctx.strokeText(ch, x, y);
      // 3. glyph on top
      ctx.fillStyle = col;
      ctx.fillText(ch, x, y);
    }
  }

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  return cv;
}

function renderGridBlob() {
  return new Promise(res => renderGridCanvas().toBlob(res, 'image/png'));
}

function snapStamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
const snapName = () => `grid_${snapStamp()}.png`;

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ================= restore: beam link, then kept state =================
function applyState(raw) {
  const state = decodeState(raw);
  if (state.cols !== cols || state.rows !== rows) {
    renderGrid({ cols: state.cols, rows: state.rows, preserve: false });
  }
  fillGridFromText(state.text);
}

function fillGridFromText(text) {
  const lines = text.split(/\r?\n/);
  for (let r = 0; r < rows; r++) {
    const chars = Array.from(lines[r] || '');
    for (let c = 0; c < cols; c++)
      setVal(r * cols + c, chars[c] || '');
  }
}

function restorePersisted() {
  if (location.hash.startsWith('#' + BEAM_TAG)) {
    try { applyState(decodeURIComponent(location.hash.slice(BEAM_TAG.length + 1))); } catch (err) {}
    return /\S/.test(gridText());
  }
  try {
    const kept = localStorage.getItem(KEEP_KEY);
    if (kept) {
      applyState(kept);
      return true;
    }
  } catch (err) {}
  return false;
}

// ================= Tier 2 input core =================
let composing = false;

function commitChar(ch) {
  if (ch === '\r' || ch === '\n') {
    const r = rowOf(cursorIdx);
    setCursor(r < rows - 1 ? (r + 1) * cols : 0);
    return;
  }
  if (!ch) return;
  setVal(cursorIdx, ch);
  engine.feed(cursorIdx, ch);
  setCursor((cursorIdx + 1) % total);
}

function drainCap() {
  const text = cap.value;
  if (!text) return;
  cap.value = '';
  for (const ch of Array.from(text)) commitChar(ch);
}

cap.addEventListener('compositionstart', () => { composing = true; });
cap.addEventListener('compositionupdate', () => {});
cap.addEventListener('compositionend', () => {
  composing = false;
  drainCap();
});

cap.addEventListener('input', e => {
  if (composing || e.isComposing) return;
  if (cap.value) cancelChore();
  drainCap();
});

cap.addEventListener('beforeinput', e => {
  if (e.inputType === 'deleteContentBackward' && cap.value === '') {
    e.preventDefault();
    cancelChore();
    deletePrevCell();
    return;
  }
  if (e.inputType === 'insertLineBreak' ||
      e.inputType === 'insertNewline'  ||
      e.inputType === 'insertParagraph') {
    e.preventDefault();
    cancelChore();
    if (engine.isArmed) engine.activate();
    else setCursor(((rowOf(cursorIdx) + 1) % rows) * cols);
  }
});

function deletePrevCell() {
  const prev = (cursorIdx - 1 + total) % total;
  setVal(prev, '');
  engine.erase(prev);
  setCursor(prev);
}

// ================= pointer =================
gridsEl.addEventListener('click', e => {
  const idx = cells.indexOf(e.target);
  if (idx >= 0) engageGrid(idx);
});

// ================= keyboard =================
document.addEventListener('keydown', e => {
  if (e.target === cap) { gridKeys(e); return; }
  globalKeys(e);
});

function gridKeys(e) {
  const idx = cursorIdx;
  const r = rowOf(idx), c = colOf(idx);
  let t = -1;

  if (e.key === 'Enter' && !e.ctrlKey) {
    if (engine.isArmed) { e.preventDefault(); cancelChore(); engine.activate(); return; }
    e.preventDefault();
    t = ((r + 1) % rows) * cols;
  } else if (e.key === 'Enter' && e.ctrlKey) {
    e.preventDefault();
    t = ((r + 1) % rows) * cols + (c - 1 + cols) % cols;
  } else if (e.key === 'Backspace' && e.ctrlKey) {
    globalKeys(e); return;
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    cancelChore();
    deletePrevCell();
    return;
  } else if (e.key === 'ArrowRight') {
    t = r * cols + (c + 1) % cols;
  } else if (e.key === 'ArrowLeft') {
    t = r * cols + (c - 1 + cols) % cols;
  } else if (e.key === 'ArrowDown') {
    t = ((r + 1) % rows) * cols + c;
  } else if (e.key === 'ArrowUp') {
    t = ((r - 1 + rows) % rows) * cols + c;
  } else if (e.key.length === 1) {
    cancelChore();
  }

  if (t >= 0) { e.preventDefault(); setCursor(t); }
  else globalKeys(e);
}

function globalKeys(e) {
  if (e.target === paste) return;
  const k = e.key.toLowerCase();

  if (e.ctrlKey && e.key === 'Backspace') { e.preventDefault(); cancelChore(); doClear(); return; }
  if (e.ctrlKey && k === 'l')              { e.preventDefault(); cancelChore(); toggleLoader(); return; }
  if (e.ctrlKey && k === 'c')              { e.preventDefault(); doCopy(); return; }
  if (e.ctrlKey && k === 'x')              { e.preventDefault(); doCopy().then(doClear); return; }
}

frame.addEventListener('click', () => { if (document.activeElement !== cap) cap.focus(); });

// ================= clear wipe =================
const sleep = ms => new Promise(res => setTimeout(res, ms));

async function cascade(transformFn, { perCell = 1 } = {}) {
  for (let k = 0; k < cells.length; k++) {
    setTimeout(() => {
      const cell = cells[k];
      if (!cell) return;
      cell.classList.remove('glow');
      void cell.offsetWidth;
      cell.classList.add('glow');
      setVal(k, transformFn(vals[k], k));
    }, k * perCell);
  }
  return sleep(cells.length * perCell + 100);
}
document.addEventListener('animationend', e => {
  if (e.target.classList && e.target.classList.contains('glow'))
    e.target.classList.remove('glow');
});

// ================= copy / clear / load =================
function gridText() {
  let text = '';
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      line += vals[r * cols + c] || ' ';
    }
    text += line + '\n';
  }
  return text;
}

function doCopy() {
  const text = gridText();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).catch(copyFallback);
  }
  copyFallback();
  return Promise.resolve();
}
function copyFallback(){
  const ta = document.createElement('textarea');
  ta.value = gridText();
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (err) {}
  ta.remove();
}
document.getElementById('copyBtn').addEventListener('click', () => {
  cancelChore();
  doCopy();
  cap.focus();
});

async function doClear() {
  cancelChore();
  await cascade(() => '');
  engine.reset();
  resetToOrigin();
}
document.getElementById('clearBtn').addEventListener('click', () => { cancelChore(); doClear(); });

function toggleLoader() {
  cancelChore();
  loader.classList.toggle('show');
  if (loader.classList.contains('show')) paste.focus();
}
document.getElementById('loadBtn').addEventListener('click', toggleLoader);
paste.addEventListener('keydown', e => {
  if (e.key === 'Escape') { loader.classList.remove('show'); e.preventDefault(); }
});

document.getElementById('submitLoad').addEventListener('click', () => {
  cancelChore();
  fillGridFromText(paste.value);
  engine.reset();
  loader.classList.remove('show');
  resetToOrigin();
});

// ================= demo animations =================
async function demoTerm(word) {
  if (engine.state !== 'idle') return;
  cancelChore();
  const start = 0;
  const savedCells = [], savedCursor = cursorIdx;
  for (let i = 0; i < word.length; i++) savedCells.push(vals[start + i] || '');

  for (let i = 0; i < word.length; i++) {
    setVal(start + i, word[i]);
    engine.feed(start + i, word[i]);
    glowCell(start + i);
    setCursor(start + i + 1);
    await sleep(240);
  }
  await sleep(520);
  engine.activate();
  await sleep(300);
  for (let i = 0; i < savedCells.length; i++) setVal(start + i, savedCells[i]);
  setCursor(savedCursor);
}

async function bootDemo() {
  await demoTerm('$fits');
}

function hideDemo() {
  if (frame.classList.contains('nolines')) return;
  demoTerm('$hide');
}

// ================= init =================
async function init() {
  renderGrid();
  applyPeepDim();
  await cascade(() => '');
  const hadContent = restorePersisted();
  if (!hadContent) await bootDemo();
  resetToOrigin();
  cap.focus();
}
init();

// ================= public handle (dev convenience) =================
// Not used by griddy itself. Lets the console or other scripts drive the
// engine without editing this file, e.g. griddy.setSolid('q'),
// griddy.renderGrid({ cols: 20, preserve: true }), griddy.bootDemo().
window.griddy = {
  // lifecycle
  init, bootDemo, hideDemo,
  // grid + cells
  renderGrid, setVal, setCursor, gridText, fillGridFromText,
  clearAllGlyphs, applyCellBg,
  // paint + effects
  setSolid, setGradient, setAlternating, resetPaint,
  applyPaint, applyShadow, applyPeepDim,
  // engine + state
  engine, PALETTE, COLOR_KEYS, KEYWORD_DOCS,
  encodeState, decodeState, applyState, restorePersisted,
  // snapshot
  renderGridCanvas, renderGridBlob
};
