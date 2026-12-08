// Acesso ao painel: e-mail corporativo @mideacarrier.com + senha criada no primeiro acesso.
// Site estático: a senha é guardada como hash (PBKDF2 + sal) só neste navegador e o navegador
// pode salvá-la no gerenciador de senhas. Funciona como portão de acesso, não como backend de autenticação.

export const DOMAIN = 'mideacarrier.com';
const K_USERS = 'cm-users';       // { email: { salt, hash, createdAt } }
const K_SESSION = 'cm-session';   // { email, exp }
const SESSION_H = 12, REMEMBER_D = 7;
const MAX_TRIES = 5, LOCK_S = 30;

const $ = (s) => document.querySelector(s);
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (h) => Uint8Array.from(h.match(/.{2}/g).map((x) => parseInt(x, 16)));

export const normEmail = (v) => {
  let e = String(v || '').trim().toLowerCase();
  if (e && !e.includes('@')) e += '@' + DOMAIN;
  return e;
};
export const validEmail = (e) => new RegExp(`^[a-z0-9._%+-]+@${DOMAIN.replace('.', '\\.')}$`).test(e);
export const passwordIssue = (p) => (p.length < 8 ? 'Use pelo menos 8 caracteres.' : !/[a-zA-Z]/.test(p) || !/\d/.test(p) ? 'Combine letras e números.' : '');

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, key, 256));
}
const users = () => { try { return JSON.parse(localStorage.getItem(K_USERS) || '{}'); } catch { return {}; } };
const hasUser = (email) => !!users()[email];

async function createUser(email, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const all = users();
  all[email] = { salt: hex(salt), hash: await derive(password, salt), createdAt: Date.now() };
  localStorage.setItem(K_USERS, JSON.stringify(all));
}
async function checkUser(email, password) {
  const u = users()[email];
  if (!u) return false;
  return (await derive(password, unhex(u.salt))) === u.hash;
}
function forgetUser(email) {
  const all = users();
  delete all[email];
  localStorage.setItem(K_USERS, JSON.stringify(all));
}

export function session() {
  for (const st of [sessionStorage, localStorage]) {
    try {
      const s = JSON.parse(st.getItem(K_SESSION) || 'null');
      if (s && s.exp > Date.now() && validEmail(s.email)) return s;
    } catch { /* ignora */ }
  }
  return null;
}
function startSession(email, remember) {
  const s = { email, exp: Date.now() + (remember ? REMEMBER_D * 864e5 : SESSION_H * 36e5) };
  (remember ? localStorage : sessionStorage).setItem(K_SESSION, JSON.stringify(s));
}
export function logout() {
  sessionStorage.removeItem(K_SESSION);
  localStorage.removeItem(K_SESSION);
  location.reload();
}

/** Nome amigável a partir do e-mail (nome.sobrenome -> Nome Sobrenome). */
export function displayName(email) {
  return email.split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
}

/** Mostra a tela de login (se preciso) e chama onReady(session) quando o acesso for liberado. */
export function requireLogin(onReady) {
  const s = session();
  if (s) { document.documentElement.classList.add('authed'); onReady(s); return; }
  document.documentElement.classList.remove('authed');
  const form = $('#loginForm');
  const email = $('#lgEmail'), pass = $('#lgPass'), conf = $('#lgConf');
  const err = $('#lgErr'), btn = $('#lgGo');
  let mode = 'login', tries = 0, lockUntil = 0;

  const setMode = (m) => {
    mode = m;
    form.dataset.mode = m;
    $('#lgConfWrap').hidden = m !== 'create';
    conf.required = m === 'create';
    pass.autocomplete = m === 'create' ? 'new-password' : 'current-password';
    $('#lgHint').textContent = m === 'create' ? 'Senha com no mínimo 8 caracteres, combinando letras e números. O navegador pode salvá-la para os próximos acessos.' : '';
    $('#lgHint').hidden = m !== 'create';
    btn.querySelector('span').textContent = m === 'create' ? 'Criar senha e entrar' : 'Entrar';
    $('#loginForm h2').textContent = m === 'create' ? 'Primeiro acesso' : 'Bem-vindo de volta';
    $('#loginForm .lg-lead').textContent = m === 'create' ? 'Crie sua senha para acessar o painel' : 'Entre com seu e-mail corporativo';
    $('#lgForgot').hidden = m !== 'login' || !hasUser(normEmail(email.value));
  };
  const showErr = (msg) => {
    err.textContent = msg; err.hidden = !msg;
    if (msg) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); }
  };
  const syncMode = () => {
    const e = normEmail(email.value);
    if (validEmail(e)) setMode(hasUser(e) ? 'login' : 'create'); else setMode('login');
  };

  email.addEventListener('blur', () => {
    const e = normEmail(email.value);
    if (email.value && e !== email.value) email.value = e;
    if (email.value && !validEmail(e)) showErr(`Use seu e-mail corporativo @${DOMAIN}.`); else showErr('');
    syncMode();
  });
  email.addEventListener('input', () => { showErr(''); syncMode(); });
  $('#lgEye').addEventListener('click', () => {
    const show = pass.type === 'password';
    pass.type = conf.type = show ? 'text' : 'password';
    $('#lgEye').setAttribute('aria-pressed', String(show));
    $('#lgEye').setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
  });
  $('#lgForgot').addEventListener('click', () => {
    const e = normEmail(email.value);
    if (!validEmail(e)) return;
    if (!confirm('Redefinir a senha deste e-mail neste computador? Você criará uma nova senha agora.')) return;
    forgetUser(e); pass.value = ''; conf.value = ''; syncMode(); pass.focus();
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (Date.now() < lockUntil) return showErr(`Muitas tentativas. Aguarde ${Math.ceil((lockUntil - Date.now()) / 1000)} s.`);
    const e = normEmail(email.value);
    email.value = e;
    if (!validEmail(e)) return showErr(`Acesso permitido apenas para e-mails @${DOMAIN}.`);
    syncMode();
    const p = pass.value;
    btn.disabled = true;
    try {
      if (mode === 'create') {
        const issue = passwordIssue(p);
        if (issue) return showErr(issue);
        if (p !== conf.value) return showErr('As senhas não conferem.');
        await createUser(e, p);
      } else if (!(await checkUser(e, p))) {
        tries++;
        if (tries >= MAX_TRIES) { lockUntil = Date.now() + LOCK_S * 1000; tries = 0; return showErr(`Senha incorreta. Aguarde ${LOCK_S} s para tentar de novo.`); }
        return showErr('Senha incorreta.');
      }
      // oferece salvar no gerenciador de senhas do navegador
      try { if (window.PasswordCredential) await navigator.credentials.store(new PasswordCredential({ id: e, password: p, name: displayName(e) })); } catch { /* opcional */ }
      startSession(e, $('#lgRemember').checked);
      document.documentElement.classList.add('authed');
      $('#login').classList.add('leaving');
      setTimeout(() => { $('#login').hidden = true; onReady(session()); }, 380);
    } finally { btn.disabled = false; }
  });

  $('#login').hidden = false;
  syncMode();
  setTimeout(() => (email.value ? pass : email).focus(), 300);
}
