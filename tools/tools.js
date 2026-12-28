// The page around the engines: reads files, shows results. Nothing here talks to a network, and the
// policy in index.html stops it if it tried. Log and report text is hostile, so it only ever goes
// into the page as text, never as HTML.
'use strict';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const n = (x) => x.toLocaleString('en-US');
const count = (x, one, many = one + 's') => `${n(x)} ${x === 1 ? one : many}`;
const breathe = () => new Promise((go) => setTimeout(go));
const utf8 = new TextEncoder();

/* ---- Engines ---- */

const modules = {};
function engine(name) {
  return (modules[name] ??= (async () => {
    if (name === 'log' && !self.S0?.log) await script('log-engine.js');
    const raw = atob(self.S0[name]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return WebAssembly.compile(bytes);
  })());
}

function script(src) {
  return new Promise((ok, no) => {
    document.head.append(el('script', { src, onload: ok, onerror: () => no(new Error('The log engine did not load. Reload the page and try again.')) }));
  });
}

// Every job gets a fresh instance, so its memory goes when it ends and a crash can't carry over.
async function run(name, entry, args) {
  const module = await engine(name);
  const decoder = new TextDecoder();
  let out = '';
  let e = null;
  const s0_emit = (at, size) => { out += decoder.decode(new Uint8Array(e.memory.buffer, at >>> 0, size >>> 0)); };
  e = (await WebAssembly.instantiate(module, { env: { s0_emit } })).exports;
  e.__wasm_call_ctors?.();
  const given = args.flatMap((arg) => {
    if (typeof arg === 'number') return [arg];
    const at = e.blood_alloc(arg.length || 1, 16) >>> 0;
    if (!at) throw new Error('Your browser ran out of memory for this file.');
    new Uint8Array(e.memory.buffer, at, arg.length).set(arg);
    return [at, arg.length];
  });
  try {
    e[entry](...given);
  } catch {
    throw new Error('The engine could not read this input.');
  }
  return out;
}

/* ---- Small helpers ---- */

function say(node, text, wrong = false) {
  node.textContent = text;
  node.classList.toggle('wrong', wrong);
}

async function copy(button, text) {
  const label = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy blocked';
  }
  setTimeout(() => { button.textContent = label; }, 1500);
}

function save(name, type, parts) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// A cell that starts like a formula would run as one in a spreadsheet.
const cell = (s) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" : '') + String(s).replaceAll('"', '""')}"`;

/* ---- Which tool ---- */

const tabs = [$('tab-indicators'), $('tab-logs')];
function open(tab, focus) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (focus) tab.focus();
  if (tab === tabs[1]) engine('log').catch((e) => say($('log-status'), e.message, true));
}
for (const t of tabs) {
  t.onclick = () => {
    open(t);
    history.replaceState(null, '', t === tabs[1] ? '#logs' : '#indicators');
  };
  t.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') tabs[1 - tabs.indexOf(t)].click(), tabs.find((x) => x.tabIndex === 0).focus(); };
}
const follow = () => open(location.hash === '#logs' ? tabs[1] : tabs[0]);
addEventListener('hashchange', follow);

/* ---- Indicators ---- */

const SAMPLE = `Incident notes, 20 December

The attachment beaconed to hxxps://cdn.example[.]com/u/stage2.bin and fell
back to DNS lookups through 8.8.8[.]8. The sender was billing[@]example[.]net.

Host 10.0.4.17 ran setup.sh, then reached mail.example.org twice:
http://mail.example.org/login?id=7
http://mail.example.org/login?id=8

SHA-256  e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
MD5      d41d8cd98f00b204e9800998ecf8427e

Way in: CVE-2021-44228. Techniques: T1566.001, T1059.001, T1003.001.
`;
const NAMES = { address: 'address', domain: 'domain', url: 'URL', email: 'email', hash: 'file hash', cve: 'CVE', technique: 'technique' };
const NOTES = { private: 'not a public address', 'file?': 'could be a file or field name' };
const PER_KIND = 200;
const MAX_TEXT = 20e6;
let items = [];
let view = 'list';
let turn = 0;
const whole = new Set();

const doubtful = (i) => i.note === 'private' || i.note === 'file?';
const shown = () => items.filter((i) => $('extra').checked || !doubtful(i));
const written = (i) => ($('safe').checked ? i.safe : i.value);

