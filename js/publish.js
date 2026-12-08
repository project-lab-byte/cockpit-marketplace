// Publicação da base para o time (GitHub) e leitura da base publicada.
// A base tratada (só MARKETPLACE, sem dados pessoais) é gravada em data/publicado/marketplace.json
// pelo GitHub Contents API; o GitHub Pages republica o site sozinho a cada envio (~1 min).

export const PUB_PATH = 'data/publicado/marketplace.json';
const DEFAULT_REPO = 'project-lab-byte/cockpit-marketplace';
const K_TOKEN = 'cm-gh-token';

/** Repositório deste site: deduzido do endereço do GitHub Pages (dono.github.io/repo), senão o padrão. */
export function repoName() {
  const m = /^([\w-]+)\.github\.io$/i.exec(location.hostname);
  const seg = location.pathname.split('/').filter(Boolean)[0];
  return m && seg ? `${m[1]}/${seg}` : DEFAULT_REPO;
}

// ---- token: tudo que lê/grava/apaga o token passa por estas três funções (nunca vai para log ou mensagem)
export const getToken = () => { try { return localStorage.getItem(K_TOKEN) || ''; } catch { return ''; } };
export const saveToken = (t) => { try { localStorage.setItem(K_TOKEN, t); } catch { /* sem storage */ } };
export const clearToken = () => { try { localStorage.removeItem(K_TOKEN); } catch { /* sem storage */ } };

const gh = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });

/** Confere se o token tem escrita no repositório. Devolve { ok, login, erro }. */
export async function checkToken(token, repo = repoName()) {
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}`, { headers: gh(token), cache: 'no-store' });
    if (r.status === 401) return { ok: false, erro: 'Token inválido ou expirado.' };
    if (!r.ok) return { ok: false, erro: 'O token não tem acesso a este repositório.' };
    const j = await r.json();
    if (j.permissions && j.permissions.push === false) return { ok: false, erro: 'O token não tem permissão de escrita (Contents: Read and write).' };
    let login = '';
    try { const u = await fetch('https://api.github.com/user', { headers: gh(token) }); if (u.ok) login = (await u.json()).login || ''; } catch { /* opcional */ }
    return { ok: true, login };
  } catch {
    return { ok: false, erro: 'Sem conexão com o GitHub.' };
  }
}

function b64(text) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Grava o JSON publicado (substitui o anterior). */
export async function publish(token, payload, repo = repoName()) {
  const api = `https://api.github.com/repos/${repo}/contents/${PUB_PATH}`;
  const h = gh(token);
  let sha;
  const ex = await fetch(api + '?ref=main', { headers: h, cache: 'no-store' });
  if (ex.ok) sha = (await ex.json()).sha;
  const r = await fetch(api, {
    method: 'PUT', headers: h,
    body: JSON.stringify({ message: `data: nova base marketplace (${payload.meta.file || 'upload'})`, content: b64(JSON.stringify(payload)), sha, branch: 'main' }),
  });
  if (!r.ok) {
    throw new Error(r.status === 401 ? 'Token inválido ou expirado.'
      : r.status === 403 || r.status === 404 ? 'O token não tem permissão de escrita neste repositório.'
      : r.status === 409 ? 'Outra pessoa publicou ao mesmo tempo. Tente de novo.'
      : `GitHub respondeu ${r.status}.`);
  }
}

/** Base publicada servida pelo próprio site (sem token). null se ainda não houver. */
export async function fetchPublished() {
  try {
    const r = await fetch(`${PUB_PATH}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.matrix && j.meta ? j : null;
  } catch { return null; }
}

/** Horário da extração: número epoch (ms) no nome Exportacao_<ms>.csv, senão a maior data da base. */
export function extractionTime(fileName, fallback) {
  const m = /(\d{13})/.exec(fileName || '');
  const t = m ? +m[1] : NaN;
  return t > 1.5e12 && t < 4e12 ? t : fallback;
}

/** Idade -> nível do selo. Verde até 2 h, amarelo até 4 h, vermelho acima (mesma régua do Cockpit Logístico). */
export const FRESH = { greenH: 2, yellowH: 4 };
export function freshness(extractedAt, now = Date.now()) {
  const h = (now - extractedAt) / 3600000;
  return h <= FRESH.greenH ? 'good' : h <= FRESH.yellowH ? 'warn' : 'bad';
}
export function ago(t, now = Date.now()) {
  const min = Math.max(0, Math.round((now - t) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `há ${h} h${min % 60 ? ' ' + (min % 60) + ' min' : ''}`;
  return `há ${Math.floor(h / 24)} dias`;
}
