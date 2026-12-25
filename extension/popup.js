import { apiUrl, uploadFile } from './shared.js';
const el = (id) => document.getElementById(id);
const status = (text) => {
  el('status').textContent = text;
};
async function config() {
  const old = await chrome.storage.local.get(['apiUrl', 'token']);
  const url = apiUrl(el('apiUrl').value);
  if (old.apiUrl && old.apiUrl !== url) {
    await chrome.storage.local.remove(['token', 'caseId']);
    el('case').replaceChildren(new Option('Выберите кейс', ''));
  }
  return {
    apiUrl: url,
    token: old.apiUrl === url ? old.token : null,
    caseId: el('case').value,
  };
}
async function cases(c) {
  const all = [];
  for (let page = 1; ; page++) {
    const res = await fetch(
      `${c.apiUrl}/api/card-compare/cases?limit=100&page=${page}`,
      { headers: { Authorization: `Bearer ${c.token}` } },
    );
    if (!res.ok)
      throw Error(`Кейсы недоступны (${res.status}); проверьте токен и права`);
    const d = await res.json();
    all.push(...d.items);
    if (all.length >= d.total || !d.items.length) break;
  }
  const old = (await chrome.storage.local.get('caseId')).caseId;
  el('case').replaceChildren(
    new Option('Выберите кейс', ''),
    ...all.map((c) => new Option(`${c.name} · ${c.nm_id}`, c.id)),
  );
  if (all.some((c) => c.id === old)) el('case').value = old;
  else await chrome.storage.local.remove('caseId');
  status(
    all.length
      ? 'Выберите кейс'
      : 'Кейсов нет. Создайте кейс в веб-приложении.',
  );
}
async function action(fn) {
  for (const b of document.querySelectorAll('button')) b.disabled = true;
  try {
    await fn();
  } catch (e) {
    status(
      e.message ||
        'Ошибка. Для другого API добавьте его origin в host_permissions и перезагрузите расширение.',
    );
  } finally {
    el('password').value = '';
    for (const b of document.querySelectorAll('button')) b.disabled = false;
  }
}
el('login').onclick = () =>
  action(async () => {
    const c = await config();
    const password = el('password').value;
    el('password').value = '';
    const res = await fetch(c.apiUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: el('email').value, password }),
    });
    if (!res.ok) throw Error('Не удалось войти');
    const d = await res.json();
    await chrome.storage.local.set({ apiUrl: c.apiUrl, token: d.accessToken });
    await cases({ ...c, token: d.accessToken });
  });
el('save').onclick = () =>
  action(async () => {
    const c = await config();
    c.token = el('jwt').value.trim() || c.token;
    el('jwt').value = '';
    if (!c.token) throw Error('Введите JWT или войдите');
    await chrome.storage.local.set({ apiUrl: c.apiUrl, token: c.token });
    await cases(c);
  });
el('case').onchange = () =>
  chrome.storage.local.set({ caseId: el('case').value });
el('auto').onchange = () =>
  chrome.storage.local.set({ autoSend: el('auto').checked });
el('send').onclick = () =>
  action(async () => {
    const c = await config();
    if (!c.token || !c.caseId) throw Error('Войдите и выберите кейс');
    const r = await chrome.runtime.sendMessage({ type: 'SEND_LAST' });
    if (!r.ok) throw Error(r.error);
    status('Отправлено. Подтвердите импорт в кейсе.');
  });
el('upload').onclick = () =>
  action(async () => {
    const file = el('file').files[0];
    if (!file) throw Error('Выберите файл');
    await uploadFile(await config(), file);
    status('Отправлено. Подтвердите колонки и сторону A/B в кейсе.');
  });
el('logout').onclick = () =>
  action(async () => {
    await chrome.storage.local.remove(['token', 'caseId', 'autoSend']);
    await chrome.storage.session.clear();
    el('jwt').value = '';
    el('auto').checked = false;
    el('case').replaceChildren(new Option('Выберите кейс', ''));
    status('Токен удалён');
  });
void action(async () => {
  const c = await chrome.storage.local.get(['apiUrl', 'token', 'autoSend']);
  el('apiUrl').value = c.apiUrl || 'http://localhost:3100';
  el('auto').checked = !!c.autoSend;
  if (c.token) await cases(c);
  const s = await chrome.storage.session.get('status');
  if (s.status) status(s.status);
});