async function read() {
  const mine = ++turn;
  const text = $('text').value;
  $('text-clear').hidden = !text;
  try {
    const bytes = utf8.encode(text);
    if (bytes.length > MAX_TEXT) throw new Error('That is more than 20 MB of text. Try a smaller piece.');
    if (view === 'list') {
      const found = text.trim() ? JSON.parse(await run('text', 's0_text', [0, bytes])).items : [];
      if (mine !== turn) return;
      items = found;
      whole.clear();
      list();
    } else {
      const out = await run('text', 's0_text', [view === 'defang' ? 1 : 2, bytes]);
      if (mine !== turn) return;
      $('rewritten-text').value = out;
      say($('text-status'), !text.trim() ? 'Paste some text and it shows up here, rewritten.'
        : view === 'defang' ? 'Safe to paste into an email, ticket or chat.' : 'Links here are live again. Handle with care.');
    }
  } catch (e) {
    if (mine === turn) say($('text-status'), e.message, true);
  }
}

function list() {
  const extra = items.filter(doubtful).length;
  const now = shown();
  $('extra-label').hidden = !extra;
  $('extra-label').lastElementChild.textContent = `Include ${count(extra, 'private address or likely file name', 'private addresses and likely file names')}`;
  $('list-options').hidden = !items.length;
  $('copy-all').disabled = $('save-csv').disabled = !now.length;
  say($('text-status'), now.length ? `Found ${count(now.length, 'indicator')}.`
    : items.length ? 'Only private addresses or likely file names in there.'
    : $('text').value.trim() ? 'No indicators in that text.' : 'Seven kinds of indicator, each listed once.');
  for (const part of document.querySelectorAll('.kind')) {
    const mine = now.filter((i) => i.kind === part.dataset.kind);
    part.classList.toggle('lit', mine.length > 0);
    part.querySelector('.count').textContent = n(mine.length);
    part.querySelector('.copy').hidden = !mine.length;
    const few = whole.has(part.dataset.kind) ? mine : mine.slice(0, PER_KIND);
    const rows = few.map((i) => {
      const row = el('li', {}, el('bdi', { dir: 'ltr', textContent: written(i) }));
      const note = [NOTES[i.note] ?? i.note, i.count > 1 ? `seen ${n(i.count)} times` : ''].filter(Boolean).join(', ');
      if (note) row.append(el('span', { className: 'note', textContent: note }));
      return row;
    });
    if (few.length < mine.length) {
      rows.push(el('li', {}, el('button', { type: 'button', textContent: `Show all ${n(mine.length)}`, onclick: () => { whole.add(part.dataset.kind); list(); } })));
    }
    part.querySelector('ul').replaceChildren(...rows);
  }
}

let wait;
$('text').oninput = () => { clearTimeout(wait); wait = setTimeout(read, 120); };
$('safe').onchange = $('extra').onchange = list;
$('text-sample').onclick = () => { $('text').value = SAMPLE; read(); };
$('text-clear').onclick = () => { $('text').value = ''; read(); $('text').focus(); };
$('text-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > MAX_TEXT) return say($('text-status'), `${file.name} is over 20 MB. Try a smaller piece.`, true);
  $('text').value = await file.text();
  read();
};
$('copy-all').onclick = (e) => copy(e.target, shown().map(written).join('\n'));
$('save-csv').onclick = () => save('indicators.csv', 'text/csv', ['type,value,note,count\r\n',
  ...shown().map((i) => [NAMES[i.kind], written(i), NOTES[i.note] ?? i.note, i.count].map(cell).join(',') + '\r\n')]);
$('copy-rewritten').onclick = (e) => copy(e.target, $('rewritten-text').value);
for (const part of document.querySelectorAll('.kind')) {
  part.querySelector('.copy').onclick = (e) => copy(e.target, shown().filter((i) => i.kind === part.dataset.kind).map(written).join('\n'));
}
for (const b of document.querySelectorAll('.views button')) {
  b.onclick = () => {
    view = b.dataset.view;
    for (const x of document.querySelectorAll('.views button')) x.setAttribute('aria-pressed', x === b);
    $('list').hidden = view !== 'list';
    $('rewritten').hidden = view === 'list';
    read();
  };
}

/* ---- Event logs ---- */

const LEVELS = ['informational', 'low', 'medium', 'high', 'critical'];
const HEADER = 4096;
const CHUNK = 65536;
const PIECE = 128 * CHUNK;
const MAX_KEPT = 5000;
const PER_RULE = 50;
let mine = [];
let logs = [];
let hits = [];
let hunting = 0;

