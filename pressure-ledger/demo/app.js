/* Ciśnienie — logika aplikacji.
   Dane trzyma część Androida w pliku w pamięci telefonu (most "Android").
   W zwykłej przeglądarce (do podglądu na komputerze) działa zastępczy most z localStorage. */
'use strict';

// ---------------------------------------------------------------- most
const A = window.Android || (function mockBridge() {
  const ls = window.localStorage;
  return {
    load: () => ls.getItem('cisnienie-dane') || '',
    // PIN w przeglądarce to tylko podgląd (bez szyfrowania); prawdziwe szyfrowanie robi część Androida
    lockState: () => (ls.getItem('cisnienie-pin') ? 'locked' : 'open'),
    setPin: (pin, j) => { ls.setItem('cisnienie-pin', pin); ls.setItem('cisnienie-dane', j); return true; },
    unlock: (pin) => ls.getItem('cisnienie-pin') === pin,
    lockNow: () => {},
    wipe: () => { ls.removeItem('cisnienie-pin'); ls.removeItem('cisnienie-dane'); },
    save: (j) => { ls.setItem('cisnienie-dane', j); return true; },
    syncDone: () => {},
    setSchedule: () => {},
    setMedOn: () => {},
    exportFile: (name, mime, content) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([content], { type: mime }));
      a.download = name;
      a.click();
      setTimeout(() => window.onExportDone(true), 50);
    },
    importFile: () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.onchange = () => {
        const f = inp.files[0];
        if (!f) return window.onImportData(null);
        f.text().then((t) => window.onImportData(t));
      };
      inp.click();
    },
    print: () => window.print(),
    status: () => JSON.stringify({ notifications: true, exact: true, version: 'browser preview',
      package: /[?&]test/.test(location.search) ? 'pl.cisnienie.app.test' : 'pl.cisnienie.app',
      nextAt: Date.now() + 3600000, nextSession: 'wieczor' }),
    setTrackFrom: () => {},
    setAutoCopy: () => {},
    autoCopyExists: () => false,
    openAppSettings: () => {},
    openExactAlarmSettings: () => {},
    requestNotifications: () => {},
    testNotification: () => toast('Reminders work in the Android app, not in this browser demo.'),
    medDone: (d) => ls.getItem('cisnienie-lek') === d,
    setMedDone: (d) => ls.setItem('cisnienie-lek', d),
  };
})();

// ---------------------------------------------------------------- pomocnicze
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const dkey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const toMin = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const atMin = (k, min) => { const d = parseDay(k); d.setHours(Math.floor(min / 60), min % 60, 0, 0); return d; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const DNI = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MIES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => DNI[d.getDay()] + ', ' + d.getDate() + ' ' + MIES[d.getMonth()] + ' ' + d.getFullYear();
const shortDate = (k) => { const d = parseDay(k); return d.getDate() + ' ' + MIES[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear(); };

const SESS = { rano: 'Morning', wieczor: 'Evening', dodatkowy: 'Extra' };
const SYMPTOMS = ['headache', 'dizziness', 'palpitations', 'ringing in the ears', 'shortness of breath', 'chest pain', 'vision problems', 'no symptoms'];

// ---------------------------------------------------------------- dane
const DEFAULTS = {
  morning: '07:30',
  evening: '20:00',
  nag: 15,
  remind: true,
  theme: 'light',
  name: '',
  lastMeds: '',
  lastBackup: null,
  mode: 'lagodny',       // 'ostry' albo 'lagodny'
  autoCopy: false,     // druga kopia w Android/data (zaszyfrowana PIN-em) — domyślnie wyłączona
  autolock: 5,         // po ilu minutach w tle aplikacja się blokuje; 0 = tylko po zamknięciu
};

/** Tekst zależny od tonu: ostry (domyślny) albo łagodny. */
const G = (sharp, gentle) => (D && D.settings.mode === 'lagodny' ? gentle : sharp);

let D = null;

function loadData() {
  let raw = '';
  try { raw = A.load(); } catch (e) { raw = ''; }
  let obj = null;
  if (raw) { try { obj = JSON.parse(raw); } catch (e) { obj = null; } }
  if (!obj || typeof obj !== 'object') obj = {};
  obj.version = 1;
  obj.created = obj.created || new Date().toISOString();
  obj.trackFrom = obj.trackFrom || new Date().toISOString();
  obj.measurements = Array.isArray(obj.measurements) ? obj.measurements : [];
  obj.explanations = obj.explanations || {};
  obj.record = obj.record || 0;
  obj.meds = Array.isArray(obj.meds) ? obj.meds : [];
  const s = Object.assign({}, DEFAULTS, obj.settings || {});
  obj.settings = s;
  D = obj;
}

function persist() {
  D.measurements.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  let ok = false;
  try { ok = A.save(JSON.stringify(D)); } catch (e) { ok = false; }
  if (!ok) toast('WARNING: the data could not be saved!');
  syncNative();
  return ok;
}

function syncNative() {
  const today = new Date();
  const keys = [];
  for (let i = -1; i <= 2; i++) {
    const k = dkey(addDays(today, i));
    ['rano', 'wieczor'].forEach((s) => { if (hasSession(k, s)) keys.push(k + '_' + s); });
  }
  try { A.syncDone(JSON.stringify(keys)); A.setMedOn(hasMeds()); } catch (e) { /* podgląd */ }
}

function pushSchedule() {
  const s = D.settings;
  try {
    A.setTrackFrom(String(Date.parse(D.trackFrom)));
    A.setSchedule(toMin(s.morning), toMin(s.evening), Number(s.nag) || 15, !!s.remind, s.mode === 'lagodny');
    A.setAutoCopy(!!s.autoCopy);
  } catch (e) { /* starsza wersja mostu albo podgląd */ }
}

// ---------------------------------------------------------------- obliczenia
function avgOf(m) {
  const r = m.r.filter((x) => x && x.s && x.d);
  if (!r.length) return null;
  const mean = (arr) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  const p = r.filter((x) => x.p).map((x) => x.p);
  return { s: mean(r.map((x) => x.s)), d: mean(r.map((x) => x.d)), p: p.length ? mean(p) : null, n: r.length };
}


function hasSession(dateK, sess) {
  return D.measurements.some((m) => m.date === dateK && m.session === sess);
}

function windowOf(sess) {
  const mS = toMin(D.settings.morning), eS = toMin(D.settings.evening);
  if (sess === 'rano') return [mS, Math.max(mS, Math.min(mS + 240, eS - 30, 23 * 60 + 45))];
  return [eS, Math.max(eS, Math.min(eS + 240, 23 * 60 + 45))];
}

/** Wszystkie sesje (rano/wieczór) od początku śledzenia do teraz, ze stanem. */
function slots(fromK, toK) {
  const out = [];
  const now = new Date();
  const track = new Date(D.trackFrom);
  let d = parseDay(fromK);
  const end = parseDay(toK);
  while (d <= end) {
    const k = dkey(d);
    for (const s of ['rano', 'wieczor']) {
      const [st, en] = windowOf(s);
      const start = atMin(k, st), close = atMin(k, en);
      const done = hasSession(k, s);
      if (start < track && !done) continue;
      let state;
      if (done) state = 'done';
      else if (now < start) state = 'future';
      else if (now <= close) state = 'open';
      else state = D.explanations[k + '_' + s] ? 'explained' : 'missed';
      out.push({ key: k + '_' + s, date: k, session: s, state, start });
    }
    d = addDays(d, 1);
  }
  return out;
}

function trackDayKey() { return dkey(new Date(D.trackFrom)); }

function missedUnexplained() {
  return slots(trackDayKey(), dkey(new Date())).filter((x) => x.state === 'missed');
}

function completeness(fromK, toK) {
  const sl = slots(fromK, toK).filter((x) => x.state !== 'future' && x.state !== 'open');
  if (!sl.length) return null;
  const done = sl.filter((x) => x.state === 'done').length;
  return { done, total: sl.length, pct: Math.round((done / sl.length) * 100) };
}

function streak() {
  const sl = slots(trackDayKey(), dkey(new Date())).filter((x) => x.state !== 'future' && x.state !== 'open');
  let n = 0;
  for (let i = sl.length - 1; i >= 0; i--) {
    if (sl[i].state === 'done') n++; else break;
  }
  if (n > (D.record || 0)) { D.record = n; }
  return n;
}

// ---------------------------------------------------------------- nawigacja
let currentView = 'zapis';
function show(v) {
  currentView = v;
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === 'v-' + v));
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  window.scrollTo(0, 0);
  if (v === 'zapis') renderHome();
  if (v === 'historia') renderHistory();
  if (v === 'wykres') renderChart();
  if (v === 'raport') renderReport();
  if (v === 'ustawienia') renderSettings();
}
document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));

window.onBack = function () {
  if (!D) {
    const o = document.querySelector('.overlay');
    if (o) { o.remove(); return true; }
    return false;
  }
  if ($('splash')) return true;
  const ov = document.querySelector('.overlay:not(.block)');
  if (ov) { ov.remove(); return true; }
  if (document.querySelector('.overlay.block')) return true;
  if (currentView !== 'zapis') { show('zapis'); return true; }
  return false;
};

// ---------------------------------------------------------------- okna i komunikaty
let toastTimer = null;
function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 3200);
}

/** Okno z przyciskami; zwraca Promise z wartością klikniętego przycisku (null = zamknięte). */
function ask(title, html, buttons) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.innerHTML = '<h2>' + esc(title) + '</h2><div>' + html + '</div><div class="btns"></div>';
    const box = sheet.querySelector('.btns');
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = () => { ov.remove(); resolve(b.value); };
      box.appendChild(el);
    });
    ov.onclick = (e) => { if (e.target === ov) { ov.remove(); resolve(null); } };
    ov.appendChild(sheet);
    document.body.appendChild(ov);
  });
}

