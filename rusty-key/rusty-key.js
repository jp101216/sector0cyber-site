{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const plain = s => s.replaceAll('_', ' ');
const copy = x => JSON.parse(JSON.stringify(x));
const SCALE = ['public', 'leaked or buyable', 'user can be tricked', 'needs their phone', 'in person or hardware key'];
const EXAMPLE = window.RK_EXAMPLE;
const DRAFT = 'rusty-key-draft';

let file = copy(EXAMPLE), out = null, builtIn = {}, engine = null, tab = 'fixes', open = null;
let past = [], ready = false, cloud = null, downloads = null, sayTimer;

/* ---- the Rust engine ---- */
async function loadEngine() {
  try {
    const bytes = Uint8Array.from(atob(window.RK_WASM), c => c.charCodeAt());
    return (await WebAssembly.instantiate(bytes, {})).instance.exports;
  } catch {
    await new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'engine-fallback.js'; s.onload = ok; s.onerror = no;
      document.head.append(s);
    });
    return window.RK_JS;
  }
}
function analyze(data) {
  const input = new TextEncoder().encode(JSON.stringify(data));
  const p = engine.rk_alloc(input.length);
  new Uint8Array(engine.memory.buffer).set(input, p);
  const o = engine.rk_analyze(p, input.length);
  const n = new DataView(engine.memory.buffer).getUint32(o, true);
  const text = new TextDecoder().decode(new Uint8Array(engine.memory.buffer, o + 4, n));
  engine.rk_free(p, input.length); engine.rk_free(o, n + 4);
  return JSON.parse(text);
}

/* ---- saving ---- */
let saving = false, again = false;
async function save() {
  try { localStorage.setItem(DRAFT, JSON.stringify(file)); } catch {}
  if (!cloud) return;
  if (saving) { again = true; return; }
  saving = true;
  try { await cloud.set({text: JSON.stringify(file)}); }
  catch { say("Couldn't save to your account. It's still on this phone."); }
  saving = false;
  if (again) { again = false; save(); }
}
async function connect() {
  if (!window.claude?.use) return null;
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  const id = db && user && await user.id();
  if (!id) return null;
  const doc = db.doc(`data/users/${id}/current`);
  const snap = await doc.get();
  if (snap.metadata?.fromCache) return null;
  return {doc, text: snap.exists ? snap.data().text : null};
}

/* ---- changes ---- */
function change(edit, message) {
  if (!ready) return;
  past.push(JSON.stringify(file)); if (past.length > 50) past.shift();
  edit(file); draw(); save();
  if (message) say(message, true);
}
function undo() {
  if (!past.length) return;
  file = JSON.parse(past.pop()); draw(); save(); say('Undone.');
}
function say(text, canUndo) {
  clearTimeout(sayTimer);
  $('say').innerHTML = `<span>${esc(text)}</span>${canUndo ? '<button data-undo>Undo</button>' : ''}`;
  // An open editor covers everything outside it, so the message goes inside.
  ($('editor').open ? $('editor') : document.body).append($('say'));
  $('say').hidden = false;
  sayTimer = setTimeout(() => $('say').hidden = true, 6000);
}

