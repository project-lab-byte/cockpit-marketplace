import { parseCSV, normalize, anonymizeMatrix, scopeWms, isWmsHeader, MARKETPLACE, dayStart, DAY } from './parser.js';
import { treatSap, sapIndex, sapRecords, isSapHeader, remKey } from './sap.js';
import { readXlsx, isZip } from './xlsx.js';
import { applySla, refNow, summarize, groupBy, median, quantile, mean, stageTimes, pipelineStage, PIPELINE_ORDER, SLA_TARGET, addDays } from './metrics.js';
import { fetchPublished, publish, checkToken, getToken, saveToken, clearToken, extractionTime, freshness, ago, FRESH } from './publish.js';
import { requireLogin, logout, displayName } from './auth.js';
import { columnChart, lineChart, hbarChart, heatmap, sparkline, fmtInt, fmtPct, fmtNum, fmtHours, showTip, hideTip } from './charts.js';

// ---------------------------------------------------------------- estado
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const LS = (k, v) => (v === undefined ? JSON.parse(localStorage.getItem('cm-' + k) || 'null') : localStorage.setItem('cm-' + k, JSON.stringify(v)));

const state = {
  all: [], now: 0, source: null,
  view: 'overview',
  rule: LS('rule') || 'corridos',
  preset: 'all', from: null, to: null,
  sel: { canal: null, op: null, transp: null }, // Set ou null (= todos)
  sap: null, // ZSD377 tratada { cols, rows }
  options: {},
  cap: LS('cap') || { wd: 1500, sat: 700, sun: 0 },
  weekStart: null,
  backlogMode: 'overdue',
  backlogSearch: '',
};

const COLORS = {
  ok: 'var(--good)', late: 'var(--serious)', open: 'var(--neutral-fill)', overdue: 'var(--critical)',
};
const STATE_LABEL = { ok: 'Expedido no prazo', late: 'Expedido fora do prazo', open: 'Em aberto no prazo', overdue: 'Em aberto atrasado' };
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const VIEWS = {
  overview: ['Visão geral', 'Pedidos marketplace · data de referência: <b>Emitido em</b> · SLA D+2 (48h)'],
  channels: ['Canais de venda', 'Pedidos, faturamento e SLA D+2 por canal (Equipe Vendas da ZSD377) · data de referência: <b>Emitido em</b>'],
  sla: ['SLA D+2', 'Cumprimento do prazo de expedição de 2 dias a partir da emissão'],
  capacity: ['Expedição & Capacidade', 'Volume expedido por dia frente à capacidade da operação e à demanda que vence em D+2'],
  carriers: ['Transportadoras', 'Desempenho e carteira por transportadora'],
  ops: ['Operação & Etapas', 'Tempos de cada etapa do WMS, operações (classificação) e perfil de pedidos'],
  backlog: ['Backlog & Atrasos', 'Pedidos em aberto, aging e lista acionável de atrasos'],
  data: ['Base & Metodologia', 'Tratamento da base, qualidade dos dados e definições dos indicadores'],
};

const d2 = (t) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const d3 = (t) => new Date(t).toLocaleDateString('pt-BR');
const dt = (t) => (t == null ? '–' : new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }));
const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dn = (v) => (v == null ? '–' : 'D+' + fmtNum(v, 1));
const shortCarrier = (s) => s.replace(/\b(TRANSPORTES?|TRANSPORTADORA|RODOVIARIOS?|LTDA\.?|LT|E ENCOMENDAS|URGENTES|E LOGISTICA|S\/?A|ME|INTERNACIONAIS|EXPRESS|CARGAS AEREAS)\b/g, '').replace(/[-.]/g, ' ').replace(/\s+/g, ' ').trim() || s;

function tt(title, rows) {
  return `<div class="tt-title">${title}</div>` + rows.map(([c, l, v]) => `<div class="tt-row"><span>${c ? `<i style="background:${c}"></i>` : ''}${l}</span><b>${v}</b></div>`).join('');
}
function otdDot(v) {
  if (v == null) return '';
  const cls = v >= SLA_TARGET ? 'good' : v >= SLA_TARGET - 0.05 ? 'warn' : 'bad';
  return `<span class="badge dot ${cls}" title="${v >= SLA_TARGET ? 'Na meta' : v >= SLA_TARGET - 0.05 ? 'Atenção' : 'Abaixo da meta'}"></span>`;
}
function otdBadge(v) {
  if (v == null) return '';
  const cls = v >= SLA_TARGET ? 'good' : v >= SLA_TARGET - 0.05 ? 'warn' : 'bad';
  const txt = v >= SLA_TARGET ? 'Na meta' : v >= SLA_TARGET - 0.05 ? 'Atenção' : 'Abaixo da meta';
  return `<span class="badge ${cls}">${txt}</span>`;
}
const ICON_SHEET = '<svg class="ico-sheet" viewBox="0 0 32 32" aria-hidden="true"><path d="M8 3h11l7 7v17a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#1d7a46"/><path d="M19 3v5a2 2 0 0 0 2 2h5z" fill="#5fbf86"/><path d="M11.5 15l3.2 4.5-3.4 4.5h2.6l2.1-3 2.1 3h2.6l-3.4-4.5 3.2-4.5h-2.6l-1.9 2.8-1.9-2.8z" fill="#fff"/></svg>';
const legend = (items) => `<div class="legend">${items.map(([c, l, line]) => `<span><i class="${line ? 'line' : ''}" style="background:${c}"></i>${l}</span>`).join('')}</div>`;

// ---------------------------------------------------------------- carga de dados
const DB = 'cockpit-marketplace', STORE = 'base';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) { const db = await idb(); return new Promise((res) => { const q = db.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); }
async function idbSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }

/**
 * Origem da base ao abrir o painel:
 *  1. a base PUBLICADA para o time (data/publicado/marketplace.json), sempre que existir;
 *  2. uma base importada neste navegador e ainda não publicada, se for mais nova que a publicada;
 *  3. data/dataset.json (uso local, npm run build:data).
 */
async function loadInitial() {
  const pub = await fetchPublished();
  let saved = null;
  try { saved = await idbGet('dataset'); } catch (e) { console.warn('IndexedDB indisponível', e); }
  const localNewer = saved?.matrix && saved.meta?.unpublished && (!pub || (saved.meta.loadedAt || 0) > (pub.meta.publishedAt || 0));
  if (localNewer) return ingest(saved.matrix, saved.meta, saved.sap);
  if (pub) return ingest(pub.matrix, { ...pub.meta, origin: 'published' }, pub.sap);
  if (saved?.matrix) return ingest(saved.matrix, saved.meta, saved.sap);
  try {
    const r = await fetch('data/dataset.json', { cache: 'no-store' });
    if (r.ok) { const j = await r.json(); return ingest(j.matrix, { ...j.meta, origin: 'build' }, j.sap); }
  } catch (e) { /* sem base */ }
  showEmpty();
}

const decodeText = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); } };

/**
 * Importa um ou mais arquivos: a extração do WMS (.csv) e/ou a ZSD377 do SAP (.xlsx ou .csv).
 * O tipo é reconhecido pelo cabeçalho; o arquivo que não vier mantém a versão já carregada.
 */
async function handleFiles(list) {
  const files = [...list];
  if (!files.length) return;
  $('#loading').hidden = false;
  try {
    let matrix = state.matrix || null, sap = state.sap || null;
    const meta = { ...(state.source || {}) };
    ['rows', 'publishedAt', 'publishedBy'].forEach((k) => delete meta[k]);
    const done = [];
    for (const file of files) {
      const buf = await file.arrayBuffer();
      const m = isZip(buf) ? await readXlsx(buf) : parseCSV(decodeText(buf));
      if (!m.length) throw new Error(`"${file.name}" está vazio.`);
      if (isSapHeader(m[0])) {
        const t = treatSap(m);
        if (!t.kept) throw new Error(`a ZSD377 "${file.name}" não tem linhas de Marketplace 1/2/3 nos centros B123/B125.`);
        sap = { cols: t.cols, rows: t.rows };
        Object.assign(meta, { sapFile: file.name, sapTotalRows: t.total, sapExtractedAt: file.lastModified || Date.now() });
        done.push(`ZSD377: ${fmtInt(t.kept)} linhas marketplace`);
      } else if (isWmsHeader(m[0])) {
        const sc = scopeWms(anonymizeMatrix(m));
        if (!sc.kept) throw new Error(`a extração "${file.name}" não tem pedidos dos centros marketplace.`);
        matrix = sc.matrix;
        Object.assign(meta, { file: file.name, totalRows: sc.total });
        delete meta.extractedAt;
        done.push(`WMS: ${fmtInt(sc.total)} linhas`);
      } else throw new Error(`"${file.name}" não parece ser a extração do WMS nem a ZSD377.`);
    }
    if (!matrix) {
      state.sap = sap;
      alert('ZSD377 lida. Agora carregue também a extração do Senior WMS para cruzar as Remessas.');
      return;
    }
    Object.assign(meta, { loadedAt: Date.now(), unpublished: true, origin: 'local' });
    if (!ingest(matrix, meta, sap)) return;
    await idbSet('dataset', { matrix, sap, meta }).catch((e) => console.warn(e));
    toast(done.join(' · ') + (sap ? '' : ' — carregue a ZSD377 para ver os canais'));
    openPublish(true);
  } catch (e) {
    alert('Não foi possível ler o arquivo: ' + e.message);
  } finally { $('#loading').hidden = true; }
}

/**
 * Monta a base do painel. Marketplace = remessa presente na ZSD377 tratada (Marketplace 1/2/3, centros
 * B123/B125) ou, sem correspondência no SAP, Canal de Venda = MARKETPLACE no WMS.
 */