/** Jak ask(), ale zwraca też wartości pól oznaczonych data-k: { value, vals }. */
function askForm(title, html, buttons) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.innerHTML = '<h2>' + esc(title) + '</h2><div>' + html + '</div><div class="btns"></div>';
    const box = sheet.querySelector('.btns');
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = () => {
        const vals = {};
        sheet.querySelectorAll('[data-k]').forEach((i) => { vals[i.dataset.k] = i.value; });
        if (b.check && !b.check(vals, sheet)) return;
        ov.remove();
        resolve({ value: b.value, vals });
      };
      box.appendChild(el);
    });
    ov.onclick = (e) => { if (e.target === ov) { ov.remove(); resolve({ value: null, vals: {} }); } };
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    const first = sheet.querySelector('input,textarea');
    if (first) setTimeout(() => first.focus(), 50);
  });
}

// ---------------------------------------------------------------- leki stałe
function medsSorted() {
  return D.meds.slice().sort((a, b) => (a.from + (a.at || '')).localeCompare(b.from + (b.at || '')));
}
/** Lista leków stałych obowiązująca w danym dniu (ostatnia zmiana z datą ≤ dzień). */
function medsFor(dateK) {
  let cur = '';
  medsSorted().forEach((e) => { if (e.from <= dateK) cur = e.text; });
  return cur;
}
/** Czy ktoś w ogóle wpisał lek: bez tego aplikacja o leki nie pyta. */
function hasMeds() {
  const cur = medsFor(dkey(new Date()));
  return !!cur && cur !== '(no regular medication)';
}
function medsChangesIn(fromK, toK) {
  return medsSorted().filter((e) => e.from >= fromK && e.from <= toK);
}

async function changeMeds() {
  const cur = medsFor(dkey(new Date()));
  const res = await askForm('My regular medication',
    '<p class="small muted">Enter everything you take regularly, with dose and time. Every change is saved with a date, so the doctor will see it in the report and on the chart.</p>' +
    '<textarea data-k="text" style="min-height:110px" placeholder="e.g. Medicine A in the morning; Medicine B in the evening">' + esc(cur) + '</textarea>' +
    '<div class="row" style="margin-top:8px"><span class="small muted grow">Valid from</span><input type="date" data-k="from" value="' + dkey(new Date()) + '" style="width:170px"></div>',
    [{ label: 'Save the change', value: 'ok', check: (v) => !!v.from }, { label: 'Cancel', value: null, cls: 'ghost' }]);
  if (res.value !== 'ok') return;
  const text = (res.vals.text || '').trim();
  if (text === cur && res.vals.from === dkey(new Date())) { toast('No change.'); return; }
  D.meds.push({ from: res.vals.from, text: text || '(no regular medication)', at: new Date().toISOString() });
  // pomiary od tej daty dostają aktualną listę
  D.measurements.forEach((m) => { if (m.date >= res.vals.from) m.medsFixed = medsFor(m.date); });
  persist();
  toast('Saved from ' + shortDate(res.vals.from) + '.');
  renderMeds();
  renderMedsLine();
}

async function deleteMedsEntry(i) {
  const list = medsSorted();
  const e = list[i];
  if (!e) return;
  const v1 = await ask('Delete this medication entry?', '<p>from ' + shortDate(e.from) + ': ' + esc(e.text) + '</p>', [
    { label: 'Delete', value: 'y', cls: 'danger' }, { label: 'Keep', value: null, cls: 'ghost' }]);
  if (v1 !== 'y') return;
  const v2 = await ask('Are you sure?', '<p>Readings from this date will get the earlier medication list.</p>', [
    { label: 'Yes, delete', value: 'y', cls: 'danger' }, { label: 'No', value: null, cls: 'ghost' }]);
  if (v2 !== 'y') return;
  D.meds = D.meds.filter((x) => x !== e);
  D.measurements.forEach((m) => { m.medsFixed = medsFor(m.date); });
  persist();
  renderMeds();
  renderMedsLine();
}

function renderMeds() {
  const box = $('meds-box');
  if (!box) return;
  const list = medsSorted();
  const cur = medsFor(dkey(new Date()));
  let html = '<p><b>Now:</b> ' + (cur ? esc(cur) : '<span class="muted">not entered</span>') + '</p>' +
    '<button class="btn" id="meds-change">' + (cur ? 'Change medication' : 'Enter medication') + '</button>';
  if (list.length) {
    html += '<h3 style="margin-top:14px">History of changes</h3>' + list.map((e, i) =>
      '<div class="set"><span class="small grow">from <b>' + shortDate(e.from) + '</b>: ' + esc(e.text) + '</span>' +
      '<button class="link" data-medsdel="' + i + '">delete</button></div>').reverse().join('');
  }
  box.innerHTML = html;
  $('meds-change').onclick = changeMeds;
  box.querySelectorAll('[data-medsdel]').forEach((b) => { b.onclick = () => deleteMedsEntry(Number(b.dataset.medsdel)); });
}

function renderMedsLine() {
  const el = $('meds-line');
  if (!el) return;
  const cur = medsFor($('f-date').value || dkey(new Date()));
  el.innerHTML = 'Regular medication: ' + (cur ? esc(cur) : '<i>not entered</i>') + ' <button class="link" id="meds-line-btn">' + (cur ? 'change' : 'enter') + '</button>';
  $('meds-line-btn').onclick = changeMeds;
  renderMed();
}

// ---------------------------------------------------------------- zaległości (nie przepuszcza)
const MISS_TITLES = [
  'Before anything else: where were you?',
  'Readings are missing. Explain yourself. Briefly, but be specific.',
  'The monitor was waiting. So was I. Go on.',
  'A hole in the table. The doctor will ask, so I am asking first.',
];

function checkMissed() {
  if (document.querySelector('.overlay.block')) return;
  const miss = missedUnexplained();
  if (!miss.length) return;
  const ov = document.createElement('div');
  ov.className = 'overlay block';
  const gentle = D.settings.mode === 'lagodny';
  const title = gentle ? 'A few readings are missing' : MISS_TITLES[Math.floor(Math.random() * MISS_TITLES.length)];
  const minLen = gentle ? 0 : 10;
  const items = miss.map((x, i) =>
    '<div class="miss-item"><b>' + esc(longDate(parseDay(x.date))) + ' · ' + SESS[x.session].toLowerCase() + '</b>' +
    '<textarea data-i="' + i + '" placeholder="' + (gentle ? 'Reason (you can skip this)' : 'Why is there no reading? (at least 10 characters)') + '"></textarea>' +
    '<button class="link" data-late="' + i + '">I did measure, I just did not save it. Add the result</button></div>'
  ).join('');
  ov.innerHTML = '<div class="sheet"><h1>' + esc(title) + '</h1>' +
    '<p class="muted">Missing sessions: <b>' + miss.length + '</b>. ' +
    (gentle ? 'You can write a short reason for the report, or skip it.' : 'Your explanations go into the report. You are not getting past me without them.') + '</p>' +
    (miss.length > 1 ? '<label class="row small" style="margin-top:10px"><input type="checkbox" id="miss-same" style="width:auto"> one explanation for all</label>' : '') +
    items +
    '<button class="btn" id="miss-save"' + (minLen ? ' disabled' : '') + '>Save</button></div>';
  document.body.appendChild(ov);

  const areas = [...ov.querySelectorAll('textarea')];
  const same = ov.querySelector('#miss-same');
  const btn = ov.querySelector('#miss-save');
  const validate = () => {
    const list = same && same.checked ? [areas[0]] : areas;
    btn.disabled = !list.every((a) => a.value.trim().length >= minLen);
  };
  areas.forEach((a) => a.addEventListener('input', validate));
  if (same) same.addEventListener('change', () => {
    areas.forEach((a, i) => { if (i > 0) a.parentElement.classList.toggle('hidden', same.checked); });
    validate();
  });
  ov.querySelectorAll('[data-late]').forEach((b) => b.addEventListener('click', () => {
    const x = miss[Number(b.dataset.late)];
    ov.remove();
    show('zapis');
    startLateEntry(x.date, x.session);
  }));
  btn.addEventListener('click', () => {
    const at = new Date().toISOString();
    miss.forEach((x, i) => {
      const text = (same && same.checked ? areas[0] : areas[i]).value.trim() || '(no reason given)';
      D.explanations[x.key] = { text, at };
    });
    persist();
    ov.remove();
    toast(G('Accepted. For the record.', 'Saved. Thank you.'));
    renderHome();
  });
}

// ---------------------------------------------------------------- ekran zapisu
let formSession = null;
let editingId = null;
let whenEdited = false;

function autoSession(dateK, time) {
  const t = toMin(time);
  const [eS] = windowOf('wieczor');
  const [mS] = windowOf('rano');
  // Noc (od północy do 2 godzin przed porannym pomiarem) to zawsze pomiar dodatkowy.
  if (t < mS - 120) return 'dodatkowy';
  const guess = t < Math.min(14 * 60, eS - 60) ? 'rano' : 'wieczor';
  return hasSession(dateK, guess) ? 'dodatkowy' : guess;
}

function setFormSession(s) {
  formSession = s;
  document.querySelectorAll('#session-chips .chip').forEach((c) => c.classList.toggle('on', c.dataset.s === s));
}
document.querySelectorAll('#session-chips .chip').forEach((c) => c.addEventListener('click', () => setFormSession(c.dataset.s)));

function updateWhenLabel() {
  const dk = $('f-date').value, t = $('f-time').value;
  const today = dkey(new Date());
  $('when-label').textContent = (dk === today ? 'today' : shortDate(dk)) + ', ' + t;
}

function tickClock() {
  const now = new Date();
  $('clock').textContent = hm(now);
  $('today-date').textContent = longDate(now);
  if (!whenEdited && !editingId) {
    $('f-date').value = dkey(now);
    $('f-time').value = hm(now);
    updateWhenLabel();
  }
}

$('when-toggle').addEventListener('click', () => $('when-edit').classList.toggle('hidden'));
['f-date', 'f-time'].forEach((id) => $(id).addEventListener('change', () => {
  whenEdited = true;
  updateWhenLabel();
  renderMedsLine();
  if (!editingId) setFormSession(autoSession($('f-date').value, $('f-time').value));
}));

