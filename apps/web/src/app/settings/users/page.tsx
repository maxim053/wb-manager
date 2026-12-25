'use client';
import { FormEvent, useEffect, useState } from 'react';
import { Shell } from '../../../components/shell';
import { useAuth, User } from '../../../components/auth';
type Access = { module_code: string; level: 'view' | 'edit' };
export default function Users() {
  const { api, user, modules, refresh } = useAuth();
  const [items, setItems] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const [access, setAccess] = useState<Access[]>([]);
  const [role, setRole] = useState('user');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    const d = await api<{ items: User[]; total: number }>(
      `/users?search=${encodeURIComponent(search)}&page=${page}&limit=10`,
    );
    setItems(d.items);
    setTotal(d.total);
  }
  useEffect(() => {
    if (user?.role === 'admin') void load().catch((e) => setMessage(e.message));
  }, [user?.role, page, search]);
  async function edit(u: User) {
    setMessage('');
    setBusy(true);
    try {
      const a = await api<Access[]>(`/users/${u.id}/access`);
      setAccess(a);
      setSelected(u);
      setRole(u.role);
      setCreating(false);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    const d = Object.fromEntries(new FormData(e.currentTarget));
    try {
      let id = selected?.id;
      const payload = { name: d.name, position: d.position, role: d.role };
      if (creating) {
        const u = await api<User>('/users', {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            email: d.email,
            password: d.password,
          }),
        });
        id = u.id;
        setSelected(u);
        setCreating(false);
      } else {
        await api(`/users/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ ...payload, is_active: d.is_active === 'on' }),
        });
      }
      if (d.role === 'user')
        await api(`/users/${id}/access`, {
          method: 'PUT',
          body: JSON.stringify({ access }),
        });
      setSelected(null);
      await load();
      await refresh();
      setMessage('Изменения сохранены');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell admin>
      <p className="eyebrow">КОМАНДА И ДОСТУПЫ</p>
      <div className="title-row">
        <div>
          <h1>Пользователи</h1>
          <p className="subtitle">Управляйте командой и правами по модулям.</p>
        </div>
        <button
          onClick={() => {
            setCreating(true);
            setSelected(null);
            setAccess([]);
            setRole('user');
          }}
        >
          + Добавить пользователя
        </button>
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <div className="panel">
        <input
          aria-label="Поиск пользователей"
          placeholder="Поиск по имени или email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Пользователь</th>
                <th>Должность</th>
                <th>Роль</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((u) => (
                <tr key={u.id}>
                  <td>
                    <b>{u.name}</b>
                    <small>{u.email}</small>
                  </td>
                  <td>{u.position || '—'}</td>
                  <td>
                    {u.role === 'admin' ? 'Администратор' : 'Пользователь'}
                  </td>
                  <td>
                    <span className="badge">
                      {u.is_active ? 'Активен' : 'Отключён'}
                    </span>
                  </td>
                  <td>
                    <button
                      className="quiet"
                      disabled={busy}
                      onClick={() => void edit(u)}
                    >
                      Изменить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!items.length && <p>Пользователи не найдены</p>}
        <div className="pagination">
          <span>
            Всего: {total} · Страница {page}
          </span>
          <button
            className="quiet"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            ←
          </button>
          <button
            className="quiet"
            disabled={page * 10 >= total}
            onClick={() => setPage(page + 1)}
          >
            →
          </button>
        </div>
      </div>
      {(creating || selected) && (
        <form
          className="panel editor"
          key={selected?.id || 'new'}
          onSubmit={save}
        >
          <div className="title-row">
            <h2>
              {creating ? 'Новый пользователь' : 'Редактирование пользователя'}
            </h2>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setSelected(null);
                setCreating(false);
              }}
            >
              Закрыть ×
            </button>
          </div>
          <div className="form-grid">
            <label>
              Имя
              <input
                name="name"
                defaultValue={selected?.name}
                required
                maxLength={255}
              />
            </label>
            <label>
              Должность
              <input
                name="position"
                defaultValue={selected?.position || ''}
                maxLength={255}
              />
            </label>
            {creating && (
              <>
                <label>
                  Email
                  <input type="email" name="email" required />
                </label>
                <label>
                  Пароль
                  <input
                    type="password"
                    name="password"
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    required
                  />
                </label>
              </>
            )}
            <label>
              Роль
              <select
                name="role"
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setAccess([]);
                }}
              >
                <option value="user">Пользователь</option>
                <option value="admin">Администратор</option>
              </select>
            </label>
            {!creating && (
              <label className="checkbox">
                <input
                  name="is_active"
                  type="checkbox"
                  defaultChecked={selected?.is_active}
                />{' '}
                Активен
              </label>
            )}
          </div>
          <h3>Права по модулям</h3>
          {role === 'admin' ? (
            <p>Администратор имеет полный доступ ко всем модулям.</p>
          ) : (
            modules
              .filter((m) => m.code !== 'users')
              .map((m) => (
                <label className="access-row" key={m.code}>
                  {m.name}
                  <select
                    aria-label={`Права: ${m.name}`}
                    value={
                      access.find((a) => a.module_code === m.code)?.level || ''
                    }
                    onChange={(e) => {
                      const level = e.target.value;
                      setAccess((a) => [
                        ...a.filter((x) => x.module_code !== m.code),
                        ...(level
                          ? [
                              {
                                module_code: m.code,
                                level: level as 'view' | 'edit',
                              },
                            ]
                          : []),
                      ]);
                    }}
                  >
                    <option value="">Нет доступа</option>
                    <option value="view">Просмотр</option>
                    <option value="edit">Редактирование</option>
                  </select>
                </label>
              ))
          )}
          <button disabled={busy}>
            {busy ? 'Сохранение…' : 'Сохранить изменения'}
          </button>
        </form>
      )}
    </Shell>
  );
}
