'use client';
import { Button, Input } from '../../../components/ui';
import { FormEvent, useState } from 'react';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
export default function Profile() {
  const { user, api, refresh, logout } = useAuth();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>, changePassword = false) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    const d = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(changePassword ? '/auth/password' : '/auth/profile', {
        method: changePassword ? 'PUT' : 'PATCH',
        body: JSON.stringify(d),
      });
      if (changePassword) {
        await logout();
      } else {
        await refresh();
        setMessage('Профиль сохранён');
      }
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell>
      <h1>Мой профиль</h1>
      {message && <p role="status">{message}</p>}
      {user && (
        <div className="form-grid">
          <form className="panel" onSubmit={(e) => void save(e)}>
            <h2>Личные данные</h2>
            <label>
              Email
              <Input value={user.email} disabled />
            </label>
            <label>
              Имя
              <Input
                name="name"
                defaultValue={user.name}
                required
                maxLength={255}
              />
            </label>
            <label>
              Должность
              <Input
                name="position"
                defaultValue={user.position || ''}
                maxLength={255}
              />
            </label>
            <Button disabled={busy}>Сохранить профиль</Button>
          </form>
          <form className="panel" onSubmit={(e) => void save(e, true)}>
            <h2>Смена пароля</h2>
            <label>
              Текущий пароль
              <Input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              Новый пароль
              <Input
                name="newPassword"
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </label>
            <p>Минимум 12 символов. После смены пароля войдите снова.</p>
            <Button disabled={busy}>Изменить пароль</Button>
          </form>
        </div>
      )}
    </Shell>
  );
}