// objawy
SYMPTOMS.forEach((s) => {
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = s;
  b.dataset.sym = s;
  b.addEventListener('click', () => b.classList.toggle('on'));
  $('sym-chips').appendChild(b);
});

const NUM_IDS = ['s1', 'd1', 'p1', 's2', 'd2', 'p2'];
NUM_IDS.forEach((id) => {
  const el = $(id);
  el.addEventListener('input', () => {
    el.value = el.value.replace(/\D/g, '').slice(0, 3);
    el.classList.remove('bad');
    updateLive();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const next = NUM_IDS[NUM_IDS.indexOf(id) + 1];
      if (next) $(next).focus(); else el.blur();
    }
  });
});

const num = (id) => { const v = parseInt($(id).value, 10); return isNaN(v) ? null : v; };

function readForm() {
  const r = [];
  for (const i of [1, 2]) {
    const s = num('s' + i), d = num('d' + i), p = num('p' + i);
    if (s == null && d == null && p == null) continue;
    const x = { s, d, p, i };
    if ($('a' + i).checked) x.a = true;
    r.push(x);
  }
  return r;
}

function updateLive() {
  const r = readForm().filter((x) => x.s && x.d && x.s >= 60 && x.d >= 30);
  if (!r.length) { $('live').classList.add('hidden'); return; }
  const a = avgOf({ r });
  $('live').className = 'result';
  $('live-val').textContent = a.s + '/' + a.d + (a.p ? '  ·  pulse ' + a.p : '');
}

function validReading(x) {
  const bad = [];
  if (x.s == null || x.s < 60 || x.s > 300) bad.push('s' + x.i);
  if (x.d == null || x.d < 30 || x.d > 200) bad.push('d' + x.i);
  if (x.s != null && x.d != null && x.d >= x.s) bad.push('d' + x.i);
  if (x.p != null && (x.p < 25 || x.p > 250)) bad.push('p' + x.i);
  return bad;
}

function resetForm() {
  NUM_IDS.forEach((id) => { $(id).value = ''; $(id).classList.remove('bad'); });
  $('a1').checked = false; $('a2').checked = false;
  $('f-sym').value = '';
  $('f-meds').value = '';
  $('f-notes').value = '';
  document.querySelectorAll('#sym-chips .chip').forEach((c) => c.classList.remove('on'));
  $('extra').open = false;
  $('live').classList.add('hidden');
  editingId = null;
  whenEdited = false;
  $('when-edit').classList.add('hidden');
  $('form-title').textContent = 'New reading';
  $('cancel-edit').classList.add('hidden');
  $('save-btn').textContent = 'Save reading';
  tickClock();
  setFormSession(autoSession($('f-date').value, $('f-time').value));
  updateMedsLast();
}
$('cancel-edit').addEventListener('click', resetForm);

function updateMedsLast() {
  $('meds-last').classList.add('hidden'); // zastąpione przez listę leków stałych
  renderMedsLine();
}
$('meds-last').addEventListener('click', () => { $('f-meds').value = D.settings.lastMeds || ''; });

function startLateEntry(dateK, sess) {
  resetForm();
  whenEdited = true;
  const [st] = windowOf(sess);
  $('f-date').value = dateK;
  $('f-time').value = pad(Math.floor(st / 60)) + ':' + pad(st % 60);
  $('when-edit').classList.remove('hidden');
  updateWhenLabel();
  setFormSession(sess);
  toast('Enter the result and correct the time if you remember it.');
  $('s1').focus();
}

function startEdit(id) {
  const m = D.measurements.find((x) => x.id === id);
  if (!m) return;
  show('zapis');
  resetForm();
  editingId = id;
  whenEdited = true;
  $('f-date').value = m.date;
  $('f-time').value = m.time;
  $('when-edit').classList.remove('hidden');
  updateWhenLabel();
  setFormSession(m.session);
  m.r.forEach((x, idx) => {
    const i = idx + 1;
    if (i > 2) return;
    $('s' + i).value = x.s || '';
    $('d' + i).value = x.d || '';
    $('p' + i).value = x.p || '';
    $('a' + i).checked = !!x.a;
  });
  const syms = (m.sym || '').split(',').map((s) => s.trim()).filter(Boolean);
  const rest = [];
  syms.forEach((s) => {
    const chip = document.querySelector('#sym-chips .chip[data-sym="' + s + '"]');
    if (chip) chip.classList.add('on'); else rest.push(s);
  });
  $('f-sym').value = rest.join(', ');
  $('f-meds').value = m.meds || '';
  $('f-notes').value = m.notes || '';
  if (m.sym || m.meds || m.notes) $('extra').open = true;
  $('form-title').textContent = 'Edit reading';
  $('cancel-edit').classList.remove('hidden');
  $('save-btn').textContent = 'Save the edit';
  updateLive();
}

$('save-btn').addEventListener('click', async () => {
  const r = readForm();
  if (!r.length) { toast(G('Numbers first. Cuff, button, result.', 'Please enter the result.')); $('s1').focus(); return; }
  let bad = [];
  r.forEach((x) => { bad = bad.concat(validReading(x)); });
  if (bad.length) {
    bad.forEach((id) => $(id).classList.add('bad'));
    toast('Something is not right in the marked fields.');
    return;
  }
  if (r.length === 1) {
    const v = await ask('Only one reading?', G('<p>We agreed on two, about a minute apart.</p>', '<p>This log has room for two readings, about a minute apart. You can add the second or save one.</p>'), [
      { label: 'I will add the second', value: 'back' },
      { label: 'Save one', value: 'ok', cls: 'ghost' },
    ]);
    if (v !== 'ok') { $(r[0].i === 1 ? 's2' : 's1').focus(); return; }
  }
  const dateK = $('f-date').value || dkey(new Date());
  const time = $('f-time').value || hm(new Date());
  let sess = formSession || autoSession(dateK, time);

  if (sess !== 'dodatkowy') {
    const dup = D.measurements.find((m) => m.date === dateK && m.session === sess && m.id !== editingId);
    if (dup) {
      const v = await ask(SESS[sess] + ' is already saved', '<p>This day already has a reading for “' + SESS[sess].toLowerCase() + '” (' + esc(dup.time) + '). Save the new one as extra?</p>', [
        { label: 'Save as extra', value: 'add' },
        { label: 'Cancel', value: null, cls: 'ghost' },
      ]);
      if (v !== 'add') return;
      sess = 'dodatkowy';
    }
  }

  const syms = [...document.querySelectorAll('#sym-chips .chip.on')].map((c) => c.dataset.sym);
  const other = $('f-sym').value.trim();
  if (other) syms.push(other);

  const m = {
    id: editingId || uid(),
    date: dateK,
    time,
    session: sess,
    r: r.map((x) => (x.a ? { s: x.s, d: x.d, p: x.p, a: true } : { s: x.s, d: x.d, p: x.p })),
    sym: syms.join(', '),
    meds: $('f-meds').value.trim(),
    medsFixed: medsFor(dateK),
    notes: $('f-notes').value.trim(),
    created: new Date().toISOString(),
  };
  if (editingId) {
    const i = D.measurements.findIndex((x) => x.id === editingId);
    if (i >= 0) { m.created = D.measurements[i].created; D.measurements[i] = m; }
  } else {
    D.measurements.push(m);
  }
  if (m.meds) D.settings.lastMeds = m.meds;
  const wasEdit = !!editingId;
  if (!persist()) return;

  const a = avgOf(m);
  showSaved(a, wasEdit);
  resetForm();
  renderHome();
  window.scrollTo(0, 0);
  if (!wasEdit && m.session === 'rano' && m.date === dkey(new Date()) && hasMeds() && !medIsDone()) askMed();
});

// ---------------------------------------------------------------- woda i poranny lek
function medIsDone() {
  try { return !!A.medDone(dkey(new Date())); } catch (e) { return false; }
}

function markMedDone() {
  try { A.setMedDone(dkey(new Date())); } catch (e) { /* podgląd */ }
  renderHome();
  toast(G('Noted.', 'Saved. Thank you.'));
}

async function askMed() {
  const v = await ask(G('Reading saved', 'Reading saved'),
    G('<p>Morning medicine: done or not? I only keep the list.</p>', '<p>Is your morning medicine done?</p>'), [
      { label: 'Done', value: 'ok' },
      { label: 'Not yet', value: null, cls: 'ghost' },
    ]);
  if (v === 'ok') markMedDone();
}

function renderMed() {
  const el = $('med-line');
  if (!el) return;
  el.hidden = !hasMeds();
  if (el.hidden) return;
  const now = new Date();
  const started = now.getHours() * 60 + now.getMinutes() >= toMin(D.settings.morning);
  if (medIsDone()) {
    el.className = 'med-line done';
    el.innerHTML = '<span>Water and morning medicine ✓</span>';
  } else {
    el.className = 'med-line' + (started ? ' open' : '');
    el.innerHTML = '<span>Water and morning medicine' + (started ? ': waiting' : '') + '</span><button class="btn small" id="med-btn">Done</button>';
    $('med-btn').onclick = markMedDone;
  }
}

function showSaved(a, wasEdit) {
  toast((wasEdit ? 'Edited: ' : 'Saved: ') + a.s + '/' + a.d + (a.p ? ', pulse ' + a.p : ''));
}

function slotHtml(sess, k) {
  const sl = slots(k, k).find((x) => x.session === sess);
  const [st] = windowOf(sess);
  const label = SESS[sess];
  const t = pad(Math.floor(st / 60)) + ':' + pad(st % 60);
  if (!sl) {
    const m = D.measurements.find((x) => x.date === k && x.session === sess);
    if (m) { const a = avgOf(m); return ['done', '<b>' + label + ' ✓</b>' + a.s + '/' + a.d]; }
    return ['', '<b>' + label + '</b><span class="muted">from tomorrow (' + t + ')</span>'];
  }
  if (sl.state === 'done') {
    const m = D.measurements.find((x) => x.date === k && x.session === sess);
    const a = avgOf(m);
    return ['done', '<b>' + label + ' ✓</b>' + a.s + '/' + a.d];
  }
  if (sl.state === 'open') return ['open', '<b>' + label + ': now</b>waiting since ' + t];
  if (sl.state === 'future') return ['', '<b>' + label + '</b><span class="muted">at ' + t + '</span>'];
  if (sl.state === 'explained') return ['missed', '<b>' + label + ' ✗</b><span class="muted">explained</span>'];
  return ['missed', '<b>' + label + ' ✗</b>missing'];
}