/* ---- drawing ---- */
const needs = list => list.length ? list.map(n => `${esc(n.what)} (${n.score})`).join(' + ') : 'nothing';
function draw() {
  out = file.accounts.length ? analyze(file) : {ok: false, errors: [], empty: true};
  $('undo').disabled = !past.length;
  $('client').textContent = file.client + (JSON.stringify(file) === JSON.stringify(EXAMPLE) ? '. Sample data, so edit anything.' : '');
  if (!out.ok) {
    $('finding').textContent = out.empty ? 'Add an account to start' : 'Fix the file to see the gaps';
    $('chart').innerHTML = '';
  } else {
    const rows = out.report.accounts, gaps = rows.filter(r => r.gap).length;
    $('finding').textContent = gaps ? `${gaps} of ${rows.length} accounts ${gaps === 1 ? 'is' : 'are'} easier to reset than to log in to` : 'No account is easier to reset than to log in to';
    $('chart').innerHTML = rows.map(r => `<div><button class="row" data-open="${esc(r.id)}" aria-expanded="${open === r.id}">
      <span><span>${esc(r.name)}${r.privileged ? '<small>privileged</small>' : ''}</span><span>${r.gap ? `${r.login} → ${r.with_resets}` : r.login}</span></span>
      <span class="track">${[1,2,3,4].map(n => `<i class="${n <= r.with_resets ? 'hold' : n <= r.login ? 'gap' : ''}"></i>`).join('')}</span></button>
      ${open === r.id ? steps(r) : ''}</div>`).join('');
  }
  $('privacy').textContent = cloud ? 'Your work saves privately to your Claude account.' : 'Nothing you enter leaves this browser. Your work is kept here until you clear it.';
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab));
  $('view').innerHTML = problems() + {fixes, accounts, routes, file: fileTab}[tab]();
}
function steps(r) {
  if (!r.gap) return '<p class="fine">No reset route makes this account easier than its normal login.</p>';
  return `<ol class="steps">${r.steps.map((s, i) => `<li><strong>${i + 1}. ${esc(s.route)}</strong>Resets ${esc(s.resets.join(', '))} for ${esc(s.account)}.<br>Needs ${needs(s.needs)}.</li>`).join('')}
    ${r.used_as_is.length ? `<li>Also needed, and not reset: ${needs(r.used_as_is)}.</li>` : ''}</ol>`;
}
function problems() {
  const list = out.ok ? out.report.warnings : out.errors;
  return list.length ? `<div class="note"><strong>${out.ok ? 'Check these' : 'Fix these first'}</strong><ul>${list.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '';
}
function fixes() {
  if (!out.ok) return out.empty ? '<h2>What to fix first</h2><p>Add accounts, then the routes that can reset them. The order to fix them in appears here.</p><button class="main" data-edit="account">Add an account</button>' : '';
  const list = out.report.fixes;
  return `<h2>What to fix first</h2><p class="soft">Remove each one, or make it require an in-person check or hardware key. Privileged accounts come first.</p>
    ${list.length ? `<ol class="fix">${list.map(f => `<li><strong>${f.routes.map(esc).join('<br>and ')}</strong><br><span class="soft">Total gap ${f.gap_before} → ${f.gap_after}. Helps ${esc(f.helps.join('; '))}.</span></li>`).join('')}</ol>` : '<p>Nothing to fix with the routes entered so far.</p>'}
    <div class="acts"><button data-save="report">Save report</button><button data-save="bloodhound">Save for BloodHound</button><button data-copy="report">Copy report</button></div>`;
}
function accounts() {
  return `<h2>Accounts</h2><p class="soft">Include the mailboxes and people that approvals depend on, not only the admins.</p>
    <div class="list">${file.accounts.map((a, i) => `<button class="item" data-edit="account" data-i="${i}">${esc(a.name)}<span>${esc(a.type)}${a.privileged ? ', privileged' : ''}. Logs in with ${a.login.map(m => esc(m.map(plain).join(' + '))).join(', or ')}</span></button>`).join('')}</div>
    <button class="main" data-edit="account">Add an account</button>`;
}
function routes() {
  return `<h2>Reset routes</h2><p class="soft">Every way someone can get a password, code or key replaced, including the exceptions staff really make.</p>
    <div class="list">${file.routes.map((r, i) => `<button class="item" data-edit="route" data-i="${i}">${esc(r.name)}<span>Needs ${esc(r.requires.map(needName).join(' + ') || 'nothing')}${r.overrides?.length ? `. ${r.overrides.length} exception${r.overrides.length > 1 ? 's' : ''}` : ''}</span></button>`).join('')}</div>
    <button class="main" data-edit="route" ${file.accounts.length ? '' : 'disabled'}>Add a route</button>`;
}
function fileTab() {
  const all = strengths();
  return `<h2>Client file</h2><p class="soft">The same file works in the command-line version. ${cloud ? 'Changes save privately to your Claude account.' : 'Changes save in this browser only, so keep a copy.'}</p>
    <label>Client name<input id="client-name" value="${esc(file.client)}"></label>
    <div class="acts"><button data-save="file">Save file</button><button data-copy="file">Copy file</button><button data-empty>Start empty</button><button data-example>Load the example</button></div>
    <h2 class="next">Proof strengths</h2><p class="soft">${SCALE.map((s, i) => `${i} ${s}`).join(', ')}.</p>
    <div class="proofs">${Object.keys(all).map(p => `<label>${esc(plain(p))}<select data-proof="${esc(p)}" id="proof-${esc(p)}">${SCALE.map((_, n) => `<option ${n === all[p] ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
    <label>Add another kind of proof<input id="new-proof" placeholder="badge number"></label><div class="acts"><button data-add-proof>Add proof</button></div>
    <h2 class="next">Open a file</h2><label>Choose a .json file<br><input type="file" id="pick" accept=".json,application/json"></label>
    <label class="next">Or edit it as text<textarea id="raw" spellcheck="false">${esc(JSON.stringify(file, null, 2))}</textarea></label>
    <div class="acts"><button class="main" data-raw>Use this text</button></div>`;
}
const strengths = () => ({...builtIn, ...file.proofs});
const nameOf = id => file.accounts.find(a => a.id === id)?.name ?? id;
const needName = n => n.startsWith('account:') ? `control of ${nameOf(n.slice(8))}` : n.startsWith('link:') ? `their ${plain(n.slice(5))}'s account` : plain(n);

/* ---- editing one account or route ---- */
let draft = null, kind = '', index = -1;
const slug = (name, taken) => {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'item';
  let id = base; for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
};
const at = path => path.split('.').reduce((o, k) => o[k], draft);
const chips = (path, options) => `<div class="chips">${options.map(([v, label, score]) => `<button type="button" data-chip="${path}" data-v="${esc(v)}" aria-pressed="${at(path).includes(v)}">${esc(label)}${score == null ? '' : `<sup>${score}</sup>`}</button>`).join('')}</div>`;
const proofChips = () => Object.entries(strengths()).map(([p, s]) => [p, plain(p), s]);
const linkNames = () => [...new Set(['manager', 'recovery_email', ...file.accounts.flatMap(a => Object.keys(a.links ?? {}))])];
const needChips = () => [...proofChips(), ...linkNames().filter(l => file.accounts.some(a => a.links?.[l])).map(l => ['link:' + l, `their ${plain(l)}'s account`]), ...file.accounts.map(a => ['account:' + a.id, `control of ${a.name}`])];
const whoChips = () => [['*', 'everyone'], ...[...new Set(file.accounts.map(a => a.type))].map(t => ['type:' + t, `all ${t}`]), ...file.accounts.map(a => [a.id, a.name])];

function edit(what, i) {
  kind = what; index = i;
  const list = what === 'account' ? file.accounts : file.routes;
  draft = i >= 0 ? copy(list[i]) : what === 'account' ? {id: '', name: '', type: 'staff', privileged: false, login: [['password']], links: {}} : {id: '', name: '', channel: 'help desk', applies_to: [], except: [], resets: [], requires: [], overrides: []};
  if (what === 'account') draft.links ??= {}; else { draft.except ??= []; draft.overrides ??= []; }
  drawForm(); $('editor').showModal(); $('editor').scrollTop = 0;
}
function drawForm() {
  const field = (key, label, hint = '') => `<label>${label}${hint ? `<span class="soft">${hint}</span>` : ''}<input id="f-${key}" data-f="${key}" value="${esc(draft[key] ?? '')}" autocomplete="off"></label>`;
  const body = kind === 'account' ? `
    <h2>${index >= 0 ? 'Edit account' : 'Add an account'}</h2>
    ${field('name', 'Name')}${field('type', 'Type', 'Such as staff, admin, mailbox or service. Routes can cover a whole type.')}
    <label class="check"><input type="checkbox" id="f-priv" ${draft.privileged ? 'checked' : ''}>Privileged account</label>
    ${draft.login.map((_, m) => `<fieldset class="${draft.login.length > 1 ? 'sub' : ''}"><legend>${m ? 'Or logs in with' : 'Logs in with'}<span class="soft">Pick everything this login asks for.</span></legend>${chips('login.' + m, proofChips())}${m ? `<div class="acts"><button type="button" data-cut="login" data-i="${m}">Remove this login</button></div>` : ''}</fieldset>`).join('')}
    <button type="button" data-more="login">Add another way to log in</button>
    ${linkNames().map(l => `<label>${esc(plain(l)[0].toUpperCase() + plain(l).slice(1))}<select data-link="${esc(l)}" id="link-${esc(l)}"><option value="">Not recorded</option>${file.accounts.filter(a => a.id !== draft.id).map(a => `<option value="${esc(a.id)}" ${draft.links[l] === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>`).join('')}
    ${field('sid', 'Active Directory SID, optional', 'Joins this account to the real one in BloodHound.')}` : `
    <h2>${index >= 0 ? 'Edit route' : 'Add a reset route'}</h2>
    ${field('name', 'Name')}${field('channel', 'Who handles it', 'Such as help desk, self-service, manager or vendor.')}
    <fieldset><legend>Works for</legend>${chips('applies_to', whoChips())}</fieldset>
    <fieldset><legend>Except</legend>${chips('except', whoChips().slice(1))}</fieldset>
    <fieldset><legend>What it replaces</legend>${chips('resets', proofChips())}</fieldset>
    <fieldset><legend>Proof it asks for<span class="soft">Pick everything that is required.</span></legend>${chips('requires', needChips())}</fieldset>
    ${draft.overrides.map((o, n) => `<fieldset class="sub"><label>Exception: when does it apply?<input id="f-over-${n}" data-over="${n}" value="${esc(o.name)}" placeholder="caller is locked out"></label><legend class="soft next">Asks for this instead</legend>${chips(`overrides.${n}.requires`, needChips())}<div class="acts"><button type="button" data-cut="overrides" data-i="${n}">Remove exception</button></div></fieldset>`).join('')}
    <button type="button" data-more="overrides">Add an exception</button>`;
  $('form').innerHTML = `${body}<div class="foot"><button type="button" data-close>Cancel</button>${index >= 0 ? '<button type="button" class="del" data-del>Delete</button>' : ''}<button class="main">Done</button></div>`;
}
function finish() {
  const list = kind === 'account' ? 'accounts' : 'routes';
  const missing = !draft.name.trim() ? 'a name' : kind === 'account' ? (!draft.type.trim() ? 'a type' : draft.login.some(m => !m.length) ? 'at least one proof for each login' : '') : !draft.applies_to.length ? 'who it works for' : !draft.resets.length ? 'what it replaces' : draft.overrides.some(o => !o.name.trim()) ? 'a name for each exception' : '';
  if (missing) return say(`This still needs ${missing}.`);
  draft.name = draft.name.trim();
  if (kind === 'account') { draft.type = draft.type.trim(); if (!draft.sid?.trim()) delete draft.sid; else draft.sid = draft.sid.trim(); }
  draft.id ||= slug(draft.name, file[list].map(x => x.id));
  const done = draft, i = index;
  $('editor').close();
  change(f => { if (i >= 0) f[list][i] = done; else f[list].push(done); }, 'Saved.');
}
function remove() {
  const i = index, id = draft.id, isAccount = kind === 'account', name = draft.name;
  $('editor').close();
  change(f => {
    if (!isAccount) return f.routes.splice(i, 1);
    f.accounts.splice(i, 1);
    for (const a of f.accounts) for (const l in a.links) if (a.links[l] === id) delete a.links[l];
    for (const r of f.routes) { r.applies_to = r.applies_to.filter(x => x !== id); if (r.except) r.except = r.except.filter(x => x !== id); }
  }, `Deleted ${name}.`);
}

/* ---- saving and opening files ---- */
const content = what => what === 'report' ? out.text : JSON.stringify(what === 'file' ? file : out.bloodhound, null, 2);
async function toFile(what) {
  if (!downloads && window.claude) return toClipboard(what);
  const name = slug(file.client, []);
  const filename = {report: `${name}-report.txt`, bloodhound: `${name}-bloodhound.json`, file: `${name}.json`}[what];
  if (!downloads) {
    const link = Object.assign(document.createElement('a'), {download: filename, href: URL.createObjectURL(new Blob([content(what)]))});
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return;
  }
  try { await downloads.save({filename, data: content(what)}); }
  catch (e) { if (e?.code !== 'declined') toClipboard(what); }
}
async function toClipboard(what) {
  try { await navigator.clipboard.writeText(content(what)); say('Copied.'); }
  catch { say("This browser wouldn't copy it. The File tab has the text to select."); }
}
function use(text) {
  let next;
  try { next = JSON.parse(text); } catch (e) { return say(`That isn't valid JSON: ${e.message}`); }
  if (!Array.isArray(next?.accounts)) return say('That file has no accounts list.');
  const result = analyze(next);
  if (next.accounts.length && !result.ok) return say(result.errors[0]);
  next.routes ??= []; next.proofs ??= {};
  change(f => { for (const k in f) delete f[k]; Object.assign(f, next); }, 'File opened.');
}

/* ---- taps ---- */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'undo' || 'undo' in d) undo();
  else if (d.tab) { tab = d.tab; draw(); }
  else if (d.open) { open = open === d.open ? null : d.open; draw(); document.querySelector(`[data-open="${CSS.escape(d.open)}"]`)?.focus(); }
  else if (d.edit) { if (ready) edit(d.edit, d.i ? +d.i : -1); else say('Opening your saved file. One moment.'); }
  else if (d.chip) {
    const list = at(d.chip), i = list.indexOf(d.v);
    if (i < 0) list.push(d.v); else list.splice(i, 1);
    b.setAttribute('aria-pressed', i < 0);
  }
  else if (d.more) { draft[d.more].push(d.more === 'login' ? [] : {name: '', requires: []}); drawForm(); }
  else if (d.cut) { draft[d.cut].splice(+d.i, 1); drawForm(); }
  else if ('close' in d) $('editor').close();
  else if ('del' in d) remove();
  else if (d.save) toFile(d.save);
  else if (d.copy) toClipboard(d.copy);
  else if ('empty' in d) change(f => { f.client = 'New client'; f.accounts = []; f.routes = []; f.proofs = {}; }, 'Started an empty file.');
  else if ('example' in d) change(f => Object.assign(f, copy(EXAMPLE)), 'Example loaded.');
  else if ('raw' in d) use($('raw').value);
  else if ('addProof' in d) {
    const id = $('new-proof').value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (!id) say('Type a name for it first.');
    else if (id in strengths()) say('That one is already listed.');
    else change(f => (f.proofs ??= {})[id] = 1, 'Added at strength 1.');
  }
});
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  if (d.f) draft[d.f] = t.value;
  else if (d.over) draft.overrides[d.over].name = t.value;
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'f-priv') draft.privileged = t.checked;
  else if (d.link) { if (t.value) draft.links[d.link] = t.value; else delete draft.links[d.link]; }
  else if (d.proof) change(f => (f.proofs ??= {})[d.proof] = +t.value, 'Strength changed.');
  else if (t.id === 'client-name') change(f => f.client = t.value.trim() || 'New client');
  else if (t.id === 'pick' && t.files[0]) t.files[0].text().then(use);
});
$('form').addEventListener('submit', e => { e.preventDefault(); finish(); });

/* ---- start ---- */
(async () => {
  try { const saved = localStorage.getItem(DRAFT) ?? localStorage.getItem('spare-key-draft'); if (saved) file = JSON.parse(saved); } catch {}
  try { engine = await loadEngine(); }
  catch { $('finding').textContent = "The engine couldn't load. Reload the page to try again."; return; }
  builtIn = Object.fromEntries(analyze(EXAMPLE).built_in_proofs);
  try { draw(); } catch { file = copy(EXAMPLE); draw(); }
  window.claude?.use?.('downloads').then(d => downloads = d, () => {});
  const wait = new Promise(done => setTimeout(done, 8000));
  const found = await Promise.race([connect().catch(() => null), wait]);
  if (found) { cloud = found.doc; if (found.text) try { file = JSON.parse(found.text); } catch {} }
  ready = true; draw();
})();
}