// Cuts a file into pieces the engine can take one at a time, so a huge log needs little memory and
// the page stays usable. An event log is cut between its 64 KB chunks, JSON lines between lines.
async function* pieces(file) {
  const head = new Uint8Array(await file.slice(0, HEADER).arrayBuffer());
  if (new TextDecoder().decode(head.subarray(0, 7)) === 'ElfFile') {
    for (let at = HEADER; at < file.size; at += PIECE) {
      const body = new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer());
      const piece = new Uint8Array(HEADER + body.length);
      piece.set(head);
      piece.set(body, HEADER);
      yield [piece, Math.min(1, (at + PIECE) / file.size), true];
    }
    return;
  }
  const lead = new TextDecoder().decode(head).trimStart()[0];
  const wide = head[0] === 0xff && head[1] === 0xfe;
  if (wide || lead === '[') {
    if (file.size > 300e6) throw new Error(`${file.name} is over 300 MB. Export it as .evtx or as one event per line.`);
    yield [new Uint8Array(await file.arrayBuffer()), 1, false];
    return;
  }
  let at = 0;
  while (at < file.size) {
    let size = PIECE;
    let body;
    for (;;) {
      body = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
      const cut = at + size >= file.size ? body.length : body.lastIndexOf(10) + 1;
      if (cut) { body = body.subarray(0, cut); break; }
      size *= 2;
      if (size > 300e6) throw new Error(`${file.name} has no line breaks. It needs one event per line.`);
    }
    at += body.length;
    yield [body, Math.min(1, at / file.size), false];
  }
}

const ruleBlob = () => utf8.encode([...($('starter').checked ? self.S0.rules : []), ...mine]
  .map((r) => `${r.name.replaceAll('\0', '')}\0${r.text.replaceAll('\0', '')}\0`).join(''));

async function hunt() {
  if (!logs.length) return;
  const job = ++hunting;
  const total = { events: 0, unreadable: 0, hits: 0, rules: 0, fired: new Map(), skipped: [] };
  let failed = '';
  hits = [];
  $('hits').replaceChildren();
  $('skipped').hidden = $('save-hits').hidden = $('save-events').hidden = true;
  $('log-options').hidden = $('stop').hidden = $('progress').hidden = false;
  $('progress').value = 0;
  let binary = false;
  let stopped = false;
  try {
    await engine('log');
    const rules = ruleBlob();
    if (!rules.length) throw new Error('No rules are switched on. Tick the starter rules or add your own.');
    const least = Number($('least').value);
    for (const [k, file] of logs.entries()) {
      say($('log-status'), `Reading ${file.name}`);
      await breathe();
      try {
        for await (const [piece, done, evtx] of pieces(file)) {
          if (job !== hunting) { stopped = true; break; }
          binary ||= evtx;
          const lines = (await run('log', 's0_log', [0, piece, rules, least])).trimEnd().split('\n');
          if (job !== hunting) { stopped = true; break; }
          const sum = JSON.parse(lines.pop());
          for (const line of lines) if (hits.length < MAX_KEPT) hits.push({ ...JSON.parse(line), file: file.name });
          total.events += sum.events;
          total.unreadable += sum.unreadable;
          total.hits += sum.hits;
          total.rules = sum.rules;
          total.skipped = sum.skipped;
          for (const f of sum.fired) {
            const key = `${f.level}\0${f.title}`;
            total.fired.set(key, { ...f, hits: f.hits + (total.fired.get(key)?.hits ?? 0) });
          }
          $('progress').value = (k + done) / logs.length;
          await breathe();
        }
      } catch (e) {
        failed = `${file.name}: ${e.message}`;
      }
      if (stopped) break;
    }
  } catch (e) {
    failed = e.message;
  }
  // A newer hunt owns the page now.
  if (stopped && hunting !== job && !$('stop').dataset.pressed) return;
  delete $('stop').dataset.pressed;
  $('progress').hidden = $('stop').hidden = true;
  report(total, failed, stopped, binary);
}

function report(total, failed, stopped, binary) {
  $('save-hits').hidden = !hits.length;
  $('save-events').hidden = !binary;
  $('log-options').hidden = !hits.length && !binary;
  let text = `${count(total.hits, 'hit')} in ${count(total.events, 'event')}, using ${count(total.rules, 'rule')}.`;
  if (!total.events && !failed) text = 'No events in there. Choose an .evtx file, or JSON with one event per line.';
  if (total.events && !total.rules && !failed) text = 'None of those rules could be loaded. The reasons are below.';
  if (stopped) text = `Stopped early. ${text}`;
  if (total.unreadable) text += ` ${count(total.unreadable, 'record')} could not be read.`;
  say($('log-status'), failed ? `${failed}${total.events ? ` Before that: ${text}` : ''}` : text, !!failed);

  const groups = [...total.fired.values()].sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) || b.hits - a.hits);
  $('hits').replaceChildren(...groups.map((g) => {
    const rank = LEVELS.indexOf(g.level);
    const box = el('details', { className: 'rule' }, el('summary', {},
      el('span', { className: 'severity' }, el('span', { className: 'steps', ariaHidden: 'true' }, ...LEVELS.map((_, i) => el('i', { className: i <= rank ? 'lit' : '' }))), g.level),
      el('span', { className: 'rule-title', textContent: g.title }),
      el('span', { className: 'count', textContent: n(g.hits), title: count(g.hits, 'hit') })));
    // Built when opened: a noisy rule can have thousands of hits.
    box.addEventListener('toggle', () => {
      if (box.childElementCount > 1) return;
      const all = hits.filter((h) => h.title === g.title && h.level === g.level);
      box.append(...all.slice(0, PER_RULE).map(hitView));
      if (g.hits > PER_RULE) box.append(el('p', { className: 'hint', textContent: `Showing the first ${n(Math.min(PER_RULE, all.length))} of ${n(g.hits)}. The download has ${g.hits > all.length ? `the first ${n(MAX_KEPT)} hits overall` : 'the rest'}.` }));
    });
    return box;
  }));
  if (groups.length) $('hits').firstElementChild.open = true;

  $('skipped').hidden = !total.skipped.length;
  $('skipped').firstElementChild.textContent = `${count(total.skipped.length, 'rule')} skipped, and why`;
  $('skipped').lastElementChild.replaceChildren(...total.skipped.slice(0, 500).map((s) => el('li', { textContent: `${s.title || s.file}: ${s.why}` })));
}