function renderHome() {
  tickClock();
  const k = dkey(new Date());
  ['rano', 'wieczor'].forEach((s) => {
    const [cls, html] = slotHtml(s, k);
    const el = $('slot-' + s);
    el.className = 'slot ' + cls;
    el.innerHTML = html;
  });
  renderMed();
  const n = streak();
  $('streak').textContent = n + (D.record > n ? ' (best ' + D.record + ')' : '');
  const c = completeness(dkey(addDays(new Date(), -29)), k);
  $('complete30').textContent = c ? c.pct + '%' : '–';

  // przypomnienie o kopii
  const nag = $('backup-nag');
  const last = D.settings.lastBackup ? new Date(D.settings.lastBackup) : null;
  const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
  if (D.measurements.length >= 6 && (days === null || days >= 7)) {
    nag.innerHTML = '<div class="alert info"><b>Backup:</b> ' +
      (days === null ? 'none yet.' : 'last one ' + days + ' days ago.') +
      G(' Phones get lost. Readings should not.', ' Worth making, in case the phone gets lost.') + ' <button class="link" id="nag-backup">Back up now</button></div>';
    $('nag-backup').onclick = () => exportJson();
  } else nag.innerHTML = '';
  if (!formSession) setFormSession(autoSession($('f-date').value, $('f-time').value));
}

// ---------------------------------------------------------------- historia
let historyDays = 30;

function measurementHtml(m) {
  const a = avgOf(m);
  const reads = m.r.map((x) => x.s + '/' + x.d + (x.p ? ' (' + x.p + ')' : '') + (x.a ? ' <b class="arr-mark">A</b>' : '')).join(' · ');
  const extras = [];
  if (m.sym) extras.push('<b>symptoms:</b> ' + esc(m.sym));
  if (m.meds) extras.push('<b>medication:</b> ' + esc(m.meds));
  if (m.notes) extras.push('<b>notes:</b> ' + esc(m.notes));
  return '<div class="entry" data-id="' + m.id + '">' +
    '<div class="head"><span>' + SESS[m.session] + ' · ' + esc(m.time) + '</span></div>' +
    '<div class="main">' + a.s + '/' + a.d + (a.p ? ' <span class="sub">pulse ' + a.p + '</span>' : '') + '</div>' +
    '<div class="sub">' + (m.r.length > 1 ? 'readings: ' : 'one reading: ') + reads + '</div>' +
    (extras.length ? '<div class="note">' + extras.join('<br>') + '</div>' : '') +
    '<div class="actions"><button class="btn small ghost" data-edit="' + m.id + '">Edit</button>' +
    '<button class="btn small danger" data-del="' + m.id + '">Delete</button></div></div>';
}

function renderHistory() {
  const today = new Date();
  const from = dkey(addDays(today, -(historyDays - 1)));
  const box = $('history');
  const slotMap = {};
  slots(dkey(new Date(Math.max(parseDay(from), parseDay(trackDayKey())))), dkey(today))
    .forEach((s) => { slotMap[s.key] = s; });
  let html = '';
  for (let i = 0; i < historyDays; i++) {
    const k = dkey(addDays(today, -i));
    const ms = D.measurements.filter((m) => m.date === k).sort((a, b) => a.time.localeCompare(b.time));
    const gaps = ['rano', 'wieczor'].map((s) => slotMap[k + '_' + s]).filter((s) => s && (s.state === 'missed' || s.state === 'explained'));
    if (!ms.length && !gaps.length) continue;
    html += '<div class="day-head">' + esc(longDate(parseDay(k))) + '</div>';
    ms.forEach((m) => { html += measurementHtml(m); });
    gaps.forEach((g) => {
      const ex = D.explanations[g.key];
      html += '<div class="entry missing"><div class="head"><span>' + SESS[g.session] + '</span><span>no reading</span></div>' +
        '<div class="sub">' + (ex ? 'Explanation: ' + esc(ex.text) : 'no explanation') + '</div></div>';
    });
  }
  box.innerHTML = html || '<p class="muted">Nothing here yet. Your first reading starts on the “Record” screen.</p>';
  const oldest = D.measurements.length ? D.measurements[0].date : dkey(today);
  $('more-history').classList.toggle('hidden', parseDay(oldest) >= addDays(today, -(historyDays - 1)));
}

$('more-history').addEventListener('click', () => { historyDays += 30; renderHistory(); });

$('history').addEventListener('click', async (e) => {
  const edit = e.target.closest('[data-edit]');
  const del = e.target.closest('[data-del]');
  if (edit) { startEdit(edit.dataset.edit); return; }
  if (del) {
    const id = del.dataset.del;
    const m = D.measurements.find((x) => x.id === id);
    if (!m) return;
    const a = avgOf(m);
    const desc = shortDate(m.date) + ', ' + SESS[m.session].toLowerCase() + ' ' + m.time + ': ' + a.s + '/' + a.d;
    const v1 = await ask('Delete this reading?', '<p>' + esc(desc) + '</p>', [
      { label: 'Delete', value: 'y', cls: 'danger' }, { label: 'Keep', value: null, cls: 'ghost' }]);
    if (v1 !== 'y') return;
    const v2 = await ask('Are you sure?', '<p>This cannot be undone. The reading will disappear from the report too.</p>', [
      { label: 'Yes, delete', value: 'y', cls: 'danger' }, { label: 'No', value: null, cls: 'ghost' }]);
    if (v2 !== 'y') return;
    D.measurements = D.measurements.filter((x) => x.id !== id);
    persist();
    toast('Deleted.');
    renderHistory();
    return;
  }
  const entry = e.target.closest('.entry[data-id]');
  if (entry) entry.classList.toggle('open');
});

// ---------------------------------------------------------------- wykres
let chartDays = 14;
document.querySelectorAll('#chart-range .chip').forEach((c) => c.addEventListener('click', () => {
  chartDays = Number(c.dataset.d);
  document.querySelectorAll('#chart-range .chip').forEach((x) => x.classList.toggle('on', x === c));
  renderChart();
}));

function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function inRange(fromK, toK) {
  return D.measurements.filter((m) => m.date >= fromK && m.date <= toK && avgOf(m));
}

/** Rysuje wykres ciśnienia lub pulsu na podanym płótnie. */
function drawChart(canvas, list, fromK, toK, mode, colors, cssW) {
  const W = cssW || canvas.clientWidth || 340;
  // Wysokość bazowa zapamiętana raz — atrybut height zmienia się niżej (× gęstość ekranu)
  if (!canvas.dataset.h) canvas.dataset.h = canvas.getAttribute('height') || '240';
  const H = Number(canvas.dataset.h) || 240;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.height = H + 'px';
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  const L = 34, R = 8, T = 8, B = 22;
  const t0 = parseDay(fromK).getTime();
  const t1 = addDays(parseDay(toK), 1).getTime();
  const pts = list.map((m) => {
    const [h, mi] = m.time.split(':').map(Number);
    const t = atMin(m.date, h * 60 + mi).getTime();
    return { m, t, a: avgOf(m) };
  });

  let lo, hi;
  if (mode === 'bp') {
    const vals = [];
    pts.forEach((p) => p.m.r.forEach((x) => { if (x.s) vals.push(x.s, x.d); }));
    // dół dopasowany do danych: ok. 10 poniżej najniższego odczytu (bez stałego 40)
    lo = Math.min(...(vals.length ? vals : [70])) - 8;
    hi = Math.max(...(vals.length ? vals : [180])) + 10;
  } else {
    const vals = pts.map((p) => p.a.p).filter(Boolean);
    lo = Math.min(...(vals.length ? vals : [60])) - 8;
    hi = Math.max(100, ...(vals.length ? vals : [100])) + 5;
  }
  lo = Math.max(0, Math.floor(lo / 10) * 10); hi = Math.ceil(hi / 10) * 10;
  const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  // siatka
  g.font = '11px sans-serif';
  g.fillStyle = colors.muted;
  g.strokeStyle = colors.grid;
  g.lineWidth = 1;
  const step = (hi - lo) > 120 ? 20 : 10;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(W - R, Y(v)); g.stroke();
    g.fillText(String(v), 2, Y(v) + 4);
  }
  const days = Math.round((t1 - t0) / 86400000);
  const every = days <= 7 ? 1 : days <= 14 ? 2 : days <= 31 ? 5 : 14;
  for (let i = 0; i < days; i++) {
    const d = addDays(parseDay(fromK), i);
    if (i % every !== 0) continue;
    const x = X(d.getTime());
    g.strokeStyle = colors.grid;
    g.beginPath(); g.moveTo(x, T); g.lineTo(x, H - B); g.stroke();
    g.fillText(d.getDate() + ' ' + MIES[d.getMonth()].slice(0, 3), x + 2, H - 6);
  }


  if (!pts.length) {
    g.fillStyle = colors.muted;
    g.font = '14px sans-serif';
    g.fillText('No readings in this period', L + 10, H / 2);
    return;
  }

  const sessCol = (s) => colors[s] || colors.dodatkowy;
  const line = (key) => {
    g.strokeStyle = colors.line; g.lineWidth = 1.3; g.beginPath();
    let first = true;
    pts.forEach((p) => {
      const v = key === 'p' ? p.a.p : p.a[key];
      if (!v) return;
      if (first) { g.moveTo(X(p.t), Y(v)); first = false; } else g.lineTo(X(p.t), Y(v));
    });
    g.stroke();
  };
  const mark = (p, v, filled) => {
    const x = X(p.t), y = Y(v), col = sessCol(p.m.session), r = 4;
    g.fillStyle = filled ? col : colors.bg;
    g.strokeStyle = col; g.lineWidth = 2;
    g.beginPath();
    if (p.m.session === 'wieczor') g.rect(x - r, y - r, r * 2, r * 2);
    else if (p.m.session === 'dodatkowy') { g.moveTo(x, y - r - 1); g.lineTo(x + r + 1, y); g.lineTo(x, y + r + 1); g.lineTo(x - r - 1, y); g.closePath(); }
    else g.arc(x, y, r, 0, Math.PI * 2);
    g.fill(); g.stroke();
  };

  // zmiany leków stałych
  medsChangesIn(fromK, toK).forEach((e) => {
    const x = X(parseDay(e.from).getTime());
    g.save(); g.setLineDash([2, 3]); g.strokeStyle = colors.meds; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, T); g.lineTo(x, H - B); g.stroke(); g.restore();
    g.fillStyle = colors.meds; g.font = 'bold 10px sans-serif'; g.fillText('med', x + 3, T + 10);
  });

  if (mode === 'bp') {
    // rozrzut między odczytami
    pts.forEach((p) => {
      const rs = p.m.r.filter((x) => x.s);
      if (rs.length < 2) return;
      g.strokeStyle = colors.spread; g.lineWidth = 3;
      const x = X(p.t);
      const sMin = Math.min(...rs.map((r) => r.s)), sMax = Math.max(...rs.map((r) => r.s));
      const dMin = Math.min(...rs.map((r) => r.d)), dMax = Math.max(...rs.map((r) => r.d));
      g.beginPath(); g.moveTo(x, Y(sMin)); g.lineTo(x, Y(sMax)); g.stroke();
      g.beginPath(); g.moveTo(x, Y(dMin)); g.lineTo(x, Y(dMax)); g.stroke();
    });
    line('s'); line('d');
    pts.forEach((p) => { mark(p, p.a.s, true); mark(p, p.a.d, false); });
  } else {
    line('p');
    pts.forEach((p) => { if (p.a.p) mark(p, p.a.p, true); });
  }
}

