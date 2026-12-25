'use client';
import { ErrorState, Button, Input } from '../../components/ui';
import { useState, FormEvent } from 'react';
import { useAuth } from '../../components/auth';
export default function Login() {
  const { login } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setError('');
    setBusy(true);
    try {
      await login(String(d.get('email')), String(d.get('password')));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <form className="login-form" onSubmit={submit}>
        <span className="brand-mark">МВ</span>
        <p className="eyebrow">МЕНЕДЖЕР ВБ</p>
        <h1>Вход в систему</h1>
        <p className="subtitle">Используйте вашу рабочую учётную запись.</p>
        <label>
          Email
          <Input
            name="email"
            type="email"
            autoComplete="username"
            required
            placeholder="name@company.ru"
          />
        </label>
        <label>
          Пароль
          <Input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && <ErrorState message={error} />}
        <Button disabled={busy}>
          {busy ? 'Входим…' : 'Войти в пространство →'}
        </Button>
        <small>Нет доступа? Обратитесь к администратору.</small>
      </form>
    </div>
  );
}
