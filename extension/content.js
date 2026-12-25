// Isolated world: WB page scripts never receive API credentials.
document.addEventListener(
  'click',
  async (event) => {
    const a =
      event.target instanceof Element ? event.target.closest('a') : null;
    if (!a) return;
    const name =
      a.getAttribute('download') ||
      a.href.split('/').pop()?.split('?')[0] ||
      '';
    if (!/\.(xlsx|csv|zip)$/i.test(name)) return;
    if (
      !/сравнен|compar/i.test(
        document.title +
          ' ' +
          location.pathname +
          ' ' +
          a.textContent +
          ' ' +
          name,
      )
    )
      return;
    try {
      const u = new URL(a.href);
      if (
        u.origin !== location.origin &&
        !(
          u.protocol === 'blob:' &&
          a.href.startsWith('blob:' + location.origin + '/')
        )
      )
        return;
      const response = await fetch(u.href, { credentials: 'same-origin' });
      if (!response.ok) throw Error('Не удалось прочитать выгрузку');
      if (Number(response.headers.get('content-length')) > 6 * 1024 * 1024)
        throw Error('Для файлов больше 6 МБ используйте ручной выбор');
      const reader = response.body.getReader(),
        chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 6 * 1024 * 1024) {
          await reader.cancel();
          throw Error('Для файлов больше 6 МБ используйте ручной выбор');
        }
        chunks.push(value);
      }
      const blob = new Blob(chunks);
      const data = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
      await chrome.runtime.sendMessage({ type: 'COMPARE_CAPTURE', name, data });
    } catch {
      await chrome.runtime
        .sendMessage({ type: 'COMPARE_CAPTURE_ERROR' })
        .catch(() => {});
    }
  },
  true,
);