function chartColors(light) {
  if (light) {
    return { bg: '#ffffff', grid: '#e3e3e3', muted: '#555555', line: '#999999', spread: 'rgba(0,0,0,.18)',
      rano: '#2f6f66', wieczor: '#6b4fa0', dodatkowy: '#8a8270',
      meds: '#1f5fa8' };
  }
  return { bg: cssVar('--card'), grid: cssVar('--line'), muted: cssVar('--muted'), line: cssVar('--muted'),
    spread: 'rgba(160,170,180,.30)',
    rano: cssVar('--rano'), wieczor: cssVar('--wieczor'), dodatkowy: cssVar('--dodatkowy'),
    meds: cssVar('--low') };
}

/** Sesje rano/wieczór posortowane w czasie (bez dodatkowych). */
function regularSessions(list) {
  return list.filter((m) => m.session !== 'dodatkowy' && avgOf(m))
    .map((m) => ({ m, a: avgOf(m), t: atMin(m.date, toMin(m.time)).getTime() }))
    .sort((x, y) => x.t - y.t);
}

/** Skoki między kolejnymi sesjami rano/wieczór (przerwa do 36 h). */
function jumpsIn(list) {
  const reg = regularSessions(list);
  const out = [];
  for (let i = 1; i < reg.length; i++) {
    const p = reg[i - 1], q = reg[i];
    const hrs = (q.t - p.t) / 3600000;
    if (hrs > 36) continue;
    out.push({ p, q, ds: q.a.s - p.a.s, dd: q.a.d - p.a.d, hrs });
  }
  return out;
}

const sgn = (n) => (n > 0 ? '+' : '') + n;
const sessLabel = (x) => shortDate(x.m.date).slice(0, -5) + ' ' + SESS[x.m.session].toLowerCase() + ' ' + x.a.s + '/' + x.a.d;

function statsHtml(fromK, toK) {
  const list = inRange(fromK, toK);
  if (!list.length) return '<p class="muted">No readings in this period.</p>';
  const mean = (arr) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  const part = (f) => {
    const xs = list.filter(f).map(avgOf);
    if (!xs.length) return null;
    const ps = xs.map((x) => x.p).filter(Boolean);
    return { n: xs.length, s: mean(xs.map((x) => x.s)), d: mean(xs.map((x) => x.d)), p: ps.length ? mean(ps) : null };
  };
  const rows = [
    ['Morning', part((m) => m.session === 'rano')],
    ['Evening', part((m) => m.session === 'wieczor')],
    ['Morning and evening', part((m) => m.session !== 'dodatkowy')],
    ['Extra (separate)', part((m) => m.session === 'dodatkowy')],
  ];
  const cell = (x) => x ? '<td><b>' + x.s + '/' + x.d + '</b></td><td>' + (x.p || '–') + '</td><td>' + x.n + '</td>' : '<td>–</td><td>–</td><td>0</td>';
  let html = '<h2>Averages</h2><table class="avg"><tr><th></th><th>average</th><th>pulse</th><th>sessions</th></tr>' +
    rows.map(([l, x]) => '<tr><td>' + l + '</td>' + cell(x) + '</tr>').join('') + '</table>' +
    '<p class="small muted">Extra readings are shown separately, so they do not change the averages.</p>';

  const allS = [], allD = [];
  list.forEach((m) => m.r.forEach((x) => { if (x.s) { allS.push(x.s); allD.push(x.d); } }));
  html += '<h2 style="margin-top:14px">Range</h2><p class="small">Systolic from <b>' + Math.min(...allS) + '</b> to <b>' + Math.max(...allS) +
    '</b>, diastolic from <b>' + Math.min(...allD) + '</b> to <b>' + Math.max(...allD) + '</b> mmHg (all readings).</p>';

  const top = jumpsIn(list).filter((j) => j.ds !== 0).sort((x, y) => Math.abs(y.ds) - Math.abs(x.ds)).slice(0, 5);
  if (top.length) {
    html += '<h2 style="margin-top:14px">Differences between sessions</h2><table class="avg"><tr><th>Five largest</th><th>systolic</th><th>diastolic</th></tr>' +
      top.map((j) => '<tr><td class="small">' + sessLabel(j.p) + ' → ' + sessLabel(j.q) + '</td><td><b>' + sgn(j.ds) + '</b></td><td>' + sgn(j.dd) + '</td></tr>').join('') + '</table>';
  }

  const allR = list.reduce((n, m) => n + m.r.length, 0);
  const arrR = list.reduce((n, m) => n + m.r.filter((x) => x.a).length, 0);
  html += '<p class="small" style="margin-top:12px">Readings marked A (irregular heartbeat symbol shown by the monitor): <b>' + arrR + '</b> of ' + allR + '</p>';
  const comp = completeness(fromK < trackDayKey() ? trackDayKey() : fromK, toK);
  if (comp) html += '<p class="small">Completeness (morning + evening): <b>' + comp.pct + '%</b> (' + comp.done + ' of ' + comp.total + ')</p>';
  return html;
}

function renderChart() {
  const toK = dkey(new Date());
  const fromK = dkey(addDays(new Date(), -(chartDays - 1)));
  const list = inRange(fromK, toK);
  requestAnimationFrame(() => {
    const c = chartColors(false);
    drawChart($('chart-bp'), list, fromK, toK, 'bp', c);
    drawChart($('chart-pulse'), list, fromK, toK, 'pulse', c);
  });
  $('chart-avg').innerHTML = '<h3>Last ' + chartDays + ' days</h3>' + statsHtml(fromK, toK);
}

// ---------------------------------------------------------------- raport i dane
let repRange = '30';
document.querySelectorAll('#rep-range .chip').forEach((c) => c.addEventListener('click', () => {
  repRange = c.dataset.d;
  document.querySelectorAll('#rep-range .chip').forEach((x) => x.classList.toggle('on', x === c));
  $('rep-custom').classList.toggle('hidden', repRange !== 'custom');
  if (repRange === 'custom' && !$('rep-from').value) {
    $('rep-from').value = dkey(addDays(new Date(), -29));
    $('rep-to').value = dkey(new Date());
  }
  renderReport();
}));
['rep-from', 'rep-to'].forEach((id) => $(id).addEventListener('change', renderReport));

function repPeriod() {
  const toK = dkey(new Date());
  if (repRange === 'all') return [D.measurements.length ? D.measurements[0].date : trackDayKey(), toK];
  if (repRange === 'custom') {
    const a = $('rep-from').value || toK, b = $('rep-to').value || toK;
    return a <= b ? [a, b] : [b, a];
  }
  return [dkey(addDays(new Date(), -(Number(repRange) - 1))), toK];
}

function renderReport() {
  const [fromK, toK] = repPeriod();
  $('rep-stats').innerHTML = '<h3>' + shortDate(fromK) + ' – ' + shortDate(toK) + '</h3>' + statsHtml(fromK, toK);
  const lb = D.settings.lastBackup;
  $('backup-info').textContent = lb ? 'Last backup: ' + shortDate(dkey(new Date(lb))) : 'You have not made a backup yet.';
}

// Styl raportu do druku — ten sam na ekranie i na papierze (osobny dokument).
const PRINT_CSS = [
  '@page { size: A4; margin: 14mm 12mm; }',
  'html, body { background: #fff; color: #000; margin: 0; padding: 0; }',
  '#print { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #000; }',
  '#print h1 { font-size: 16pt; margin: 0 0 2mm; }',
  '#print h2 { font-size: 12pt; margin: 5mm 0 2mm; page-break-after: avoid; }',
  '#print h3 { font-size: 11pt; margin: 4mm 0 1.5mm; page-break-after: avoid; }',
  '#print p { margin: 1mm 0; }',
  '#print .meta { font-size: 9.5pt; color: #333; margin-bottom: 4mm; }',
  '#print table { width: 100%; border-collapse: collapse; margin: 1mm 0 2mm; }',
  '#print th, #print td { border: 0.3mm solid #999; padding: 1.2mm 1.6mm; text-align: left; vertical-align: top; }',
  '#print th { background: #eee; font-size: 9pt; }',
  '#print td.num { text-align: right; white-space: nowrap; }',
  '#print tr.missing td { color: #555; font-style: italic; }',
  '#print img { display: block; width: 100%; height: auto; border: 0.3mm solid #ccc; page-break-inside: avoid; }',
  '#print .foot { margin-top: 2mm; font-size: 8.5pt; color: #444; }',
  '#print .small { font-size: 9.5pt; } #print .muted { color: #555; }',
  '#print thead { display: table-header-group; }',
  '#print tr { page-break-inside: avoid; }',
  '#print td:first-child { white-space: nowrap; }',
].join('\n');