function ingest(matrix, meta = {}, sap = null) {
  matrix = scopeWms(anonymizeMatrix(matrix)).matrix; // garante escopo e privacidade também em bases antigas
  state.matrix = matrix;
  state.sap = sap?.rows?.length ? sap : null;
  const idx = sapIndex(state.sap);
  const recs = normalize(matrix);
  const kept = [], pubRows = [matrix[0]], seen = new Set();
  state.wmsKeys = new Set();
  recs.forEach((r, i) => {
    const key = remKey(r.pedido);
    state.wmsKeys.add(key);
    const s = idx.get(key);
    if (!s && r.canal !== MARKETPLACE) return;
    r.wmsCanal = r.canal;
    r.canal = s ? s.canal : 'Não identificado';
    r.esc = s ? s.esc : '–';
    r.valor = s && !seen.has(key) ? s.valor : 0; // valor da remessa conta uma vez
    r.sapStatus = s ? s.sapStatus : '';
    r.viaSap = !!s;
    seen.add(key);
    kept.push(r);
    pubRows.push(matrix[i + 1]);
  });
  state.all = kept;
  state.pubMatrix = pubRows; // o que vai para a base publicada: só os pedidos marketplace
  state.now = refNow(state.all);
  state.source = { ...meta, totalRows: meta.totalRows ?? matrix.length - 1, rows: state.all.length, extractedAt: meta.extractedAt || extractionTime(meta.file, state.now) };
  if (!state.all.length) { showEmpty(); alert('Nenhum pedido marketplace nesta base. Carregue a extração do WMS e a ZSD377 do mesmo período.'); return false; }
  // opções dos filtros
  const count = (k) => { const m = new Map(); state.all.forEach((r) => m.set(r[k], (m.get(r[k]) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]).map(([value, n]) => ({ value, n })); };
  state.options = { canal: count('canal'), op: count('op'), transp: count('transp') };
  const saved = LS('filters');
  const keep = (k, arr) => (arr ? new Set(arr.filter((v) => state.options[k].some((o) => o.value === v))) : null);
  ['canal', 'op', 'transp'].forEach((k) => { state.sel[k] = saved ? keep(k, saved[k]) : null; if (state.sel[k] && !state.sel[k].size) state.sel[k] = null; });
  state.preset = (saved && saved.preset) || 'all';
  if (state.preset === 'custom' && saved.from) { state.from = saved.from; state.to = saved.to; } else applyPreset(state.preset);
  state.weekStart = weekOf(state.now);
  applySla(state.all, state.rule, state.now);
  $('#empty').hidden = true;
  $('#filters').hidden = false;
  $('#fCanalWrap').hidden = !state.sap;
  $('#srcInfo').innerHTML = `<b>${esc(meta.file || 'Base')}</b><br>${fmtInt(state.all.length)} pedidos marketplace · dados até ${dt(state.now)}`;
  hideBanner();
  renderStatus();
  buildFilters();
  render();
  return true;
}

// ---------------------------------------------------------------- selo de atualização e publicação
function renderStatus() {
  const s = state.source;
  const box = $('#status');
  if (!s) { box.innerHTML = ''; return; }
  const lvl = freshness(s.extractedAt);
  const label = { good: 'Base atualizada', warn: 'Base com atraso', bad: 'Base desatualizada' }[lvl];
  const who = s.publishedBy ? ` por ${esc(s.publishedBy)}` : '';
  const tip = [`Arquivo: ${s.file || '–'}`, `Extraída do WMS: ${dt(s.extractedAt)}`, s.sapFile ? `ZSD377: ${s.sapFile} (${dt(s.sapExtractedAt)})` : 'ZSD377 não carregada', s.publishedAt ? `Publicada${s.publishedBy ? ' por ' + s.publishedBy : ''}: ${dt(s.publishedAt)}` : 'Ainda não publicada para o time', `Verde até ${FRESH.greenH} h · amarelo até ${FRESH.yellowH} h`].join('\n');
  const local = s.unpublished
    ? `<button class="pill pill-local" id="stPub" title="Esta base está só neste navegador. Clique para publicar para o time.">● Só neste navegador · Publicar</button>` : '';
  box.innerHTML = `<button class="pill pill-${lvl}" id="stFresh" title="${esc(tip)}"><span class="pill-dot"></span><span><b>${label}</b> · extraída ${ago(s.extractedAt)}</span></button>
    <div class="pill-sub">${s.publishedAt ? `Publicada${who} em ${dt(s.publishedAt)}` : `Dados até ${dt(state.now)}`}</div>${local}`;
  $('#stFresh').onclick = () => checkForUpdate(true);
  if ($('#stPub')) $('#stPub').onclick = () => openPublish(false);
  document.title = `${lvl === 'good' ? '🟢' : lvl === 'warn' ? '🟡' : '🔴'} Cockpit Marketplace`;
}
setInterval(() => state.source && renderStatus(), 60000);

function showBanner(kind, html, action) {
  const b = $('#banner');
  b.className = 'banner banner-' + kind;
  b.innerHTML = `<div>${html}</div>${action ? `<button class="btn primary" id="bnAct">${action.label}</button>` : ''}<button class="bn-x" id="bnX" aria-label="Fechar">×</button>`;
  b.hidden = false;
  if (action) $('#bnAct').onclick = action.fn;
  $('#bnX').onclick = hideBanner;
}
function hideBanner() { $('#banner').hidden = true; }

/** Procura base nova publicada por outra pessoa (sem token). */
let lastSeenPub = 0;
async function checkForUpdate(manual = false) {
  const pub = await fetchPublished();
  const cur = state.source?.publishedAt || 0;
  if (!pub) { if (manual) toast('Nenhuma base publicada ainda.'); return; }
  const t = pub.meta.publishedAt || 0;
  if (t > cur && !(state.source?.unpublished && (state.source.loadedAt || 0) > t)) {
    if (manual) { ingest(pub.matrix, { ...pub.meta, origin: 'published' }, pub.sap); toast('Base atualizada ✓'); return; }
    if (t === lastSeenPub) return;
    lastSeenPub = t;
    showBanner('info', `<b>Nova base disponível</b> — publicada${pub.meta.publishedBy ? ' por ' + esc(pub.meta.publishedBy) : ''} em ${dt(t)} (extraída ${ago(pub.meta.extractedAt || t)}).`,
      { label: 'Atualizar agora', fn: () => ingest(pub.matrix, { ...pub.meta, origin: 'published' }, pub.sap) });
  } else if (manual) toast('Você já está vendo a base mais recente.');
}
setInterval(() => document.visibilityState === 'visible' && checkForUpdate(), 120000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkForUpdate());

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.hidden = true), 4000);
}

function openPublish(afterImport) {
  const d = $('#pubDialog');
  const s = state.source;
  const token = getToken();
  $('#pubIntro').innerHTML = afterImport
    ? `<b>Base carregada:</b> ${fmtInt(s.rows)} pedidos marketplace${state.sap ? ' com canal de venda da ZSD377' : ''} (de ${fmtInt(s.totalRows)} linhas da extração). Por enquanto ela está só neste navegador.`
    : `Envie a base atual (${fmtInt(s.rows)} pedidos marketplace) para que todo o time veja os mesmos números.`;
  $('#pubTokenBox').hidden = !!token;
  $('#pubTokenOk').hidden = !token;
  $('#pubToken').value = '';
  $('#pubErr').hidden = true;
  $('#pubName').value = localStorage.getItem('cm-pub-name') || '';
  d.showModal();
}

async function doPublish() {
  const btn = $('#pubGo');
  const err = $('#pubErr');
  err.hidden = true;
  let token = getToken();
  const typed = $('#pubToken').value.trim();
  const name = $('#pubName').value.trim();
  if (!name) { err.textContent = 'Informe seu nome.'; err.hidden = false; return; }
  if (!token && !typed) { err.textContent = 'Informe o token.'; err.hidden = false; return; }
  localStorage.setItem('cm-pub-name', name);
  btn.disabled = true; btn.textContent = 'Publicando…';
  try {
    const chk = await checkToken(token || typed);
    if (!chk.ok) { if (token) { clearToken(); $('#pubTokenBox').hidden = false; $('#pubTokenOk').hidden = true; } throw new Error(chk.erro); }
    if (!token) { token = typed; if ($('#pubRemember').checked) saveToken(token); }
    const meta = { ...state.source, unpublished: false, origin: 'published', publishedAt: Date.now(), publishedBy: name };
    delete meta.rows;
    const payload = { meta, matrix: state.pubMatrix, sap: state.sap };
    await publish(token, payload);
    state.source = { ...state.source, ...meta };
    await idbSet('dataset', { matrix: state.matrix, sap: state.sap, meta }).catch(() => {});
    lastSeenPub = meta.publishedAt;
    $('#pubDialog').close();
    renderStatus();
    showBanner('ok', `<b>Base publicada ✓</b> O site do time é atualizado em cerca de 1 minuto — quem estiver com o painel aberto verá o aviso de nova base.`);
    waitDeploy(meta.publishedAt);
  } catch (e) {
    err.textContent = e.message; err.hidden = false;
  } finally { btn.disabled = false; btn.textContent = 'Publicar para o time'; }
}

/** Confirma (sem token) quando o site já está servindo a base enviada. */
function waitDeploy(t) {
  let n = 0;
  const id = setInterval(async () => {
    n++;
    const pub = await fetchPublished();
    if (pub && pub.meta.publishedAt >= t) { clearInterval(id); showBanner('ok', `<b>Pronto: o time já está vendo a base nova</b> (publicada em ${dt(t)}).`); }
    else if (n >= 15) { clearInterval(id); showBanner('warn', 'A base foi enviada, mas o site ainda não refletiu a mudança. Recarregue a página em alguns minutos.'); }
  }, 20000);
}

function showEmpty() {
  $('#empty').hidden = false;
  $('#filters').hidden = true;
  $$('.view').forEach((v) => (v.hidden = true));
}

// ---------------------------------------------------------------- filtros
function applyPreset(p) {
  const today = dayStart(state.now);
  const days = state.all.map((r) => r.emiDay).filter((v) => v != null);
  let from, to = today;
  if (p === 'all') { from = Math.min(...days); to = Math.max(today, Math.max(...days)); }
  else if (p === 'today') from = today;
  else if (p === 'mtd') { const d = new Date(today); from = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
  else if (p === 'lastm') { const d = new Date(today); from = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); to = new Date(d.getFullYear(), d.getMonth(), 0).getTime(); }
  else if (p === 'custom') return;
  else from = addDays(today, -(+p - 1));
  state.from = from; state.to = to;
}

function saveFilters() {
  const ser = (s) => (s ? [...s] : null);
  LS('filters', { canal: ser(state.sel.canal) || [], op: ser(state.sel.op) || [], transp: ser(state.sel.transp) || [], preset: state.preset, from: state.from, to: state.to });
}

function buildFilters() {
  $('#fPreset').value = state.preset;
  $('#fFrom').value = isoDay(state.from);
  $('#fTo').value = isoDay(state.to);
  $$('#fRule button').forEach((b) => b.classList.toggle('on', b.dataset.v === state.rule));
  $$('.ms').forEach((box) => buildMS(box, box.dataset.key));
}

function buildMS(box, key) {
  const opts = state.options[key];
  const label = (v) => (key === 'transp' ? shortCarrier(v) : v);
  const cur = () => state.sel[key];
  const caption = () => {
    const s = cur();
    if (!s || s.size === opts.length) return 'Todos';
    if (s.size === 1) return label([...s][0]);
    return s.size + ' selecionados';
  };
  box.innerHTML = `<button class="ctrl" type="button" aria-haspopup="true"><span class="cap"></span><span class="caret">▼</span></button>
    <div class="ms-pop"><div class="ms-actions"><button data-a="all">Todos</button><button data-a="none">Limpar</button></div>
    ${opts.map((o) => `<label><input type="checkbox" value="${esc(o.value)}"> <span>${esc(label(o.value))}</span><span class="ms-count">${fmtInt(o.n)}</span></label>`).join('')}</div>`;
  const sync = () => {
    box.querySelector('.cap').textContent = caption();
    const s = cur();
    $$('input', box).forEach((i) => (i.checked = !s || s.has(i.value)));
  };
  sync();
  box.querySelector('.ctrl').addEventListener('click', (e) => {
    e.stopPropagation();
    $$('.ms.open').forEach((m) => m !== box && m.classList.remove('open'));
    box.classList.toggle('open');
  });
  box.querySelector('.ms-pop').addEventListener('click', (e) => e.stopPropagation());
  box.querySelector('.ms-pop').addEventListener('change', () => {
    const vals = $$('input', box).filter((i) => i.checked).map((i) => i.value);
    state.sel[key] = vals.length === opts.length ? null : new Set(vals);
    sync(); saveFilters(); render();
  });
  $$('.ms-actions button', box).forEach((b) => b.addEventListener('click', () => {
    state.sel[key] = b.dataset.a === 'all' ? null : new Set();
    sync(); saveFilters(); render();
  }));
}
document.addEventListener('click', () => $$('.ms.open').forEach((m) => m.classList.remove('open')));

function dimMatch(r) {
  const s = state.sel;
  return (!s.canal || s.canal.has(r.canal)) && (!s.op || s.op.has(r.op)) && (!s.transp || s.transp.has(r.transp));
}
/** Pedidos do período (por Emitido em) + filtros de dimensão. */
const filtered = () => state.all.filter((r) => r.emiDay != null && r.emiDay >= state.from && r.emiDay <= state.to && dimMatch(r));
/** Apenas filtros de dimensão (usado em visões por data de expedição / snapshot de backlog). */
const dimOnly = () => state.all.filter(dimMatch);

function daysBetween(a, b) { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; }

