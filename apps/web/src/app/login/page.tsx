'use client';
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
      <div className="login-intro">
        <div className="brand">
          м<span>в</span>
        </div>
        <p className="eyebrow">МЕНЕДЖЕР ВБ</p>
        <h1>
          Одна команда.
          <br />
          Одно пространство.
        </h1>
        <p>
          Управляйте доступами и работайте с инструментами
          <br />
          для вашего бизнеса на Wildberries.
        </p>
      </div>
      <form className="login-form" onSubmit={submit}>
        <p className="eyebrow">С ВОЗВРАЩЕНИЕМ</p>
        <h1>Вход в систему</h1>
        <p className="subtitle">Используйте вашу рабочую учётную запись.</p>
        <label>
          Email
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            placeholder="name@company.ru"
          />
        </label>
        <label>
          Пароль
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button disabled={busy}>
          {busy ? 'Входим…' : 'Войти в пространство →'}
        </button>
        <small>Нет доступа? Обратитесь к администратору.</small>
      </form>
    </div>
  );
}