function medsPrintHtml(fromK, toK) {
  const start = medsFor(fromK);
  const changes = medsChangesIn(fromK, toK).filter((e) => e.from > fromK);
  if (!start && !changes.length) return '';
  return '<h2>Regular medication</h2><p>' + (start ? 'At the start of the period: ' + esc(start) + '<br>' : '') +
    changes.map((e) => 'From ' + shortDate(e.from) + ': ' + esc(e.text)).join('<br>') + '</p>';
}

function buildPrint(fromK, toK) {
  const list = inRange(fromK, toK);
  const s = D.settings;
  const comp = completeness(fromK < trackDayKey() ? trackDayKey() : fromK, toK);

  // wykres w jasnych kolorach jako obrazek
  const cv = document.createElement('canvas');
  cv.setAttribute('height', '300');
  // wykres od pierwszego pomiaru w okresie — bez pustego pola przed nim
  const firstK = list.length ? list[0].date : fromK;
  const chartFrom = firstK > fromK ? firstK : fromK;
  drawChart(cv, list, chartFrom, toK, 'bp', chartColors(true), 900);
  const img = cv.toDataURL('image/png');

  const statsTmp = document.createElement('div');
  statsTmp.innerHTML = statsHtml(fromK, toK);
  statsTmp.querySelectorAll('[class^="t-"]').forEach((el) => el.removeAttribute('class'));
  statsTmp.querySelectorAll('h2').forEach((h) => { const n = document.createElement('h3'); n.textContent = h.textContent; h.replaceWith(n); });

  const gapSlots = slots(fromK < trackDayKey() ? trackDayKey() : fromK, toK).filter((x) => x.state === 'missed' || x.state === 'explained');
  const rowsData = list.map((m) => ({ kind: 'm', date: m.date, time: m.time, m }))
    .concat(gapSlots.map((g) => ({ kind: 'g', date: g.date, time: pad(Math.floor(windowOf(g.session)[0] / 60)) + ':' + pad(windowOf(g.session)[0] % 60), g })))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  const rows = rowsData.map((x) => {
    if (x.kind === 'g') {
      const ex = D.explanations[x.g.key];
      return '<tr class="missing"><td>' + shortDate(x.date) + '</td><td>' + SESS[x.g.session] + '</td><td>–</td><td colspan="4">no reading' +
        (ex ? ', explanation: ' + esc(ex.text) : '') + '</td><td></td></tr>';
    }
    const m = x.m, a = avgOf(m);
    const rd = (r) => r ? r.s + '/' + r.d + (r.p ? ' (' + r.p + ')' : '') + (r.a ? ' <b>A</b>' : '') : '–';
    const extra = [m.sym ? 'symptoms: ' + esc(m.sym) : '', m.meds ? 'medication: ' + esc(m.meds) : '', m.notes ? esc(m.notes) : ''].filter(Boolean).join('; ');
    return '<tr><td>' + shortDate(m.date) + '</td><td>' + SESS[m.session] + '</td><td>' + esc(m.time) + '</td>' +
      '<td class="num">' + rd(m.r[0]) + '</td><td class="num">' + rd(m.r[1]) + '</td>' +
      '<td class="num">' + a.s + '/' + a.d + '</td><td class="num">' + (a.p || '–') + '</td><td>' + extra + '</td></tr>';
  }).join('');

  $('print').innerHTML =
    '<h1>Blood pressure log</h1>' +
    '<div class="meta">' + (s.name ? '<b>' + esc(s.name) + '</b> · ' : '') +
    'period: ' + shortDate(fromK) + ' – ' + shortDate(toK) + (chartFrom > fromK ? ' (readings from ' + shortDate(chartFrom) + ')' : '') + ' · generated: ' + shortDate(dkey(new Date())) + ' ' + hm(new Date()) +
    '<br>Schedule: 2 readings in the morning (about ' + esc(s.morning) + ') and 2 in the evening (about ' + esc(s.evening) + ').' +
    (comp ? ' Completeness: ' + comp.pct + '% (' + comp.done + ' of ' + comp.total + ' sessions).' : '') + '</div>' +
    medsPrintHtml(fromK, toK) +
    '<h2>Summary</h2>' + statsTmp.innerHTML +
    '<h2>Chart</h2><img src="' + img + '" alt="chart"><div class="foot">Blue dashed line “med”: change of regular medication.</div>' +
    '<h2>All readings</h2>' +
    '<table><thead><tr><th>Date</th><th>Session</th><th>Time</th><th>Reading 1<br>(pulse)</th><th>Reading 2<br>(pulse)</th><th>Average</th><th>Avg. pulse</th><th>Symptoms / medication / notes</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="8">No readings in this period.</td></tr>') + '</tbody></table>' +
    '<div class="foot">Values in mmHg, pulse in beats per minute. This is a record of readings entered by the user. The app does not assess them.<br><b>A</b>: the monitor showed the irregular heartbeat symbol during the reading.</div>';
}

$('print-btn').addEventListener('click', async () => {
  if (!(await confirmSensitive('PDF report'))) return;
  const [fromK, toK] = repPeriod();
  buildPrint(fromK, toK);
  const title = 'Pressure Ledger ' + fromK + ' – ' + toK;
  if (window.Android && typeof A.printHtml === 'function') {
    (pickerOpen = true, A).printHtml(title, '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(title) +
      '</title><style>' + PRINT_CSS + '</style></head><body><div id="print">' + $('print').innerHTML + '</div></body></html>');
  } else {
    setTimeout(() => (pickerOpen = true, A).print(title), 150);
  }
});

// szyfrowanie kopii (AES-256-GCM, PBKDF2-SHA256) — format zgodny z Crypto.java
const b64e = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const b64d = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
async function webKey(pw, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptText(pw, text) {
  if (window.Android) return A.encrypt(pw, text);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await webKey(pw, salt, 200000), new TextEncoder().encode(text));
  return JSON.stringify({ format: 'cisnienie-szyfr-1', kdf: 'PBKDF2-SHA256', iter: 200000, salt: b64e(salt), iv: b64e(iv), data: b64e(data) });
}
async function decryptText(pw, payload) {
  if (window.Android) return A.decrypt(pw, payload);
  try {
    const o = JSON.parse(payload);
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(o.iv) }, await webKey(pw, b64d(o.salt), o.iter || 200000), b64d(o.data));
    return new TextDecoder().decode(out);
  } catch (e) { return ''; }
}

// eksport
let pendingExportKind = null;

const SENSITIVE = '<p>This file contains your blood pressure readings and will be <b>readable by anyone</b> who opens it. ' +
  'Save it somewhere safe and be careful who you send it to.</p>';
async function confirmSensitive(what) {
  const v = await ask(what, SENSITIVE, [{ label: 'I understand, continue', value: 'y' }, { label: 'Cancel', value: null, cls: 'ghost' }]);
  return v === 'y';
}

function csvField(v) {
  const s = String(v == null ? '' : v);
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function buildCsv() {
  const head = ['id', 'data', 'godzina', 'pora', 'skurczowe_1', 'rozkurczowe_1', 'puls_1', 'skurczowe_2', 'rozkurczowe_2', 'puls_2',
    'skurczowe_sr', 'rozkurczowe_sr', 'puls_sr', 'objawy', 'leki', 'uwagi', 'leki_stale', 'arytmia_1', 'arytmia_2'];
  const lines = [head.join(';')];
  D.measurements.forEach((m) => {
    const a = avgOf(m) || {};
    const r1 = m.r[0] || {}, r2 = m.r[1] || {};
    lines.push([m.id, m.date, m.time, m.session, r1.s, r1.d, r1.p, r2.s, r2.d, r2.p, a.s, a.d, a.p, m.sym, m.meds, m.notes, m.medsFixed || medsFor(m.date), r1.a ? 'tak' : '', r2.a ? 'tak' : '']
      .map(csvField).join(';'));
  });
  return '﻿' + lines.join('\r\n') + '\r\n';
}

async function exportCsv() {
  if (!(await confirmSensitive('CSV export'))) return;
  pendingExportKind = 'csv';
  pickerOpen = true;
  A.exportFile('pressure-ledger-' + dkey(new Date()) + '.csv', 'text/csv', buildCsv());
}
async function exportJson() {
  const res = await askForm('Backup',
    '<p class="small">Recommended: a backup <b>encrypted with a password</b>. Without the password nobody can read it, <b>not even you</b>, so remember it or keep it somewhere safe.</p>' +
    '<input type="password" data-k="p1" placeholder="password (at least 6 characters)" autocomplete="new-password" style="margin-top:6px">' +
    '<input type="password" data-k="p2" placeholder="repeat password" autocomplete="new-password" style="margin-top:8px">',
    [{ label: 'Encrypt and save', value: 'enc', check: (v) => {
        if ((v.p1 || '').length < 6) { toast('Password: at least 6 characters.'); return false; }
        if (v.p1 !== v.p2) { toast('The passwords do not match.'); return false; }
        return true; } },
     { label: 'Without a password', value: 'plain', cls: 'ghost' }]);
  if (!res.value) return;
  const json = JSON.stringify(D, null, 1);
  if (res.value === 'plain') {
    if (!(await confirmSensitive('Backup without a password'))) return;
    pendingExportKind = 'json';
    pickerOpen = true;
    A.exportFile('pressure-ledger-backup-' + dkey(new Date()) + '.json', 'application/json', json);
    return;
  }
  toast('Encrypting…');
  const enc = await encryptText(res.vals.p1, json);
  if (!enc) { toast('Encryption failed.'); return; }
  pendingExportKind = 'json';
  pickerOpen = true;
  A.exportFile('pressure-ledger-backup-encrypted-' + dkey(new Date()) + '.json', 'application/json', enc);
}
$('exp-csv').addEventListener('click', () => exportCsv());
$('exp-json').addEventListener('click', () => exportJson());

window.onExportDone = function (ok) {
  if (!D) return;
  if (ok) {
    if (pendingExportKind === 'json') { D.settings.lastBackup = new Date().toISOString(); persist(); }
    toast(pendingExportKind === 'json' ? 'Backup saved.' : 'CSV file saved.');
  } else {
    toast('The file was not saved.');
  }
  pendingExportKind = null;
  if (currentView === 'zapis') renderHome();
  if (currentView === 'raport') renderReport();
};

// import
$('imp-btn').addEventListener('click', () => { pickerOpen = true; A.importFile(); });

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const sep = firstLine.indexOf(';') >= 0 ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((x) => x !== '')) rows.push(row); }
  return rows;
}

function measurementsFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const h = rows[0].map((x) => x.trim().toLowerCase());
  const col = (name) => h.indexOf(name);
  const need = ['data', 'godzina', 'skurczowe_1', 'rozkurczowe_1'];
  if (!need.every((n) => col(n) >= 0)) return null;
  const n = (row, name) => { const i = col(name); if (i < 0) return null; const v = parseInt(row[i], 10); return isNaN(v) ? null : v; };
  const t = (row, name) => { const i = col(name); return i < 0 ? '' : (row[i] || '').trim(); };
  return rows.slice(1).map((row) => {
    const r = [{ s: n(row, 'skurczowe_1'), d: n(row, 'rozkurczowe_1'), p: n(row, 'puls_1') }];
    if (n(row, 'skurczowe_2')) r.push({ s: n(row, 'skurczowe_2'), d: n(row, 'rozkurczowe_2'), p: n(row, 'puls_2') });
    if (t(row, 'arytmia_1') === 'tak') r[0].a = true;
    if (r[1] && t(row, 'arytmia_2') === 'tak') r[1].a = true;
    const sess = t(row, 'pora');
    return {
      id: t(row, 'id') || uid(),
      date: t(row, 'data'),
      time: t(row, 'godzina'),
      session: SESS[sess] ? sess : 'dodatkowy',
      r,
      sym: t(row, 'objawy'), meds: t(row, 'leki'), notes: t(row, 'uwagi'), medsFixed: t(row, 'leki_stale'),
      created: new Date().toISOString(),
    };
  }).filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.date) && /^\d{2}:\d{2}$/.test(m.time) && m.r[0].s && m.r[0].d);
}

window.onImportData = async function (text) {
  if (text == null || !D) return;
  if (!text) { toast('The file could not be read.'); return; }
  let incoming = null, expl = {}, kind = '', medsIn = [];
  let trimmed = text.replace(/^﻿/, '').trim();
  const pinCopy = trimmed.indexOf('"pressure-ledger-pin-1"') > 0;
  if (pinCopy || trimmed.indexOf('"cisnienie-szyfr-1"') > 0) {
    const res = await askForm(pinCopy ? 'Copy protected with a PIN' : 'Encrypted backup', '<input type="password" data-k="pw" placeholder="' + (pinCopy ? 'PIN used when the copy was made' : 'backup password') + '">',
      [{ label: 'Decrypt', value: 'y' }, { label: 'Cancel', value: null, cls: 'ghost' }]);
    if (res.value !== 'y') return;
    toast('Decrypting…');
    const plain = await decryptText(res.vals.pw || '', trimmed);
    if (!plain) { toast(pinCopy ? 'Wrong PIN or damaged file.' : 'Wrong password or damaged file.'); return; }
    trimmed = plain.trim();
  }
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (Array.isArray(obj.measurements)) { incoming = obj.measurements; expl = obj.explanations || {}; medsIn = Array.isArray(obj.meds) ? obj.meds : []; kind = 'the backup'; }
      if (obj.trackFrom && obj.trackFrom < D.trackFrom) D.trackFrom = obj.trackFrom;
    } catch (e) { incoming = null; }
  } else {
    incoming = measurementsFromCsv(trimmed);
    kind = 'the CSV file';
  }
  if (!incoming) { toast('This does not look like a file from this app.'); return; }
  const have = new Set(D.measurements.map((m) => m.id));
  const fresh = incoming.filter((m) => m && m.id && !have.has(m.id) && Array.isArray(m.r));
  const v = await ask('Import data?', '<p>In ' + kind + ': <b>' + incoming.length + '</b> readings, new ones: <b>' + fresh.length + '</b>. ' +
    'Readings already on the phone will be skipped. Nothing will be deleted.</p>', [
    { label: 'Import', value: 'y' }, { label: 'Cancel', value: null, cls: 'ghost' }]);
  if (v !== 'y') return;
  D.measurements = D.measurements.concat(fresh);
  Object.keys(expl).forEach((k) => { if (!D.explanations[k]) D.explanations[k] = expl[k]; });
  medsIn.forEach((e) => { if (!D.meds.some((x) => x.from === e.from && x.text === e.text)) D.meds.push(e); });
  persist();
  toast('Imported ' + fresh.length + ' new readings.');
  renderReport();
};

// ---------------------------------------------------------------- ustawienia
function applyTheme() {
  document.documentElement.setAttribute('data-theme', D.settings.theme === 'light' ? 'light' : 'dark');
}

function renderSettings() {
  const s = D.settings;
  $('st-remind').checked = !!s.remind;
  $('st-morning').value = s.morning;
  $('st-evening').value = s.evening;
  $('st-nag').value = String(s.nag);
  $('st-theme').value = s.theme;
  $('st-name').value = s.name || '';
  $('st-mode').value = s.mode;
  $('st-autocopy').checked = !!s.autoCopy;
  $('st-lock').value = String(s.autolock);
  document.querySelectorAll('.switch').forEach(switchLabel);
  renderMeds();
  renderPerm();
  renderTestTools();
}

function renderPerm() {
  let st = {};
  try { st = JSON.parse(A.status()); } catch (e) { st = {}; }
  const box = $('perm-status');
  box.innerHTML =
    '<div class="' + (st.notifications ? 'ok-dot' : 'bad-dot') + '">Notifications: ' + (st.notifications ? 'on' : 'OFF') +
    (st.notifications ? '' : ' <button class="link" id="fix-notif">turn on</button>') + '</div>' +
    '<div class="' + (st.exact ? 'ok-dot' : 'bad-dot') + '">Reminder timing: ' + (st.exact ? 'exact' : 'may be late') +
    (st.exact ? '' : ' <button class="link" id="fix-exact">fix</button>') + '</div>';
  if ($('fix-notif')) $('fix-notif').onclick = () => A.requestNotifications();
  if ($('fix-exact')) $('fix-exact').onclick = () => A.openExactAlarmSettings();
  $('version').textContent = 'Version: ' + (st.version || '?');
  const next = $('next-reminder');
  if (!D.settings.remind) next.textContent = 'Reminders are off.';
  else if (st.nextAt) {
    const d = new Date(st.nextAt);
    const day = dkey(d) === dkey(new Date()) ? 'today' : dkey(d) === dkey(addDays(new Date(), 1)) ? 'tomorrow' : shortDate(dkey(d));
    next.innerHTML = 'Next reminder: <b>' + day + ' ' + hm(d) + '</b> (' + (st.nextSession === 'lek' ? 'water and medicine' : (SESS[st.nextSession] || '').toLowerCase()) + ')';
  } else next.textContent = 'Next reminder: none planned (check permissions).';
}

function saveSettings() {
  const s = D.settings;
  s.remind = $('st-remind').checked;
  s.morning = $('st-morning').value || DEFAULTS.morning;
  s.evening = $('st-evening').value || DEFAULTS.evening;
  if (toMin(s.evening) - toMin(s.morning) < 120) {
    toast('The evening reading must be at least 2 hours after the morning one.');
    s.evening = DEFAULTS.evening;
    if (toMin(s.evening) - toMin(s.morning) < 120) s.morning = DEFAULTS.morning;
  }
  s.nag = Number($('st-nag').value) || 15;
  s.theme = $('st-theme').value;
  s.name = $('st-name').value.trim();
  s.mode = $('st-mode').value === 'lagodny' ? 'lagodny' : 'ostry';
  s.autoCopy = $('st-autocopy').checked;
  s.autolock = Number($('st-lock').value);
  applyTheme();
  persist();
  pushSchedule();
  renderSettings();
}
['st-remind', 'st-morning', 'st-evening', 'st-nag', 'st-theme', 'st-name', 'st-mode', 'st-lock']
  .forEach((id) => $(id).addEventListener('change', saveSettings));
$('test-notif').addEventListener('click', () => { A.testNotification(); toast('Sent. If nothing arrived, check the settings below.'); });
$('open-settings').addEventListener('click', () => A.openAppSettings());

function switchLabel(sw) {
  const lab = sw.nextElementSibling;
  if (lab && lab.classList.contains('sw-state')) lab.textContent = sw.checked ? 'on' : 'off';
}
document.querySelectorAll('.switch').forEach((sw) => sw.addEventListener('change', () => switchLabel(sw)));

$('st-autocopy').addEventListener('change', () => {
  saveSettings();
  toast($('st-autocopy').checked ? 'Second copy is on. It opens with your PIN.' : 'Second copy is off and deleted.');
});

// ---------------------------------------------------------------- narzędzia wersji TEST
function isTestBuild() {
  try { return /\.test$/.test(JSON.parse(A.status()).package || ''); } catch (e) { return false; }
}

