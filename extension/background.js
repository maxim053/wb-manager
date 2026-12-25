import { uploadFile, MAX_CAPTURE, validFile } from './shared.js';
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
async function captured(name, data) {
  if (
    !validFile(name) ||
    typeof data !== 'string' ||
    !/^data:[^,]*;base64,/.test(data) ||
    data.length > MAX_CAPTURE * 1.4
  )
    throw Error('Некорректная выгрузка');
  await chrome.storage.session.set({
    last: { name, data },
    status: 'Выгрузка перехвачена. Выберите кейс и отправьте файл.',
  });
  const config = await chrome.storage.local.get([
    'apiUrl',
    'token',
    'caseId',
    'autoSend',
  ]);
  if (config.autoSend && config.token && config.caseId) {
    await sendLast(config);
  }
}
async function sendLast(config) {
  const { last } = await chrome.storage.session.get('last');
  if (!last) throw Error('Выгрузка не перехвачена. Выберите файл вручную.');
  const blob = await (await fetch(last.data)).blob();
  const result = await uploadFile(config, new File([blob], last.name));
  await chrome.storage.session.set({
    status: `Отправлено: ${last.name}. Подтвердите колонки и сторону A/B в кейсе.`,
  });
  return { id: result.id };
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const fromSeller =
    sender.tab &&
    new URL(sender.url || sender.tab.url).origin ===
      'https://seller.wildberries.ru';
  const fromPopup =
    !sender.tab && sender.url?.startsWith(chrome.runtime.getURL('popup.html'));
  let task;
  if (fromSeller && message.type === 'COMPARE_CAPTURE')
    task = captured(message.name, message.data);
  else if (fromSeller && message.type === 'COMPARE_CAPTURE_ERROR')
    task = chrome.storage.session.set({
      status: 'Перехват недоступен. Выберите файл вручную в расширении.',
    });
  else if (fromPopup && message.type === 'SEND_LAST')
    task = chrome.storage.local
      .get(['apiUrl', 'token', 'caseId'])
      .then(sendLast);
  else return false;
  Promise.resolve(task)
    .then((result) => reply({ ok: true, result }))
    .catch(async (e) => {
      await chrome.storage.session.set({ status: e.message });
      reply({ ok: false, error: e.message });
    });
  return true;
});
// Metadata only: Chrome does not expose downloaded local bytes to extensions.
chrome.downloads.onChanged.addListener(async (delta) => {
  if (delta.state?.current !== 'complete') return;
  const [item] = await chrome.downloads.search({ id: delta.id });
  if (
    !item ||
    !validFile(item.filename) ||
    !String(item.referrer || item.url).startsWith(
      'https://seller.wildberries.ru/',
    ) ||
    !/сравнен|compar/i.test(item.filename)
  )
    return;
  const { last } = await chrome.storage.session.get('last');
  if (!last)
    await chrome.storage.session.set({
      status:
        'Выгрузка скачана. Если перехват не сработал, выберите этот файл вручную.',
    });
});
