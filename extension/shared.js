export const MAX_CAPTURE = 6 * 1024 * 1024;
export function apiUrl(value) {
  const u = new URL(value);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(
      (u.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(u.hostname)) ||
      u.protocol === 'https:'
    )
  )
    throw Error('Нужен localhost:3100 или HTTPS URL');
  return u.href.replace(/\/$/, '').replace(/\/api$/, '');
}
export function validFile(name) {
  return /\.(xlsx|csv|zip)$/i.test(name);
}
export async function uploadFile(config, file) {
  if (!config.token || !config.caseId) throw Error('Войдите и выберите кейс');
  if (!validFile(file.name) || file.size > 10 * 1024 * 1024)
    throw Error('Нужен XLSX/CSV/ZIP до 10 МБ');
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(
    `${apiUrl(config.apiUrl)}/api/card-compare/cases/${encodeURIComponent(config.caseId)}/files`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}` },
      body: form,
    },
  );
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw Error(
      typeof d.message === 'string' ? d.message : `Ошибка API ${res.status}`,
    );
  }
  return res.json();
}