function fakeData(days) {
  const out = [];
  const today = new Date();
  for (let i = days; i >= 1; i--) {
    const k = dkey(addDays(today, -i));
    [['rano', 7], ['wieczor', 20]].forEach(([sess, h]) => {
      if (Math.random() < 0.08) return; // czasem dziura
      const base = sess === 'rano' ? 125 + Math.round(Math.random() * 45) : 135 + Math.round(Math.random() * 60);
      const r = [0, 1].map(() => { const s = base + Math.round(Math.random() * 20 - 10); return { s, d: Math.round(s * 0.6 + Math.random() * 12 - 4), p: 60 + Math.round(Math.random() * 30) }; });
      out.push({ id: 'test' + k.replace(/-/g, '') + sess, date: k, time: pad(h) + ':' + pad(Math.floor(Math.random() * 50)), session: sess, r,
        sym: base > 180 ? 'headache' : '', meds: '', medsFixed: 'Medicine A', notes: 'fictional data', created: new Date().toISOString() });
    });
  }
  return out;
}

function renderTestTools() {
  const box = $('test-tools');
  if (!isTestBuild()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('test-fill').onclick = async () => {
    const v = await ask('Fill with test data?', '<p>Adds fictional readings from the last 30 days and moves the start date back so that gaps appear.</p>', [
      { label: 'Fill', value: 'y' }, { label: 'Cancel', value: null, cls: 'ghost' }]);
    if (v !== 'y') return;
    const have = new Set(D.measurements.map((m) => m.id));
    D.measurements = D.measurements.concat(fakeData(30).filter((m) => !have.has(m.id)));
    D.trackFrom = addDays(new Date(), -31).toISOString();
    if (!D.meds.length) D.meds.push({ from: dkey(addDays(new Date(), -12)), text: 'Medicine A', at: new Date().toISOString() });
    persist(); pushSchedule();
    toast('Test data loaded.');
    show('zapis'); checkMissed();
  };
  $('test-clear').onclick = async () => {
    const v1 = await ask('Clear ALL data?', '<p>Readings, explanations, medication and settings in this TEST app.</p>', [
      { label: 'Clear', value: 'y', cls: 'danger' }, { label: 'Cancel', value: null, cls: 'ghost' }]);
    if (v1 !== 'y') return;
    const v2 = await ask('Are you sure?', '<p>This cannot be undone.</p>', [
      { label: 'Yes, clear', value: 'y', cls: 'danger' }, { label: 'No', value: null, cls: 'ghost' }]);
    if (v2 !== 'y') return;
    D = null; loadData(); persist(); applyTheme(); pushSchedule(); syncNative();
    toast('Cleared.');
    show('zapis');
  };
}

// ---------------------------------------------------------------- PIN i blokada
const pinDigits = (el) => { el.value = el.value.replace(/\D/g, '').slice(0, 12); };
const lockMsg = (t) => { const e = $('lock-msg'); if (e) e.textContent = t; };
/** Liczenie klucza trwa chwilę i zatrzymuje ekran, więc najpierw pozwól narysować komunikat. */
const afterPaint = () => new Promise((r) => setTimeout(r, 60));

function pinProblem(a, b) {
  if (!/^\d{4,12}$/.test(a || '')) return 'PIN: at least 4 digits.';
  if (a !== b) return 'The PINs do not match.';
  return '';
}

function showLock() {
  document.body.classList.add('locked');
  const state = A.lockState();
  const box = $('lock-box');
  if (state !== 'locked') {
    box.innerHTML = '<h1>Set a PIN</h1>' +
      '<p class="muted">At least 4 digits. It protects your readings.</p>' +
      '<label for="pin1">PIN</label><input type="password" id="pin1" inputmode="numeric" autocomplete="new-password">' +
      '<label for="pin2">Repeat the PIN</label><input type="password" id="pin2" inputmode="numeric" autocomplete="new-password">' +
      '<p class="lock-note">The PIN cannot be recovered. Remember it, or write it down and keep it somewhere safe.</p>' +
      '<p id="lock-msg" role="status"></p><button class="btn" id="pin-go">Start</button>';
    $('pin-go').onclick = setupPin;
  } else {
    box.innerHTML = '<h1>Pressure Ledger</h1>' +
      '<label for="pin1">PIN</label><input type="password" id="pin1" inputmode="numeric" autocomplete="current-password">' +
      '<p id="lock-msg" role="status"></p><button class="btn" id="pin-go">Open</button>' +
      '<button class="link" id="pin-forgot">I forgot my PIN</button>';
    $('pin-go').onclick = unlockPin;
    $('pin-forgot').onclick = forgotPin;
  }
  box.querySelectorAll('input').forEach((el, i, all) => {
    el.addEventListener('input', () => { pinDigits(el); lockMsg(''); });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (all[i + 1]) all[i + 1].focus(); else $('pin-go').click();
    });
  });
}

async function setupPin() {
  const pin = $('pin1').value, bad = pinProblem(pin, $('pin2').value);
  if (bad) return lockMsg(bad);
  $('pin-go').disabled = true;
  lockMsg('One moment…');
  await afterPaint();
  loadData(); // dane sprzed wprowadzenia PIN-u, jeśli jakieś były
  let ok = false;
  try { ok = A.setPin(pin, JSON.stringify(D)); } catch (e) { ok = false; }
  if (!ok) { D = null; $('pin-go').disabled = false; return lockMsg('The PIN could not be saved. Please try again.'); }
  enterApp();
}

async function unlockPin() {
  const pin = $('pin1').value;
  if (!pin) return;
  $('pin-go').disabled = true;
  lockMsg('Checking…');
  await afterPaint();
  let ok = false;
  try { ok = A.unlock(pin); } catch (e) { ok = false; }
  if (!ok) {
    $('pin-go').disabled = false;
    $('pin1').value = '';
    $('pin1').focus();
    return lockMsg('Wrong PIN.');
  }
  loadData();
  enterApp();
}

async function forgotPin() {
  const a = await ask('Forgotten PIN', '<p>The PIN cannot be recovered, and the readings cannot be opened without it.</p>' +
    '<p>You can delete everything in the app and start again with a new PIN. If you have a backup file, you can restore it afterwards.</p>', [
    { label: 'Delete and start again', value: 'y', cls: 'danger' }, { label: 'Try the PIN again', value: null, cls: 'ghost' }]);
  if (a !== 'y') return;
  const b = await ask('Are you sure?', '<p>All readings in this app will be deleted. This cannot be undone.</p>', [
    { label: 'Yes, delete', value: 'y', cls: 'danger' }, { label: 'No', value: null, cls: 'ghost' }]);
  if (b !== 'y') return;
  A.wipe();
  try { A.syncDone('[]'); } catch (e) { /* podgląd */ }
  restart();
}

async function changePin() {
  const f = (k, t, ac) => '<label class="small muted">' + t + '</label><input type="password" inputmode="numeric" data-k="' + k + '" autocomplete="' + ac + '" style="margin-bottom:8px">';
  const res = await askForm('Change PIN', f('old', 'Current PIN', 'current-password') + f('n1', 'New PIN (at least 4 digits)', 'new-password') + f('n2', 'Repeat the new PIN', 'new-password') +
    '<p class="small muted">The PIN cannot be recovered. Remember it, or write it down and keep it somewhere safe.</p>', [
    { label: 'Change', value: 'y', check: (v) => { const bad = pinProblem(v.n1, v.n2); if (bad) toast(bad); return !bad; } },
    { label: 'Cancel', value: null, cls: 'ghost' }]);
  if (res.value !== 'y') return;
  toast('One moment…');
  await afterPaint();
  if (!A.unlock(res.vals.old || '')) { toast('The current PIN is wrong. Nothing was changed.'); return; }
  toast(A.setPin(res.vals.n1, JSON.stringify(D)) ? 'PIN changed.' : 'The PIN could not be changed. The old one still works.');
}

/** Ponowne wczytanie strony usuwa odczytane dane z pamięci i z ekranu. */
function restart() {
  D = null;
  document.body.classList.add('locked');
  try { sessionStorage.setItem('no-splash', '1'); } catch (e) { /* bez znaczenia */ }
  location.reload();
}
function lockApp() { A.lockNow(); restart(); }

let hiddenAt = 0;
let pickerOpen = false; // okno wyboru pliku albo druku też chowa aplikację
function goHidden() { if (D && !hiddenAt) hiddenAt = Date.now(); }
/** true = aplikacja właśnie się zablokowała */
function backFromHidden() {
  const min = D ? Number(D.settings.autolock) : 0;
  const limit = pickerOpen && min ? Math.max(min, 10) : min;
  const late = D && hiddenAt && min && Date.now() - hiddenAt >= limit * 60000;
  hiddenAt = 0;
  pickerOpen = false;
  if (late) lockApp();
  return !!late;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) goHidden(); else backFromHidden(); });
window.onPauseApp = goHidden;
$('pin-change').addEventListener('click', changePin);
$('lock-now').addEventListener('click', lockApp);

// ---------------------------------------------------------------- start
window.onResumeApp = function () {
  if (!D || backFromHidden()) return;
  syncNative(); // przy każdym otwarciu przypomnienia są planowane od nowa
  if (currentView === 'zapis') renderHome();
  if (currentView === 'ustawienia') renderPerm();
  checkMissed();
};

function enterApp() {
  $('lock-box').innerHTML = '';
  document.body.classList.remove('locked');
  applyTheme();
  pushSchedule();
  syncNative();
  resetForm();
  show('zapis');
  checkMissed();
}

showLock();
// ekran startowy: ok. 1,6 s albo do stuknięcia
(function splash() {
  const el = $('splash');
  if (!el) return;
  try { if (sessionStorage.getItem('no-splash')) { sessionStorage.removeItem('no-splash'); el.remove(); return; } } catch (e) { /* pokaż */ }
  try { const v = JSON.parse(A.status()).version; if (v) $('sp-ver').textContent = 'version ' + v; } catch (e) { /* podgląd */ }
  const hide = () => { if (el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 500); };
  el.addEventListener('click', hide);
  // Odliczanie startuje dopiero po pierwszym narysowaniu ekranu — na wolniejszym telefonie
  // WebView rusza dłużej i ekran startowy znikał, zanim w ogóle się pokazał.
  const start = () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(hide, 1800)));
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
setInterval(() => { if (!D) return; if (currentView === 'zapis' && !document.activeElement.matches('input,textarea')) renderHome(); else tickClock(); }, 30000);