// ---------------------------------------------------------------- tabela genérica
const sortState = {};
function table(container, id, cols, rows, opts = {}) {
  const st = sortState[id] || (sortState[id] = { key: opts.sortKey || cols[1].key, dir: opts.sortDir || -1 });
  const sorted = [...rows].sort((a, b) => {
    const va = a[st.key], vb = b[st.key];
    if (va == null) return 1; if (vb == null) return -1;
    return (typeof va === 'string' ? va.localeCompare(vb, 'pt-BR') : va - vb) * st.dir;
  });
  const limit = opts.limit || 1e9;
  const maxes = {};
  cols.filter((c) => c.bar).forEach((c) => (maxes[c.key] = Math.max(1e-9, ...rows.map((r) => r[c.key] || 0))));
  const cell = (c, r) => {
    const v = r[c.key];
    const txt = c.html ? c.html(r) : c.fmt ? c.fmt(v, r) : esc(v);
    if (c.bar) return `<td class="num"><div class="cellbar">${txt}<span class="b" style="width:${Math.round((60 * (v || 0)) / maxes[c.key])}px"></span></div></td>`;
    return `<td class="${c.num ? 'num' : ''}">${txt}</td>`;
  };
  container.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}" data-k="${c.key}" title="${esc(c.title || '')}">${c.label} <span class="arrow">${st.key === c.key ? (st.dir < 0 ? '▼' : '▲') : ''}</span></th>`).join('')}</tr></thead>
    <tbody>${sorted.slice(0, limit).map((r, i) => `<tr data-i="${i}" class="${opts.onRow ? 'clickable' : ''}">${cols.map((c) => cell(c, r)).join('')}</tr>`).join('')}</tbody>
    ${opts.footer ? `<tfoot><tr>${cols.map((c) => cell(c, opts.footer)).join('')}</tr></tfoot>` : ''}</table></div>
    ${sorted.length > limit ? `<div class="note" style="margin-top:8px">Exibindo ${fmtInt(limit)} de ${fmtInt(sorted.length)} linhas — use a busca ou exporte o CSV para ver tudo.</div>` : ''}`;
  $$('th', container).forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.k;
    if (st.key === k) st.dir *= -1; else { st.key = k; st.dir = typeof rows[0]?.[k] === 'string' ? 1 : -1; }
    table(container, id, cols, rows, opts);
  }));
  if (opts.onRow) $$('tbody tr', container).forEach((tr) => tr.addEventListener('click', () => opts.onRow(sorted[+tr.dataset.i])));
}

function exportCSV(name, cols, rows) {
  const lines = [cols.map((c) => c.label).join(';')].concat(rows.map((r) => cols.map((c) => {
    const v = c.csv ? c.csv(r) : r[c.key];
    return typeof v === 'number' ? String(v).replace('.', ',') : '"' + String(v ?? '').replace(/"/g, '""') + '"';
  }).join(';')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Linha agregada para tabelas por dimensão. */
function aggRow(name, rows) {
  const s = summarize(rows);
  return {
    name, pedidos: s.valid, uni: s.uni, shipped: s.shipped, otd: s.otd, dnAvg: s.dnAvg, leadMed: s.leadMed,
    late: s.late, backlog: s.backlog, overdue: s.overdue, cancelRate: s.cancelRate, corteRate: s.corteRate,
    expRate: s.valid ? s.shipped / s.valid : null, s,
  };
}

function setFilterOnly(key, value) {
  state.sel[key] = new Set([value]);
  $$('.ms').forEach((b) => b.dataset.key === key && buildMS(b, key));
  saveFilters(); render();
}

// ---------------------------------------------------------------- render
function render() {
  if (!state.all.length) return;
  hideTip();
  const [title, sub] = VIEWS[state.view];
  $('#viewTitle').textContent = title;
  $('#viewSub').innerHTML = sub;
  $$('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  $$('.view').forEach((v) => (v.hidden = v.id !== 'v-' + state.view));
  const F = filtered();
  const fn = { overview: renderOverview, channels: renderChannels, sla: renderSla, capacity: renderCapacity, carriers: renderCarriers, ops: renderOps, backlog: renderBacklog, data: renderData }[state.view];
  fn($('#v-' + state.view), F);
}

function chipsHtml(F) {
  const parts = [`Emitidos de ${d3(state.from)} a ${d3(state.to)}`, `SLA D+2 em dias ${state.rule === 'uteis' ? 'úteis' : 'corridos'}`, `${fmtInt(F.length)} pedidos no recorte`];
  return `<div class="chips">${parts.map((p) => `<span class="chip">${p}</span>`).join('')}</div>`;
}


function dailyBuckets(F) {
  const days = daysBetween(state.from, state.to);
  const idx = new Map(days.map((d, i) => [d, i]));
  const z = () => days.map(() => 0);
  const b = { days, ok: z(), late: z(), open: z(), overdue: z(), cancel: z(), uni: z() };
  for (const r of F) {
    const i = idx.get(r.emiDay);
    if (i == null) continue;
    if (b[r.state]) b[r.state][i]++;
    if (r.state !== 'cancel') b.uni[i] += r.uni;
  }
  b.valid = days.map((_, i) => b.ok[i] + b.late[i] + b.open[i] + b.overdue[i]);
  // dias com pedidos ainda dentro do prazo têm SLA parcial (só os já expedidos) e ficam de fora da série
  b.otd = days.map((_, i) => { const m = b.ok[i] + b.late[i] + b.overdue[i]; return m && !b.open[i] ? b.ok[i] / m : null; });
  return b;
}

// ---------------------------------------------------------------- Visão geral
function renderOverview(root, F) {
  const S = summarize(F);
  const B = dailyBuckets(F);
  const carriers = [...groupBy(F, (r) => r.transp)].map(([k, rows]) => aggRow(k, rows)).filter((c) => c.pedidos > 0).sort((a, b) => b.pedidos - a.pedidos);
  root.innerHTML = `${chipsHtml(F)}
  <div class="grid g-kpi">
    ${kpi('k1', 'Pedidos emitidos', fmtInt(S.valid), `${fmtInt(S.uni)} unidades · ${fmtInt(S.vol)} volumes`, 'Pedidos válidos (exceto cancelados) com Emitido em dentro do período.')}
    ${kpi('k2', 'SLA D+2 (OTD)', fmtPct(S.otd), `${otdBadge(S.otd)} meta ${fmtPct(SLA_TARGET, 0)}`, 'Expedidos até o fim do dia D+2 ÷ pedidos com resultado definido (expedidos + em aberto com prazo vencido).')}
    ${kpi('k3', 'Expedidos', fmtInt(S.shipped), `${fmtPct(S.valid ? S.shipped / S.valid : null)} dos emitidos`, 'Pedidos com data de Expedido em.')}
    ${kpi('k4', 'Backlog em aberto', fmtInt(S.backlog), S.overdue ? `<span class="badge bad">${fmtInt(S.overdue)} atrasados</span>` : '<span class="badge good">sem atrasos</span>', 'Pedidos emitidos no período ainda não expedidos.')}
    ${kpi('k5', 'Prazo médio de expedição', dn(S.dnAvg), `lead time mediano ${fmtHours(S.leadMed)} (cadastro → expedição)`, 'Média de dias entre a emissão e a expedição (D+n).')}
    ${kpi('k6', 'Cancelamento', fmtPct(S.cancelRate), `${fmtInt(S.cancel)} pedidos cancelados`, 'Cancelados ÷ total de pedidos emitidos no período.')}
    ${kpi('k7', 'Pedidos com corte', fmtPct(S.corteRate), `${fmtInt(S.corte)} com corte (falta de estoque)`, 'Status COM CORTE / GERADA COM CORTE ÷ pedidos válidos.')}
  </div>
  <div class="grid g3">
    <div class="card"><div class="card-head"><div><h3>Pedidos por dia de emissão × situação do SLA</h3><div class="desc">Clique em um dia para filtrar o período</div></div></div>
      ${legend(['ok', 'late', 'open', 'overdue'].map((k) => [COLORS[k], STATE_LABEL[k]]))}
      <div class="chart-box" id="c-daily"></div></div>
    <div class="card"><h3>Leitura automática</h3><div class="desc">Principais sinais do recorte selecionado</div><div class="insights" id="insights"></div></div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h3>SLA D+2 diário</h3><div class="desc">% expedido no prazo por dia de emissão · meta ${fmtPct(SLA_TARGET, 0)} · dias com prazo ainda em curso não são exibidos</div><div class="chart-box" id="c-otd"></div></div>
    <div class="card"><h3>Distribuição do prazo de expedição</h3><div class="desc">Pedidos expedidos por dias decorridos desde a emissão (D+n)</div>
      ${legend([['var(--series-1)', 'Dentro do SLA (até D+2)'], ['var(--serious)', 'Fora do SLA']])}<div class="chart-box" id="c-dn"></div></div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h3>SLA D+2 por transportadora</h3><div class="desc">Ordenado por volume · clique para filtrar</div><div id="c-carr"></div></div>
    <div class="card"><h3>Onde está o backlog</h3><div class="desc">Pedidos em aberto por etapa atual no WMS</div><div id="c-pipe"></div></div>
  </div>`;

  sparkline($('#k1 .k-spark'), B.valid);
  sparkline($('#k2 .k-spark'), B.otd);
  sparkline($('#k3 .k-spark'), B.days.map((_, i) => B.ok[i] + B.late[i]));
  const capOf = (d) => { const w = new Date(d).getDay(); return w === 0 ? state.cap.sun : w === 6 ? state.cap.sat : state.cap.wd; };
  columnChart($('#c-daily'), {
    categories: B.days.map(d2), height: 300, stacked: true,
    xLabel: (i) => d2(B.days[i]),
    series: ['ok', 'late', 'open', 'overdue'].map((k) => ({ key: k, label: STATE_LABEL[k], color: COLORS[k], values: B[k] })),
    tooltip: (i) => tt(`${WD[new Date(B.days[i]).getDay()]} ${d3(B.days[i])}`, [
      ...['ok', 'late', 'open', 'overdue'].map((k) => [COLORS[k], STATE_LABEL[k], fmtInt(B[k][i])]),
      ['', 'Total emitido', fmtInt(B.valid[i])], ['', 'Unidades', fmtInt(B.uni[i])], ['', 'SLA D+2', fmtPct(B.otd[i])], ['', 'Cancelados', fmtInt(B.cancel[i])]]),
    onClick: (i) => { state.preset = 'custom'; state.from = state.to = B.days[i]; buildFilters(); saveFilters(); render(); },
  });
  lineChart($('#c-otd'), {
    categories: B.days.map(d2), xLabel: (i) => d2(B.days[i]),
    series: [{ label: 'SLA', color: 'var(--series-1)', values: B.otd, area: true }],
    yMin: Math.max(0, Math.floor(Math.min(SLA_TARGET, ...B.otd.filter((v) => v != null)) * 10) / 10), yMax: 1, target: { value: SLA_TARGET, label: 'Meta ' + fmtPct(SLA_TARGET, 0) },
    tooltip: (i) => tt(d3(B.days[i]), [['var(--series-1)', 'SLA D+2', fmtPct(B.otd[i])], ['', 'No prazo', fmtInt(B.ok[i])], ['', 'Fora do prazo', fmtInt(B.late[i] + B.overdue[i])]]),
  });
  dnChart($('#c-dn'), S);
  hbarChart($('#c-carr'), carriers.slice(0, 9).map((c) => ({
    label: shortCarrier(c.name), value: c.otd || 0, display: fmtPct(c.otd), raw: c.name,
    color: c.otd == null ? 'var(--grid)' : c.otd >= SLA_TARGET ? 'var(--series-1)' : 'var(--serious)',
    tooltip: tt(c.name, [['', 'Pedidos', fmtInt(c.pedidos)], ['', 'SLA D+2', fmtPct(c.otd)], ['', 'Prazo médio', dn(c.dnAvg)], ['', 'Atrasados em aberto', fmtInt(c.overdue)]]),
  })), { max: 1, onClick: (d) => setFilterOnly('transp', d.raw) });
  pipelineBars($('#c-pipe'), F.filter((r) => r.state === 'open' || r.state === 'overdue'));
  $('#insights').innerHTML = insights(F, S, B, carriers);
}

function kpi(id, label, value, sub, help) {
  return `<div class="card kpi" id="${id}"><div class="k-label">${label} <span class="info" title="${esc(help)}">?</span></div><div class="k-value">${value}</div><div class="k-sub">${sub}</div><div class="k-spark"></div></div>`;
}

function dnChart(box, S) {
  const labels = ['D+0', 'D+1', 'D+2', 'D+3', 'D+4', 'D+5', 'D+6+'];
  const vals = labels.map(() => 0);
  S.dn.forEach((v) => vals[Math.min(6, v)]++);
  const tot = S.dn.length || 1;
  let cum = 0;
  const cumPct = vals.map((v) => (cum += v) / tot);
  columnChart(box, {
    categories: labels, height: 240, stacked: true,
    series: [
      { key: 'in', color: 'var(--series-1)', values: vals.map((v, i) => (i <= 2 ? v : 0)) },
      { key: 'out', color: 'var(--serious)', values: vals.map((v, i) => (i > 2 ? v : 0)) },
    ],
    topLabel: (i) => fmtPct(vals[i] / tot, 0),
    tooltip: (i) => tt(labels[i], [['', 'Pedidos', fmtInt(vals[i])], ['', '% dos expedidos', fmtPct(vals[i] / tot)], ['', 'Acumulado', fmtPct(cumPct[i])]]),
  });
}

function pipelineBars(box, open) {
  const g = groupBy(open, pipelineStage);
  hbarChart(box, PIPELINE_ORDER.map((st) => {
    const rows = g.get(st) || [];
    const od = rows.filter((r) => r.state === 'overdue').length;
    return { label: st, value: rows.length, display: fmtInt(rows.length), color: od > rows.length / 2 ? 'var(--critical)' : 'var(--series-1)', tooltip: tt(st, [['', 'Em aberto', fmtInt(rows.length)], ['var(--critical)', 'Atrasados', fmtInt(od)], ['var(--neutral-fill)', 'No prazo', fmtInt(rows.length - od)]]) };
  }));
}

function insights(F, S, B, carriers) {
  const out = [];
  const add = (type, html) => out.push(`<div class="insight"><span class="ico ${type}">${type === 'good' ? '✓' : type === 'bad' ? '!' : 'i'}</span><div>${html}</div></div>`);
  if (S.otd != null) {
    const gap = (S.otd - SLA_TARGET) * 100;
    add(gap >= 0 ? 'good' : 'bad', `SLA D+2 de <b>${fmtPct(S.otd)}</b>, ${fmtNum(Math.abs(gap), 1)} p.p. ${gap >= 0 ? 'acima' : 'abaixo'} da meta de ${fmtPct(SLA_TARGET, 0)}. ${fmtInt(S.late + S.overdue)} pedidos perderam o prazo.`);
  }
  // tendência: últimos 7 dias medidos vs 7 anteriores
  const idx = B.otd.map((v, i) => (v != null && B.ok[i] + B.late[i] + B.overdue[i] >= 20 ? i : -1)).filter((i) => i >= 0);
  if (idx.length >= 10) {
    const sum = (ids) => { let ok = 0, m = 0; ids.forEach((i) => { ok += B.ok[i]; m += B.ok[i] + B.late[i] + B.overdue[i]; }); return m ? ok / m : null; };
    const a = sum(idx.slice(-7)), b = sum(idx.slice(-14, -7));
    if (a != null && b != null) { const d = (a - b) * 100; add(d >= 0 ? 'good' : 'bad', `Tendência: SLA dos últimos 7 dias medidos em <b>${fmtPct(a)}</b> vs ${fmtPct(b)} na semana anterior (${d >= 0 ? '+' : ''}${fmtNum(d, 1)} p.p.).`); }
  }
  const worst = B.days.map((d, i) => ({ d, v: B.otd[i], m: B.ok[i] + B.late[i] + B.overdue[i] })).filter((x) => x.v != null && x.m >= 50).sort((a, b) => a.v - b.v)[0];
  if (worst && worst.v < SLA_TARGET) add('bad', `Pior dia de emissão: <b>${WD[new Date(worst.d).getDay()]} ${d2(worst.d)}</b> com SLA de ${fmtPct(worst.v)} em ${fmtInt(worst.m)} pedidos.`);
  const peak = B.days.map((d, i) => ({ d, v: B.valid[i] })).sort((a, b) => b.v - a.v)[0];
  if (peak && peak.v) add('info', `Pico de emissão em <b>${d2(peak.d)}</b> com ${fmtInt(peak.v)} pedidos — ${fmtNum(peak.v / (mean(B.valid.filter((v) => v > 0)) || 1), 1)}× a média diária do período.`);
  const bad = carriers.filter((c) => c.pedidos >= 100 && c.otd != null).sort((a, b) => a.otd - b.otd)[0];
  if (bad && bad.otd < SLA_TARGET) add('bad', `Transportadora com menor SLA (≥100 pedidos): <b>${esc(shortCarrier(bad.name))}</b> com ${fmtPct(bad.otd)} em ${fmtInt(bad.pedidos)} pedidos.`);
  const st = stageTimes(F.filter((r) => r.state === 'ok' || r.state === 'late')).filter((s) => s.n > 0).sort((a, b) => b.med - a.med)[0];
  if (st) add('info', `Etapa mais longa do fluxo: <b>${st.label}</b> — mediana de ${fmtHours(st.med)} (P90 ${fmtHours(st.p90)}).`);
  if (S.overdue) {
    const oldest = F.filter((r) => r.state === 'overdue').reduce((m, r) => Math.max(m, r.age || 0), 0);
    add('bad', `<b>${fmtInt(S.overdue)}</b> pedidos em aberto já venceram o prazo; o mais antigo tem ${oldest} dias desde a emissão.`);
  }
  if (state.sap) {
    const ch = [...groupBy(F.filter((r) => r.state !== 'cancel' && r.canal !== 'Não identificado'), (r) => r.canal)].map(([k, rs]) => [k, rs.length]).sort((a, b) => b[1] - a[1]);
    const n = ch.reduce((s, c) => s + c[1], 0);
    if (ch.length >= 2) add('info', `Canais: <b>${esc(ch[0][0])}</b> (${fmtPct(ch[0][1] / n, 0)}) e <b>${esc(ch[1][0])}</b> (${fmtPct(ch[1][1] / n, 0)}) lideram os pedidos — detalhes em <a href="#channels">Canais de venda</a>.`);
  }
  const mono = F.filter((r) => r.state !== 'cancel').length;
  if (mono) add('info', `${fmtPct(F.filter((r) => r.state !== 'cancel' && r.sku === 1).length / mono, 0)} dos pedidos são mono-SKU — perfil típico de e-commerce, favorece separação em onda/batch picking.`);
  return out.join('') || '<div class="note">Sem dados suficientes no recorte.</div>';
}

// ---------------------------------------------------------------- Canais de venda
const brl = (v, compact = true) => {
  if (v == null || isNaN(v)) return '–';
  if (compact && Math.abs(v) >= 1e6) return 'R$ ' + fmtNum(v / 1e6, 2) + ' mi';
  if (compact && Math.abs(v) >= 1e4) return 'R$ ' + fmtNum(v / 1e3, 0) + ' mil';
  return 'R$ ' + fmtInt(v);
};
// cor fixa por canal (ordem de volume na base inteira) — filtros não repintam os canais
const CH_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];
const OTHERS = 'Outros canais';
function channelColorMap() {
  const top = state.options.canal.filter((o) => o.value !== 'Não identificado').slice(0, CH_COLORS.length).map((o) => o.value);
  return new Map(top.map((v, i) => [v, CH_COLORS[i]]));
}
function channelRow(name, rows) {
  const a = aggRow(name, rows);
  const v = rows.filter((r) => r.state !== 'cancel' && r.state !== 'noemi');
  const withVal = v.filter((r) => r.valor > 0);
  a.esc = rows[0]?.esc || '–';
  a.gmv = withVal.reduce((s, r) => s + r.valor, 0);
  a.ticket = withVal.length ? a.gmv / withVal.length : null;
  return a;
}

function renderChannels(root, F) {
  if (!state.sap) {
    root.innerHTML = `${chipsHtml(F)}<div class="card"><h3>Canais de venda</h3><div class="desc">Os canais vêm da coluna <b>Equipe Vendas</b> da transação SAP ZSD377, cruzada com o WMS pela Remessa.</div>
      <div class="drop mt" id="drop3">${ICON_SHEET}<p><b>Carregue a ZSD377</b> (.xlsx ou .csv) — arraste aqui ou clique para selecionar</p><p class="note">Filtros aplicados na carga: Esc. Vendas B152, B154 e B155 (Marketplace 1, 2 e 3) e Centro B123 e B125. Dados do cliente (nome, CPF/CNPJ, endereço) não são lidos.</p></div></div>`;
    bindDrop($('#drop3'));
    return;
  }
  const S = summarize(F);
  const rows = [...groupBy(F, (r) => r.canal)].map(([k, rs]) => channelRow(k, rs)).filter((r) => r.pedidos || r.s.cancel).sort((a, b) => b.pedidos - a.pedidos);
  const tot = rows.reduce((s, r) => s + r.pedidos, 0) || 1;
  rows.forEach((r) => (r.share = r.pedidos / tot));
  const T = channelRow('Total', F);
  const named = rows.filter((r) => r.name !== 'Não identificado');
  const top2 = named.slice(0, 2);
  const top2Share = top2.reduce((s, r) => s + r.share, 0);
  const colorOf = channelColorMap();
  const escRows = [...groupBy(F, (r) => r.esc)].filter(([k]) => k !== '–').map(([k, rs]) => ({ ...channelRow(k, rs), canais: new Set(rs.map((r) => r.canal)).size })).sort((a, b) => a.name.localeCompare(b.name));
  // remessas da ZSD377 emitidas no período que ainda não aparecem no WMS
  const pend = sapRecords(state.sap).filter((r) => r.dtRem != null && r.dtRem >= state.from && r.dtRem <= state.to && r.rem && !state.wmsKeys.has(r.rem) && (!state.sel.canal || state.sel.canal.has(r.canal)));

  root.innerHTML = `${chipsHtml(F)}
  <div class="grid g-kpi">
    ${kpi('c1', 'Pedidos marketplace', fmtInt(T.pedidos), `${fmtInt(named.length)} canais com venda no recorte`, 'Pedidos válidos (exceto cancelados) emitidos no período, com canal identificado pela ZSD377.')}
    ${kpi('c2', 'Faturamento (GMV)', brl(T.gmv), 'valor total com impostos', 'Soma de Val.total incl.imp. da ZSD377 dos pedidos válidos do recorte.')}
    ${kpi('c3', 'Ticket médio', brl(T.ticket, false), 'por pedido', 'Faturamento ÷ pedidos com valor na ZSD377.')}
    ${kpi('c4', 'SLA D+2 (OTD)', fmtPct(T.otd), `${otdBadge(T.otd)} meta ${fmtPct(SLA_TARGET, 0)}`, 'Expedidos até o fim do dia D+2 ÷ pedidos com resultado definido.')}
    ${kpi('c5', 'Concentração', fmtPct(top2Share), top2.map((r) => esc(r.name)).join(' + ') || '–', 'Participação dos 2 maiores canais nos pedidos do recorte.')}
  </div>
  <div class="grid g2">
    <div class="card"><h3>Participação por canal</h3><div class="desc">% dos pedidos do recorte · clique para filtrar o painel pelo canal</div><div id="c-share"></div></div>
    <div class="card"><h3>SLA D+2 por canal</h3><div class="desc">Mesma ordem do volume · clique para filtrar</div>${legend([['var(--series-1)', 'Na meta (≥ ' + fmtPct(SLA_TARGET, 0) + ')'], ['var(--serious)', 'Abaixo da meta']])}<div id="c-chotd"></div></div>
  </div>
  <div class="grid g3 mt">
    <div class="card"><h3>Pedidos por dia de emissão × canal</h3><div class="desc">Maiores canais da base · demais agrupados</div>
      ${legend([...colorOf].map(([k, c]) => [c, esc(k)]).concat([['var(--neutral-fill)', OTHERS]]))}<div class="chart-box" id="c-chday"></div></div>
    <div class="card"><h3>Leitura dos canais</h3><div class="desc">Principais sinais do recorte selecionado</div><div class="insights" id="ch-ins"></div></div>
  </div>
  <div class="card mt"><div class="card-head"><div><h3>Desempenho por canal</h3><div class="desc">Clique em uma linha para filtrar todo o painel pelo canal${pend.length ? ` · <b>${fmtInt(pend.length)}</b> remessas da ZSD377 emitidas no período ainda não constam na extração do WMS (posição de ${dt(state.now)})` : ''}</div></div>
    <div class="tools"><button class="btn" id="expCh">Exportar CSV</button></div></div><div id="t-ch"></div></div>
  <div class="card mt"><h3>Por escritório de vendas</h3><div class="desc">Esc. Vendas da ZSD377</div><div id="t-esc"></div></div>`;

  hbarChart($('#c-share'), rows.map((r) => ({
    label: esc(r.name), raw: r.name, value: r.share, display: `${fmtPct(r.share)} · ${fmtInt(r.pedidos)}`,
    color: r.name === 'Não identificado' ? 'var(--neutral-fill)' : 'var(--series-1)',
    tooltip: tt(esc(r.name), [['', 'Escritório', esc(r.esc)], ['', 'Pedidos', fmtInt(r.pedidos)], ['', '% dos pedidos', fmtPct(r.share)], ['', 'Faturamento', brl(r.gmv)], ['', 'Ticket médio', brl(r.ticket, false)]]),
  })), { onClick: (d) => setFilterOnly('canal', d.raw) });
  hbarChart($('#c-chotd'), rows.map((r) => ({
    label: esc(r.name), raw: r.name, value: r.otd || 0, display: fmtPct(r.otd),
    color: r.otd == null ? 'var(--grid)' : r.otd >= SLA_TARGET ? 'var(--series-1)' : 'var(--serious)',
    tooltip: tt(esc(r.name), [['', 'SLA D+2', fmtPct(r.otd)], ['', 'Expedidos fora do prazo', fmtInt(r.late)], ['', 'Vencidos em aberto', fmtInt(r.overdue)], ['', 'Prazo médio', dn(r.dnAvg)]]),
  })), { max: 1, onClick: (d) => setFilterOnly('canal', d.raw) });

  const days = daysBetween(state.from, state.to);
  const di = new Map(days.map((d, i) => [d, i]));
  const keys = [...colorOf.keys(), OTHERS];
  const vals = Object.fromEntries(keys.map((k) => [k, days.map(() => 0)]));
  F.forEach((r) => { if (r.state === 'cancel' || r.state === 'noemi') return; const i = di.get(r.emiDay); if (i == null) return; vals[colorOf.has(r.canal) ? r.canal : OTHERS][i]++; });
  columnChart($('#c-chday'), {
    categories: days.map(d2), height: 280, stacked: true, xLabel: (i) => d2(days[i]),
    series: keys.map((k) => ({ key: k, label: k, color: colorOf.get(k) || 'var(--neutral-fill)', values: vals[k] })),
    tooltip: (i) => tt(`${WD[new Date(days[i]).getDay()]} ${d3(days[i])}`, keys.map((k) => [colorOf.get(k) || 'var(--neutral-fill)', esc(k), fmtInt(vals[k][i])]).concat([['', 'Total', fmtInt(keys.reduce((s, k) => s + vals[k][i], 0))]])),
    onClick: (i) => { state.preset = 'custom'; state.from = state.to = days[i]; buildFilters(); saveFilters(); render(); },
  });

  const cols = [
    { key: 'name', label: 'Canal', html: (r) => esc(r.name), csv: (r) => r.name },
    { key: 'esc', label: 'Escritório' },
    { key: 'pedidos', label: 'Pedidos', num: true, fmt: fmtInt, bar: true },
    { key: 'share', label: '% part.', num: true, fmt: (v) => fmtPct(v) },
    { key: 'gmv', label: 'Faturamento', num: true, fmt: (v) => brl(v), csv: (r) => Math.round(r.gmv * 100) / 100 },
    { key: 'ticket', label: 'Ticket médio', num: true, fmt: (v) => brl(v, false), csv: (r) => (r.ticket == null ? '' : Math.round(r.ticket * 100) / 100) },
    { key: 'otd', label: 'SLA D+2', num: true, html: (r) => `${fmtPct(r.otd)} ${otdDot(r.otd)}`, csv: (r) => r.otd },
    { key: 'dnAvg', label: 'Prazo médio', num: true, fmt: dn },
    { key: 'late', label: 'Exp. fora prazo', num: true, fmt: fmtInt },
    { key: 'overdue', label: 'Vencidos abertos', num: true, fmt: fmtInt },
    { key: 'cancelRate', label: '% cancel.', num: true, fmt: (v) => fmtPct(v) },
  ];
  table($('#t-ch'), 'channels', cols, rows, { sortKey: 'pedidos', footer: { ...T, esc: '', share: 1 }, onRow: (r) => setFilterOnly('canal', r.name) });
  $('#expCh').onclick = () => exportCSV(`canais_${isoDay(state.now)}.csv`, cols, rows);
  table($('#t-esc'), 'esc', [
    { key: 'name', label: 'Escritório' }, { key: 'canais', label: 'Canais', num: true, fmt: fmtInt },
    { key: 'pedidos', label: 'Pedidos', num: true, fmt: fmtInt, bar: true }, { key: 'gmv', label: 'Faturamento', num: true, fmt: (v) => brl(v) },
    { key: 'ticket', label: 'Ticket médio', num: true, fmt: (v) => brl(v, false) }, { key: 'otd', label: 'SLA D+2', num: true, html: (r) => `${fmtPct(r.otd)} ${otdDot(r.otd)}` },
    { key: 'overdue', label: 'Vencidos abertos', num: true, fmt: fmtInt },
  ], escRows, { sortKey: 'pedidos' });
  $('#ch-ins').innerHTML = channelInsights(named, T, top2Share);
}

function channelInsights(rows, T, top2Share) {
  const out = [];
  const add = (type, html) => out.push(`<div class="insight"><span class="ico ${type}">${type === 'good' ? '✓' : type === 'bad' ? '!' : 'i'}</span><div>${html}</div></div>`);
  if (rows.length >= 2) add('info', `<b>${esc(rows[0].name)}</b> e <b>${esc(rows[1].name)}</b> somam ${fmtPct(top2Share)} dos pedidos e ${fmtPct((rows[0].gmv + rows[1].gmv) / (T.gmv || 1))} do faturamento.`);
  const big = rows.filter((r) => r.pedidos >= 50 && r.otd != null);
  if (big.length >= 2) {
    const best = [...big].sort((a, b) => b.otd - a.otd)[0], worst = [...big].sort((a, b) => a.otd - b.otd)[0];
    add(best.otd >= SLA_TARGET ? 'good' : 'info', `Melhor SLA D+2 (≥50 pedidos): <b>${esc(best.name)}</b> com ${fmtPct(best.otd)}.`);
    if (worst !== best && worst.otd < SLA_TARGET) add('bad', `Pior SLA D+2 (≥50 pedidos): <b>${esc(worst.name)}</b> com ${fmtPct(worst.otd)} — ${fmtInt(worst.late + worst.overdue)} pedidos fora do prazo.`);
  }
  const od = rows.reduce((s, r) => s + r.overdue, 0);
  const odTop = [...rows].sort((a, b) => b.overdue - a.overdue).slice(0, 2).filter((r) => r.overdue);
  if (od && odTop.length) add('bad', `${odTop.map((r) => `<b>${esc(r.name)}</b>`).join(' e ')} concentram ${fmtPct(odTop.reduce((s, r) => s + r.overdue, 0) / od)} dos ${fmtInt(od)} pedidos vencidos sem expedição.`);
  const tk = rows.filter((r) => r.pedidos >= 20 && r.ticket != null).sort((a, b) => b.ticket - a.ticket)[0];
  if (tk) add('info', `Maior ticket médio (≥20 pedidos): <b>${esc(tk.name)}</b> com ${brl(tk.ticket, false)}, contra ${brl(T.ticket, false)} na média.`);
  const cx = rows.filter((r) => r.pedidos >= 20 && r.cancelRate != null).sort((a, b) => b.cancelRate - a.cancelRate)[0];
  if (cx && cx.cancelRate > 0) add('info', `Maior taxa de cancelamento (≥20 pedidos): <b>${esc(cx.name)}</b> com ${fmtPct(cx.cancelRate)}.`);
  return out.join('') || '<div class="note">Sem dados suficientes no recorte.</div>';
}

// ---------------------------------------------------------------- SLA
function renderSla(root, F) {
  const S = summarize(F);
  const wd = WD.map(() => ({ ok: 0, m: 0, n: 0 }));
  F.forEach((r) => {
    const w = new Date(r.emiDay).getDay();
    if (r.state === 'cancel') return;
    wd[w].n++;
    if (r.state === 'ok' || r.state === 'late' || r.state === 'overdue') { wd[w].m++; if (r.state === 'ok') wd[w].ok++; }
  });
  // semanas (início domingo)
  const weeks = [...groupBy(F, (r) => weekOf(r.emiDay))].sort((a, b) => a[0] - b[0]).map(([w, rows]) => ({ ...aggRow(`${d2(w)} – ${d2(addDays(w, 6))}`, rows), w }));
  root.innerHTML = `${chipsHtml(F)}
  <div class="grid g-kpi">
    ${kpi('s1', 'SLA D+2 (OTD)', fmtPct(S.otd), `${otdBadge(S.otd)} ${fmtInt(S.ok)} de ${fmtInt(S.measured)}`, 'No prazo ÷ (expedidos + vencidos em aberto).')}
    ${kpi('s2', 'Expedidos no prazo', fmtInt(S.ok), 'até o fim do dia D+2', '')}
    ${kpi('s3', 'Expedidos fora do prazo', fmtInt(S.late), fmtPct(S.shipped ? S.late / S.shipped : null) + ' dos expedidos', '')}
    ${kpi('s4', 'Vencidos sem expedir', fmtInt(S.overdue), 'impactam o SLA até serem expedidos', '')}
    ${kpi('s5', 'Lead time P50 / P90', `${fmtHours(S.leadMed)}`, `P90: ${fmtHours(quantile(S.leadH, 0.9))} · cadastro → expedição`, 'Percentis do tempo entre o cadastro no WMS e a expedição.')}
  </div>
  <div class="grid g2">
    <div class="card"><h3>SLA por dia da semana da emissão</h3><div class="desc">Identifica dias com emissão que a operação não absorve em D+2</div><div class="chart-box" id="c-wd"></div></div>
    <div class="card"><h3>Distribuição D+n</h3><div class="desc">Expedidos por dias decorridos desde a emissão</div>${legend([['var(--series-1)', 'Até D+2'], ['var(--serious)', 'Após D+2']])}<div class="chart-box" id="c-dn2"></div></div>
  </div>
  <div class="card mt"><div class="card-head"><div><h3>Evolução semanal</h3><div class="desc">Semanas por data de emissão (domingo a sábado)</div></div></div><div id="t-week"></div></div>
  <div class="card mt"><h3>SLA por operação (classificação)</h3><div class="desc">Clique para filtrar</div><div id="t-op"></div></div>`;
  columnChart($('#c-wd'), {
    categories: WD, height: 240, stacked: true,
    series: [{ key: 'otd', color: 'var(--series-1)', values: wd.map((x) => (x.m ? x.ok / x.m : 0)) }],
    refs: [{ value: SLA_TARGET, label: 'Meta', cls: 'target' }],
    yFormat: (v) => fmtPct(v, 0), topLabel: (i) => (wd[i].m ? fmtPct(wd[i].ok / wd[i].m, 0) : ''),
    tooltip: (i) => tt(WD[i], [['', 'Pedidos emitidos', fmtInt(wd[i].n)], ['', 'SLA D+2', fmtPct(wd[i].m ? wd[i].ok / wd[i].m : null)]]),
  });
  dnChart($('#c-dn2'), S);
  const cols = (first) => [
    { key: 'name', label: first },
    { key: 'pedidos', label: 'Pedidos', num: true, fmt: fmtInt, bar: true },
    { key: 'otd', label: 'SLA D+2', num: true, html: (r) => `${fmtPct(r.otd)} ${r.s.open && first === 'Semana' ? '<span class="badge" title="Semana com pedidos ainda dentro do prazo">em curso</span>' : otdDot(r.otd)}` },
    { key: 'dnAvg', label: 'Prazo médio', num: true, fmt: dn },
    { key: 'late', label: 'Exp. fora prazo', num: true, fmt: fmtInt },
    { key: 'overdue', label: 'Vencidos abertos', num: true, fmt: fmtInt },
  ];
  table($('#t-week'), 'week', cols('Semana'), weeks, { sortKey: 'w', sortDir: -1, footer: aggRow('Total', F) });
  table($('#t-op'), 'sla-op', cols('Operação'), [...groupBy(F, (r) => r.op)].map(([k, rows]) => aggRow(k, rows)).filter((r) => r.pedidos), { onRow: (r) => setFilterOnly('op', r.name) });
}

// ---------------------------------------------------------------- Capacidade
const weekOf = (t) => { const d = dayStart(t); return addDays(d, -new Date(d).getDay()); };
const capOf = (d) => { const w = new Date(d).getDay(); return w === 0 ? +state.cap.sun : w === 6 ? +state.cap.sat : +state.cap.wd; };

function renderCapacity(root, F) {
  const D = dimOnly().filter((r) => r.state !== 'cancel' && r.state !== 'noemi');
  const shippedBy = new Map(), dueBy = new Map(), emiBy = new Map();
  const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  D.forEach((r) => { if (r.exp != null) inc(shippedBy, dayStart(r.exp)); inc(dueBy, r.dueDay); inc(emiBy, r.emiDay); });
  const ws = state.weekStart;
  const wdays = daysBetween(ws, addDays(ws, 6));
  const occ = (d) => (capOf(d) && d <= dayStart(state.now) ? (shippedBy.get(d) || 0) / capOf(d) : null);
  const occColor = (v) => (v == null ? 'var(--grid)' : v > 1 ? 'var(--critical)' : v >= 0.9 ? 'var(--warning)' : 'var(--series-1)');
  const occBadge = (v, d) => (v == null ? `<span class="badge">${d > dayStart(state.now) ? 'futuro' : 'sem capacidade'}</span>` : v > 1 ? `<span class="badge bad">${fmtPct(v)}</span>` : v >= 0.9 ? `<span class="badge warn">${fmtPct(v)}</span>` : `<span class="badge good">${fmtPct(v)}</span>`);

  const pdays = daysBetween(state.from, state.to);
  root.innerHTML = `${chipsHtml(F)}
  <div class="card"><div class="card-head"><div><h3>Capacidade de expedição da semana</h3><div class="desc">Emitidos no dia, pedidos que vencem o D+2 no dia e expedidos realizados frente à capacidade · navegue pelas semanas</div></div>
    <div class="tools"><div class="week-nav"><button id="wPrev" aria-label="Semana anterior">‹</button><span>${d3(ws)} – ${d3(addDays(ws, 6))}</span><button id="wNext" aria-label="Próxima semana">›</button></div></div></div>
    ${legend([['var(--series-7)', 'Emitidos no dia'], ['var(--series-4)', 'Vencem D+2 no dia'], ['var(--series-1)', 'Expedidos'], ['var(--text-primary)', 'Capacidade', true]])}
    <div class="chart-box" id="c-week"></div>
    <div id="t-weekcap" class="mt"></div>
  </div>
  <div class="card mt"><div class="card-head"><div><h3>Expedições diárias × capacidade (período)</h3><div class="desc">Pedidos expedidos por data de expedição dentro do período selecionado; cor indica ocupação</div></div>
    <div class="cap-inputs"><label>Seg–Sex<br><input type="number" min="0" id="capWd" value="${state.cap.wd}"></label><label>Sábado<br><input type="number" min="0" id="capSat" value="${state.cap.sat}"></label><label>Domingo<br><input type="number" min="0" id="capSun" value="${state.cap.sun}"></label></div></div>
    ${legend([['var(--series-1)', '< 90%'], ['var(--warning)', '90% a 100%'], ['var(--critical)', '> 100%'], ['var(--text-primary)', 'Capacidade', true]])}
    <div class="chart-box" id="c-capday"></div></div>
  <div class="grid g2 mt">
    <div class="card"><h3>Quando os pedidos entram</h3><div class="desc">Cadastro no WMS por dia da semana × hora</div><div id="h-in"></div><div class="hm-scale">menos <span class="bar"></span> mais</div></div>
    <div class="card"><h3>Quando os pedidos saem</h3><div class="desc">Expedição por dia da semana × hora</div><div id="h-out"></div><div class="hm-scale">menos <span class="bar"></span> mais</div></div>
  </div>`;

  const S1 = (m) => wdays.map((d) => m.get(d) || 0);
  columnChart($('#c-week'), {
    categories: wdays.map((d) => WD[new Date(d).getDay()] + ' ' + d2(d)), stacked: false, height: 280,
    xLabel: (i) => `${WD[new Date(wdays[i]).getDay()]} ${d2(wdays[i])}`,
    xLabel2: (i) => `${fmtInt(shippedBy.get(wdays[i]) || 0)} / ${fmtInt(capOf(wdays[i]))}`,
    series: [{ key: 'e', color: 'var(--series-7)', values: S1(emiBy) }, { key: 'v', color: 'var(--series-4)', values: S1(dueBy) }, { key: 's', color: 'var(--series-1)', values: S1(shippedBy) }],
    refs: [{ values: wdays.map(capOf), cls: 'cap' }],
    highlight: (i) => wdays[i] === dayStart(state.now),
    tooltip: (i) => tt(`${WD[new Date(wdays[i]).getDay()]} ${d3(wdays[i])}`, [['var(--series-7)', 'Emitidos', fmtInt(emiBy.get(wdays[i]) || 0)], ['var(--series-4)', 'Vencem D+2', fmtInt(dueBy.get(wdays[i]) || 0)], ['var(--series-1)', 'Expedidos', fmtInt(shippedBy.get(wdays[i]) || 0)], ['', 'Capacidade', fmtInt(capOf(wdays[i]))], ['', 'Ocupação', fmtPct(occ(wdays[i]))]]),
  });
  const wrows = wdays.map((d) => ({ name: `${WD[new Date(d).getDay()]} ${d2(d)}`, d, emi: emiBy.get(d) || 0, due: dueBy.get(d) || 0, ship: shippedBy.get(d) || 0, cap: capOf(d), occ: occ(d) }));
  table($('#t-weekcap'), 'weekcap', [
    { key: 'name', label: 'Dia' }, { key: 'emi', label: 'Emitidos', num: true, fmt: fmtInt }, { key: 'due', label: 'Vencem D+2', num: true, fmt: fmtInt },
    { key: 'ship', label: 'Expedidos', num: true, fmt: fmtInt }, { key: 'cap', label: 'Capacidade', num: true, fmt: fmtInt }, { key: 'occ', label: 'Ocupação', num: true, html: (r) => occBadge(r.occ, r.d) },
  ], wrows, { sortKey: 'd', sortDir: 1 });
  $('#wPrev').onclick = () => { state.weekStart = addDays(state.weekStart, -7); render(); };
  $('#wNext').onclick = () => { state.weekStart = addDays(state.weekStart, 7); render(); };

  const shipVals = pdays.map((d) => shippedBy.get(d) || 0);
  const colorFor = pdays.map((d) => occColor(occ(d)));
  const buckets = ['var(--series-1)', 'var(--warning)', 'var(--critical)', 'var(--grid)'];
  columnChart($('#c-capday'), {
    categories: pdays.map(d2), height: 260, stacked: true, xLabel: (i) => d2(pdays[i]),
    series: buckets.map((c) => ({ key: c, color: c, values: shipVals.map((v, i) => (colorFor[i] === c ? v : 0)) })),
    refs: [{ values: pdays.map(capOf), cls: 'cap' }],
    tooltip: (i) => tt(`${WD[new Date(pdays[i]).getDay()]} ${d3(pdays[i])}`, [['', 'Expedidos', fmtInt(shipVals[i])], ['', 'Capacidade', fmtInt(capOf(pdays[i]))], ['', 'Ocupação', fmtPct(occ(pdays[i]))]]),
  });
  ['capWd', 'capSat', 'capSun'].forEach((id) => ($('#' + id).onchange = () => {
    state.cap = { wd: +$('#capWd').value || 0, sat: +$('#capSat').value || 0, sun: +$('#capSun').value || 0 };
    LS('cap', state.cap); render();
  }));

  const hm = (rows, key) => {
    const m = WD.map(() => Array(24).fill(0));
    rows.forEach((r) => { if (r[key] != null) { const d = new Date(r[key]); m[d.getDay()][d.getHours()]++; } });
    return m;
  };
  const hours = [...Array(24).keys()].map((h) => String(h).padStart(2, '0') + 'h');
  const inRows = F.filter((r) => r.state !== 'cancel');
  const outRows = D.filter((r) => r.exp != null && dayStart(r.exp) >= state.from && dayStart(r.exp) <= state.to);
  heatmap($('#h-in'), { rows: WD, cols: hours, values: hm(inRows, 'cad'), tooltip: (i, j, v) => tt(`${WD[i]} · ${hours[j]}`, [['', 'Pedidos cadastrados', fmtInt(v)]]) });
  heatmap($('#h-out'), { rows: WD, cols: hours, values: hm(outRows, 'exp'), tooltip: (i, j, v) => tt(`${WD[i]} · ${hours[j]}`, [['', 'Pedidos expedidos', fmtInt(v)]]) });
}

// ---------------------------------------------------------------- Transportadoras
function renderCarriers(root, F) {
  const rows = [...groupBy(F, (r) => r.transp)].map(([k, rs]) => aggRow(k, rs)).filter((r) => r.pedidos);
  const tot = rows.reduce((s, r) => s + r.pedidos, 0) || 1;
  rows.forEach((r) => (r.share = r.pedidos / tot));
  root.innerHTML = `${chipsHtml(F)}
  <div class="card"><div class="card-head"><div><h3>Ranking de transportadoras</h3><div class="desc">Clique em uma linha para filtrar todo o painel pela transportadora</div></div>
    <div class="tools"><button class="btn" id="expCarr">Exportar CSV</button></div></div><div id="t-carr"></div></div>
  <div class="card mt"><h3>Composição do SLA por transportadora</h3><div class="desc">Participação de cada situação nos pedidos da transportadora</div>
    ${legend(['ok', 'late', 'open', 'overdue'].map((k) => [COLORS[k], STATE_LABEL[k]]))}<div id="c-comp"></div></div>`;
  const cols = [
    { key: 'name', label: 'Transportadora', html: (r) => `<span title="${esc(r.name)}">${esc(shortCarrier(r.name))}</span>`, csv: (r) => r.name },
    { key: 'pedidos', label: 'Pedidos', num: true, fmt: fmtInt, bar: true },
    { key: 'share', label: '% part.', num: true, fmt: (v) => fmtPct(v) },
    { key: 'uni', label: 'Unidades', num: true, fmt: fmtInt },
    { key: 'expRate', label: '% expedido', num: true, fmt: (v) => fmtPct(v) },
    { key: 'otd', label: 'SLA D+2', num: true, fmt: (v) => fmtPct(v) },
    { key: 'st', label: '', html: (r) => otdBadge(r.otd), csv: () => '' },
    { key: 'dnAvg', label: 'Prazo médio', num: true, fmt: dn },
    { key: 'leadMed', label: 'Lead time P50', num: true, fmt: fmtHours },
    { key: 'late', label: 'Exp. fora prazo', num: true, fmt: fmtInt },
    { key: 'backlog', label: 'Em aberto', num: true, fmt: fmtInt },
    { key: 'overdue', label: 'Vencidos abertos', num: true, fmt: fmtInt },
  ];
  table($('#t-carr'), 'carr', cols, rows, { footer: { ...aggRow('Total', F), share: 1 }, onRow: (r) => setFilterOnly('transp', r.name) });
  $('#expCarr').onclick = () => exportCSV('transportadoras.csv', cols.filter((c) => c.key !== 'st'), rows);
  const comp = $('#c-comp');
  comp.innerHTML = `<div class="hbars">${rows.sort((a, b) => b.pedidos - a.pedidos).map((r) => {
    const s = r.s, n = s.ok + s.late + s.open + s.overdue || 1;
    const segs = ['ok', 'late', 'open', 'overdue'].map((k) => ({ k, w: (s[k] / n) * 100 })).filter((x) => x.w > 0);
    return `<div class="hbar-row" data-n="${esc(r.name)}"><div class="hbar-label" title="${esc(r.name)}">${esc(shortCarrier(r.name))}</div>
      <div style="display:flex;gap:2px;height:14px">${segs.map((x, i) => `<div data-k="${x.k}" style="width:${x.w}%;background:${COLORS[x.k]};border-radius:${i === 0 ? '4px 0 0 4px' : '0'} ${i === segs.length - 1 ? '4px 4px' : '0 0'} ${i === 0 ? '4px' : '0'}"></div>`).join('')}</div>
      <div class="hbar-val">${fmtInt(r.pedidos)}</div></div>`;
  }).join('')}</div>`;
  $$('.hbar-row', comp).forEach((row) => {
    const r = rows.find((x) => x.name === row.dataset.n);
    row.addEventListener('mousemove', (e) => showTip(e, tt(r.name, ['ok', 'late', 'open', 'overdue'].map((k) => [COLORS[k], STATE_LABEL[k], `${fmtInt(r.s[k])} (${fmtPct(r.s[k] / (r.pedidos || 1))})`]))));
    row.addEventListener('mouseleave', hideTip);
  });
}

// ---------------------------------------------------------------- Operação & Etapas
function renderOps(root, F) {
  const shipped = F.filter((r) => r.exp != null && r.state !== 'cancel');
  const st = stageTimes(shipped);
  const valid = F.filter((r) => r.state !== 'cancel' && r.state !== 'noemi');
  const prof = [['1 unidade', (r) => r.uni === 1], ['2 unidades', (r) => r.uni === 2], ['3 a 5', (r) => r.uni >= 3 && r.uni <= 5], ['6 a 10', (r) => r.uni >= 6 && r.uni <= 10], ['11 ou mais', (r) => r.uni > 10]];
  const status = [...groupBy(F, (r) => r.status)].map(([k, rs]) => ({ k, n: rs.length })).sort((a, b) => b.n - a.n);
  root.innerHTML = `${chipsHtml(F)}
  <div class="grid g2">
    <div class="card"><h3>Tempo por etapa do fluxo WMS</h3><div class="desc">Mediana (P50) em pedidos expedidos · passe o mouse para ver P90 e média — a maior barra é o gargalo</div><div id="c-stage"></div></div>
    <div class="card"><h3>Status no WMS</h3><div class="desc">Distribuição atual dos pedidos do recorte</div><div id="c-status"></div></div>
  </div>
  <div class="card mt"><h3>Por operação (classificação tipo pedido)</h3><div class="desc">Clique para filtrar</div><div id="t-op2"></div></div>
  <div class="grid g2 mt">
    <div class="card"><h3>Perfil dos pedidos · unidades</h3><div class="desc">Pedidos por quantidade de unidades</div><div id="c-prof"></div></div>
    <div class="card"><h3>Perfil dos pedidos · SKUs</h3><div class="desc">Pedidos por quantidade de SKUs distintos</div><div id="c-sku"></div></div>
  </div>`;
  hbarChart($('#c-stage'), st.map((s) => ({ label: s.label, value: s.med || 0, display: fmtHours(s.med), color: 'var(--series-1)', tooltip: tt(s.label, [['', 'Mediana (P50)', fmtHours(s.med)], ['', 'P90', fmtHours(s.p90)], ['', 'Média', fmtHours(s.avg)], ['', 'Pedidos medidos', fmtInt(s.n)]]) })));
  hbarChart($('#c-status'), status.map((s) => ({ label: s.k, value: s.n, color: s.k === 'CANCELADO' || s.k.includes('CORTE') ? 'var(--serious)' : 'var(--series-1)', tooltip: tt(s.k, [['', 'Pedidos', fmtInt(s.n)], ['', '% do recorte', fmtPct(s.n / (F.length || 1))]]) })));
  const cols = (first) => [
    { key: 'name', label: first }, { key: 'pedidos', label: 'Pedidos', num: true, fmt: fmtInt, bar: true }, { key: 'uni', label: 'Unidades', num: true, fmt: fmtInt },
    { key: 'otd', label: 'SLA D+2', num: true, fmt: (v) => fmtPct(v) }, { key: 'dnAvg', label: 'Prazo médio', num: true, fmt: dn },
    { key: 'leadMed', label: 'Lead time P50', num: true, fmt: fmtHours }, { key: 'overdue', label: 'Vencidos abertos', num: true, fmt: fmtInt },
    { key: 'cancelRate', label: '% cancel.', num: true, fmt: (v) => fmtPct(v) }, { key: 'corteRate', label: '% corte', num: true, fmt: (v) => fmtPct(v) },
  ];
  const clsName = new Map(state.all.map((r) => [r.op, r.cls]));
  table($('#t-op2'), 'op2', cols('Operação'), [...groupBy(F, (r) => r.op)].map(([k, rs]) => aggRow(clsName.get(k) || k, rs)).filter((r) => r.pedidos || r.s.cancel), {
    onRow: (r) => setFilterOnly('op', /^(B\d{3}_B\d{3})/.exec(r.name)?.[1] || r.name),
  });
  const skuProf = [['1 SKU', (r) => r.sku === 1], ['2 SKUs', (r) => r.sku === 2], ['3 a 5', (r) => r.sku >= 3 && r.sku <= 5], ['6 ou mais', (r) => r.sku > 5]];
  hbarChart($('#c-sku'), skuProf.map(([l, f]) => { const n = valid.filter(f).length; return { label: l, value: n, display: fmtPct(n / (valid.length || 1), 1), tooltip: tt(l, [['', 'Pedidos', fmtInt(n)]]) }; }));
  hbarChart($('#c-prof'), prof.map(([l, f]) => { const n = valid.filter(f).length; return { label: l, value: n, display: fmtPct(n / (valid.length || 1), 1), tooltip: tt(l, [['', 'Pedidos', fmtInt(n)]]) }; }));
}

// ---------------------------------------------------------------- Backlog
function renderBacklog(root, F) {
  const today = dayStart(state.now);
  const open = F.filter((r) => r.state === 'open' || r.state === 'overdue');
  const od = open.filter((r) => r.state === 'overdue');
  const dueToday = open.filter((r) => r.dueDay === today).length;
  const dueTomorrow = open.filter((r) => r.dueDay === addDays(today, 1)).length;
  const oldest = open.reduce((m, r) => Math.max(m, r.age || 0), 0);
  const ages = ['D+0', 'D+1', 'D+2', 'D+3', 'D+4 a 7', 'D+8 a 14', 'D+15+'];
  const ageIdx = (a) => (a <= 3 ? a : a <= 7 ? 4 : a <= 14 ? 5 : 6);
  const ag = { open: ages.map(() => 0), overdue: ages.map(() => 0) };
  open.forEach((r) => ag[r.state][ageIdx(r.age || 0)]++);
  root.innerHTML = `${chipsHtml(F)}
  <div class="grid g-kpi">
    ${kpi('b1', 'Pedidos em aberto', fmtInt(open.length), `${fmtInt(open.reduce((s, r) => s + r.uni, 0))} unidades`, 'Emitidos no período e ainda não expedidos.')}
    ${kpi('b2', 'Atrasados (prazo vencido)', fmtInt(od.length), od.length ? '<span class="badge bad">ação imediata</span>' : '<span class="badge good">sem atrasos</span>', '')}
    ${kpi('b3', 'Vencem hoje', fmtInt(dueToday), `prazo D+2 termina em ${d2(today)}`, '')}
    ${kpi('b4', 'Vencem amanhã', fmtInt(dueTomorrow), `prazo D+2 termina em ${d2(addDays(today, 1))}`, '')}
    ${kpi('b5', 'Pedido mais antigo', oldest + ' dias', 'desde a emissão', '')}
  </div>
  <div class="grid g2">
    <div class="card"><h3>Aging do backlog</h3><div class="desc">Dias desde a emissão dos pedidos em aberto</div>${legend([[COLORS.open, STATE_LABEL.open], [COLORS.overdue, STATE_LABEL.overdue]])}<div class="chart-box" id="c-age"></div></div>
    <div class="card"><h3>Backlog por etapa atual</h3><div class="desc">Em que ponto do fluxo os pedidos estão parados</div><div id="c-pipe2"></div>
      <h3 class="mt">Backlog atrasado por transportadora</h3><div class="desc"></div><div id="c-odc"></div></div>
  </div>
  <div class="card mt"><div class="card-head"><div><h3>Lista de pedidos</h3><div class="desc">Lista acionável para a operação — exporte para tratar com as transportadoras</div></div>
    <div class="table-tools"><div class="seg" id="bMode"><button data-v="overdue">Atrasados em aberto</button><button data-v="open">Em aberto no prazo</button><button data-v="late">Expedidos fora do prazo</button></div>
    <input class="search" id="bSearch" placeholder="Buscar pedido, NF, canal, transportadora…" value="${esc(state.backlogSearch)}"><button class="btn primary" id="bExport">Exportar CSV</button></div></div>
    <div id="t-orders" class="mt"></div></div>`;
  columnChart($('#c-age'), {
    categories: ages, height: 250, stacked: true,
    series: [{ key: 'open', color: COLORS.open, values: ag.open }, { key: 'overdue', color: COLORS.overdue, values: ag.overdue }],
    topLabel: (i) => fmtInt(ag.open[i] + ag.overdue[i]),
    tooltip: (i) => tt(ages[i], [[COLORS.open, 'No prazo', fmtInt(ag.open[i])], [COLORS.overdue, 'Atrasados', fmtInt(ag.overdue[i])]]),
  });
  pipelineBars($('#c-pipe2'), open);
  hbarChart($('#c-odc'), [...groupBy(od, (r) => r.transp)].map(([k, rs]) => ({ label: shortCarrier(k), raw: k, value: rs.length, color: 'var(--critical)', tooltip: tt(k, [['', 'Atrasados em aberto', fmtInt(rs.length)]]) })).sort((a, b) => b.value - a.value), { onClick: (d) => setFilterOnly('transp', d.raw) });

  $$('#bMode button').forEach((b) => {
    b.classList.toggle('on', b.dataset.v === state.backlogMode);
    b.onclick = () => { state.backlogMode = b.dataset.v; render(); };
  });
  const cols = [
    { key: 'pedido', label: 'Pedido' }, { key: 'nf', label: 'NF' }, ...(state.sap ? [{ key: 'canal', label: 'Canal' }] : []), { key: 'op', label: 'Operação' },
    { key: 'transp', label: 'Transportadora', fmt: (v) => esc(shortCarrier(v)), csv: (r) => r.transp }, { key: 'status', label: 'Status WMS' },
    { key: 'etapa', label: 'Etapa' }, { key: 'emiDay', label: 'Emitido em', num: true, fmt: d3, csv: (r) => d3(r.emiDay) },
    { key: 'dueDay', label: 'Prazo D+2', num: true, fmt: d3, csv: (r) => d3(r.dueDay) },
    { key: 'exp', label: 'Expedido em', num: true, fmt: dt, csv: (r) => (r.exp ? dt(r.exp) : '') },
    { key: 'atraso', label: 'Dias de atraso', num: true, fmt: (v) => (v > 0 ? `<b>${v}</b>` : '–'), csv: (r) => r.atraso },
    { key: 'uni', label: 'Unid.', num: true, fmt: fmtInt },
  ];
  const listRows = () => {
    const q = state.backlogSearch.trim().toUpperCase();
    return F.filter((r) => r.state === state.backlogMode).map((r) => ({
      ...r, etapa: pipelineStage(r),
      atraso: Math.max(0, Math.floor(((r.exp ?? state.now) - r.deadline) / DAY) + ((r.exp ?? state.now) > r.deadline ? 1 : 0)),
    })).filter((r) => !q || `${r.pedido} ${r.nf} ${r.canal} ${r.transp} ${r.op} ${r.status}`.toUpperCase().includes(q));
  };
  const draw = () => table($('#t-orders'), 'orders', cols, listRows(), { sortKey: 'atraso', limit: 500 });
  draw();
  $('#bSearch').oninput = (e) => { state.backlogSearch = e.target.value; draw(); };
  $('#bExport').onclick = () => exportCSV(`pedidos_${state.backlogMode}_${isoDay(state.now)}.csv`, cols, listRows());
}

// ---------------------------------------------------------------- Base & metodologia
function renderData(root) {
  const A = state.all;
  const emis = A.map((r) => r.emiDay).filter((v) => v != null);
  const noEmi = A.filter((r) => r.emiDay == null).length;
  const total = state.source?.totalRows;
  const ops = state.options.op;
  const sapR = sapRecords(state.sap);
  const sapRem = sapR.filter((r) => r.rem);
  const sapHit = sapRem.filter((r) => state.wmsKeys.has(r.rem)).length;
  const viaSap = A.filter((r) => r.viaSap).length;
  const src = state.source;
  root.innerHTML = `
  <div class="grid g-kpi">
    ${kpi('d1', 'Linhas na extração', total ? fmtInt(total) : '–', esc(state.source?.file || ''), 'Total de linhas do arquivo exportado do WMS, antes do tratamento.')}
    ${kpi('d2', 'Pedidos marketplace', fmtInt(A.length), state.sap ? `${fmtInt(viaSap)} identificados pela ZSD377` : 'Canal de Venda = MARKETPLACE no WMS', 'Remessas da ZSD377 (Marketplace 1/2/3, centros B123/B125) encontradas no WMS, mais pedidos com Canal de Venda = MARKETPLACE no WMS.')}
    ${kpi('d3', 'Remessas ZSD377 no WMS', state.sap ? fmtPct(sapRem.length ? sapHit / sapRem.length : null) : '–', state.sap ? `${fmtInt(sapHit)} de ${fmtInt(sapRem.length)} remessas` : 'ZSD377 não carregada', 'Cobertura do cruzamento: remessas da ZSD377 tratada que existem na extração do WMS. As que faltam costumam ter sido emitidas depois da extração do WMS.')}
    ${kpi('d4', 'Emissões entre', emis.length ? d2(Math.min(...emis)) + ' e ' + d2(Math.max(...emis)) : '–', 'campo Emitido em', '')}
    ${kpi('d5', 'Sem data de emissão', fmtInt(noEmi), fmtPct(A.length ? noEmi / A.length : null) + ' — fora dos indicadores', '')}
  </div>
  <div class="grid g2">
    <div class="card"><h3>Pedidos marketplace por operação</h3><div class="desc">Base completa, sem filtros</div><div id="c-opall"></div></div>
    <div class="card"><h3>Atualizar as bases</h3><div class="desc">Extração do Senior WMS (CSV) e transação SAP ZSD377 (.xlsx ou CSV) — de preferência extraídas no mesmo momento</div>
      <div class="drop" id="drop2">${ICON_SHEET}<p><b>Arraste os arquivos aqui</b> ou clique para selecionar</p><p class="note">Processamento 100% local. Pode enviar os dois juntos ou um de cada vez; o tipo é reconhecido pelo cabeçalho. Dados pessoais (Destinatário, nome, CPF/CNPJ e endereço do cliente) são descartados.</p></div></div>
  </div>
  <div class="card mt"><div class="card-head"><div><h3>Publicação para o time</h3><div class="desc">Quem abre o painel vê sempre a última base publicada</div></div>
    ${getToken() || state.source.unpublished ? '<div class="tools"><button class="btn primary" id="dPub">Publicar base atual</button></div>' : ''}</div>
    <dl class="def">
      <dt>Situação</dt><dd>${state.source.unpublished ? '<b>Base só neste navegador</b> — ainda não publicada' : state.source.publishedAt ? 'Publicada para o time' : 'Base local de desenvolvimento'}</dd>
      <dt>Extraída do WMS</dt><dd>${dt(state.source.extractedAt)} (${ago(state.source.extractedAt)})</dd>
      <dt>ZSD377 (SAP)</dt><dd>${src.sapFile ? `${esc(src.sapFile)} · ${fmtInt(sapR.length)} linhas marketplace de ${fmtInt(src.sapTotalRows)} · arquivo de ${dt(src.sapExtractedAt)}` : 'Não carregada — sem ela os canais de venda não aparecem'}</dd>
      <dt>Publicada</dt><dd>${state.source.publishedAt ? dt(state.source.publishedAt) + (state.source.publishedBy ? ' por ' + esc(state.source.publishedBy) : '') : '–'}</dd>
      <dt>Selo de atualização</dt><dd>🟢 até ${FRESH.greenH} h · 🟡 até ${FRESH.yellowH} h · 🔴 acima disso, contado a partir da extração (número no nome <code>Exportacao_&lt;número&gt;.csv</code> ou, sem ele, a última data da base).</dd>
    </dl></div>
  <div class="card mt"><h3>Tratamento da base</h3><div class="desc">O que acontece com a extração ao ser carregada</div>
    <ol class="steps">
      <li><b>Leitura</b> do CSV exportado do Senior WMS (UTF-8 ou Windows-1252, separador vírgula ou ponto e vírgula) e da ZSD377 (.xlsx ou CSV).</li>
      <li><b>Tratamento da ZSD377:</b> mantém só <code>Esc. Vendas</code> B152, B154 e B155 (Marketplace 1, 2 e 3) e <code>Centro</code> B123 e B125, e só as colunas Remessa, Equipe Vendas, Esc. Vendas, Centro, valor, Status SAP e datas.</li>
      <li><b>Cruzamento:</b> a <code>Remessa</code> do SAP é comparada com o <code>Pedido de Venda</code> do WMS. Pedido encontrado = marketplace, com o canal da <code>Equipe Vendas</code>. Pedidos com <code>Canal de Venda = MARKETPLACE</code> no WMS que não estão na ZSD377 aparecem como "Não identificado".</li>
      <li><b>Privacidade:</b> descarta o Destinatário do WMS e nome, CPF/CNPJ, cidade e CEP do cliente da ZSD377.</li>
      <li><b>Normalização:</b> converte datas, quantidades, operação (ex.: B124_B110) e calcula prazo D+2, D+n e situação do SLA de cada pedido.</li>
      <li><b>Armazenamento local:</b> a base tratada fica salva neste navegador até a próxima carga.</li>
    </ol></div>
  <div class="card mt"><h3>Definições dos indicadores</h3><div class="desc">Regras aplicadas em todo o painel</div>
    <dl class="def">
      <dt>Escopo</dt><dd>Pedidos do WMS cuja remessa está na ZSD377 tratada (Marketplace 1, 2 e 3 · centros B123 e B125), mais os marcados como <b>Canal de Venda = MARKETPLACE</b> no WMS.</dd>
      <dt>Canal de venda</dt><dd>Coluna <b>Equipe Vendas</b> da ZSD377 (ex.: BMH-Mercado Livre → Mercado Livre).</dd>
      <dt>Faturamento (GMV)</dt><dd>Soma de <b>Val.total incl.imp.</b> da ZSD377 dos pedidos não cancelados; ticket médio = faturamento ÷ pedidos.</dd>
      <dt>Data de referência</dt><dd>Todos os filtros de período usam <b>Emitido em</b>. Pedidos sem essa data ficam fora dos indicadores.</dd>
      <dt>Prazo (SLA D+2)</dt><dd>Fim do dia D+2 a partir da emissão (ex.: emitido seg → expedir até 23:59 de qua). Em <b>dias úteis</b>, sábados e domingos não contam (feriados não considerados).</dd>
      <dt>SLA D+2 (OTD)</dt><dd>Expedidos no prazo ÷ (expedidos + pedidos em aberto com prazo vencido). Pedidos em aberto ainda no prazo não entram no cálculo. Meta: ${fmtPct(SLA_TARGET, 0)}.</dd>
      <dt>Prazo médio (D+n)</dt><dd>Média de dias corridos (ou úteis) entre a data de emissão e a data de expedição.</dd>
      <dt>Lead time</dt><dd>Horas entre <b>Cadastrada em</b> e <b>Expedido em</b>; mostrado em mediana (P50) e P90 por ser robusto a outliers.</dd>
      <dt>Backlog</dt><dd>Pedidos emitidos no período, não cancelados e sem data de expedição. <b>Atrasado</b> quando o prazo D+2 já passou em relação à data/hora da extração.</dd>
      <dt>Operação</dt><dd>Código da classificação do pedido (ex.: B123_B110, B124_B110).</dd>
      <dt>Capacidade</dt><dd>Configurável na aba Expedição &amp; Capacidade. Ocupação = expedidos no dia ÷ capacidade.</dd>
      <dt>Data/hora de referência</dt><dd>Maior data/hora encontrada na extração (${dt(state.now)}) — usada como "agora" para atrasos e aging.</dd>
    </dl></div>`;
  hbarChart($('#c-opall'), ops.map((s) => ({ label: s.value, value: s.n, tooltip: tt(s.value, [['', 'Pedidos', fmtInt(s.n)], ['', '% do marketplace', fmtPct(s.n / (A.length || 1))]]) })));
  bindDrop($('#drop2'));
  if ($('#dPub')) $('#dPub').onclick = () => openPublish(false);
}

// ---------------------------------------------------------------- eventos
function bindDrop(zone) {
  zone.addEventListener('click', () => $('#fileInput').click());
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });
}

$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.view = b.dataset.view;
  location.hash = state.view;
  document.documentElement.classList.remove('nav-open');
  render();
  window.scrollTo({ top: 0 });
});
$('#fPreset').addEventListener('change', (e) => { state.preset = e.target.value; applyPreset(state.preset); buildFilters(); saveFilters(); render(); });
['fFrom', 'fTo'].forEach((id) => $('#' + id).addEventListener('change', () => {
  if (!$('#fFrom').value || !$('#fTo').value) return;
  state.preset = 'custom';
  state.from = fromIso($('#fFrom').value);
  state.to = fromIso($('#fTo').value);
  if (state.to < state.from) [state.from, state.to] = [state.to, state.from];
  buildFilters(); saveFilters(); render();
}));
$('#fRule').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.dataset.v === state.rule) return;
  state.rule = b.dataset.v; LS('rule', state.rule);
  applySla(state.all, state.rule, state.now);
  buildFilters(); render();
});
$('#fReset').addEventListener('click', () => {
  state.sel = { canal: null, op: null, transp: null };
  state.preset = 'all'; applyPreset('all');
  buildFilters(); saveFilters(); render();
});
// menu: desktop recolhe para trilho de ícones; em telas pequenas vira gaveta
const mobileNav = () => matchMedia('(max-width: 900px)').matches;
const root = document.documentElement;
function syncMenuAria() { $('#btnMenu').setAttribute('aria-expanded', String(mobileNav() ? root.classList.contains('nav-open') : !root.classList.contains('side-collapsed'))); }
$('#btnMenu').addEventListener('click', () => {
  if (mobileNav()) root.classList.toggle('nav-open');
  else { root.classList.toggle('side-collapsed'); localStorage.setItem('cm-collapsed', root.classList.contains('side-collapsed') ? '1' : '0'); setTimeout(render, 240); }
  syncMenuAria();
});
$('#scrim').addEventListener('click', () => { root.classList.remove('nav-open'); syncMenuAria(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('nav-open')) { root.classList.remove('nav-open'); syncMenuAria(); } });
syncMenuAria();
$('#btnUpload').addEventListener('click', () => $('#fileInput').click());
$('#pubGo').addEventListener('click', doPublish);
$('#pubLater').addEventListener('click', () => $('#pubDialog').close());
$('#pubForget').addEventListener('click', () => { clearToken(); $('#pubTokenBox').hidden = false; $('#pubTokenOk').hidden = true; toast('Token removido deste computador.'); });
$('#fileInput').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });
$('#btnTheme').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = cur;
  localStorage.setItem('cm-theme', cur);
  render();
});
let rt;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 150); });
bindDrop($('#drop'));

const h = location.hash.slice(1);
if (VIEWS[h]) state.view = h;
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS[v] && v !== state.view) { state.view = v; render(); } });
$('#btnLogout').addEventListener('click', logout);
requireLogin((sess) => {
  const name = displayName(sess.email);
  const ini = name.split(' ').map((p) => p[0]).slice(0, 2).join('');
  $('#sideUser').innerHTML = `<span class="avatar" title="${esc(sess.email)}">${esc(ini)}</span><span class="who"><b>${esc(name)}</b><span>${esc(sess.email)}</span></span>`;
  if (!localStorage.getItem('cm-pub-name')) localStorage.setItem('cm-pub-name', name);
  loadInitial();
});