function hitView(h) {
  const techniques = h.tags.filter((t) => /^attack\.t\d/.test(t)).map((t) => t.slice(7).toUpperCase());
  const facts = [h.time.replace('T', ' ').replace(/\.\d+Z$|Z$/, ' UTC'), h.computer, `event ${h.event_id}`, logs.length > 1 ? h.file : '', techniques.join(' ')].filter(Boolean);
  const list = el('dl');
  for (const [name, value] of Object.entries(h.fields)) list.append(el('dt', { textContent: name }), el('dd', {}, el('bdi', { dir: 'ltr', textContent: value })));
  return el('div', { className: 'hit' }, el('p', { textContent: facts.join(', ') }), list);
}

function take(files) {
  const all = [...files];
  const rules = all.filter((f) => /\.ya?ml$/i.test(f.name));
  const events = all.filter((f) => !/\.ya?ml$/i.test(f.name));
  if (rules.length) return addRules(rules, events);
  if (events.length) { logs = events; hunt(); }
}

async function addRules(files, events = []) {
  const read = await Promise.all(files.filter((f) => /\.ya?ml$/i.test(f.name) && f.size < 2e6)
    .map(async (f) => ({ name: f.webkitRelativePath || f.name, text: await f.text() })));
  if (read.length) mine.push(...read);
  else if (!events.length) return say($('log-status'), 'No .yml rule files in there.', true);
  showRules();
  if (events.length) logs = events;
  if (logs.length) hunt();
  else say($('log-status'), `${count(mine.length, 'rule file')} added. Now drop in a log.`);
}

function showRules() {
  $('rule-files').replaceChildren(...(mine.length ? [el('li', {}, mine.length === 1 ? mine[0].name : `${n(mine.length)} rule files of yours`,
    el('button', { type: 'button', textContent: 'Remove', onclick: () => { mine = []; showRules(); hunt(); } }))] : []));
}

const drop = $('drop');
for (const name of ['dragenter', 'dragover']) $('logs').addEventListener(name, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const name of ['dragleave', 'drop']) $('logs').addEventListener(name, (e) => { if (name === 'drop' || !$('logs').contains(e.relatedTarget)) drop.classList.remove('over'); });
$('logs').addEventListener('drop', (e) => { e.preventDefault(); take(e.dataTransfer.files); });
const chosen = (id, then) => { $(id).onchange = (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) then(files); }; };
chosen('log-file', take);
chosen('rule-file', addRules);
chosen('rule-folder', addRules);
$('log-sample').onclick = async () => {
  try { await engine('log'); } catch (e) { return say($('log-status'), e.message, true); }
  logs = [new File([self.S0.sample], 'sample.jsonl')];
  hunt();
};
$('starter').onchange = $('least').onchange = hunt;
$('stop').onclick = () => { $('stop').dataset.pressed = '1'; hunting++; };
$('save-hits').onclick = () => save('hits.json', 'application/json', [JSON.stringify(hits, null, 2)]);
$('save-events').onclick = async (e) => {
  const label = e.target.textContent;
  e.target.disabled = true;
  e.target.textContent = 'Preparing';
  try {
    const parts = [];
    for (const file of logs) for await (const [piece, , evtx] of pieces(file)) if (evtx) {
      parts.push(await run('log', 's0_log', [1, piece, new Uint8Array(0), 0]));
      await breathe();
    }
    save('events.jsonl', 'application/x-ndjson', parts);
  } catch (x) {
    say($('log-status'), x.message, true);
  }
  e.target.textContent = label;
  e.target.disabled = false;
};

follow();
if ($('text').value) read();
