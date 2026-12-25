'use client';
import {
  Table,
  Pagination,
  Button,
  Input,
  Select,
  Spinner,
  Badge,
} from '../../../components/ui';
import { FormEvent, useEffect, useState } from 'react';
import { Shell } from '../../../components/shell';
import { useAuth, User } from '../../../components/auth';
type Access = { module_code: string; level: 'view' | 'edit' };
export default function Users() {
  const { api, user, modules, refresh } = useAuth();
  const [items, setItems] = useState<User[]>([]);
  const [total, setTotal] = useState<number>();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const [access, setAccess] = useState<Access[]>([]);
  const [role, setRole] = useState('user');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true);
    try {
      const d = await api<{ items: User[]; total: number }>(
        `/users?search=${encodeURIComponent(search)}&page=${page}&limit=10`,
      );
      setItems(d.items);
      setTotal(d.total);
    } finally {
      setLoading(false);
    }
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
        <Button
          onClick={() => {
            setCreating(true);
            setSelected(null);
            setAccess([]);
            setRole('user');
          }}
        >
          + Добавить пользователя
        </Button>
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <div className="panel">
        <Input
          aria-label="Поиск пользователей"
          placeholder="Поиск по имени или email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {loading ? (
          <Spinner />
        ) : (
          <div className="table-wrap">
            <Table>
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
                      <Badge tone={u.is_active ? 'success' : 'neutral'}>
                        {u.is_active ? 'Активен' : 'Отключён'}
                      </Badge>
                    </td>
                    <td>
                      <Button
                        className="quiet"
                        disabled={busy}
                        onClick={() => void edit(u)}
                      >
                        Изменить
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
        {!loading && !items.length && (
          <div className="empty">Пользователи не найдены</div>
        )}
        <Pagination page={page} total={total} limit={10} onChange={setPage} />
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
            <Button
              type="button"
              className="quiet"
              onClick={() => {
                setSelected(null);
                setCreating(false);
              }}
            >
              Закрыть ×
            </Button>
          </div>
          <div className="form-grid">
            <label>
              Имя
              <Input
                name="name"
                defaultValue={selected?.name}
                required
                maxLength={255}
              />
            </label>
            <label>
              Должность
              <Input
                name="position"
                defaultValue={selected?.position || ''}
                maxLength={255}
              />
            </label>
            {creating && (
              <>
                <label>
                  Email
                  <Input type="email" name="email" required />
                </label>
                <label>
                  Пароль
                  <Input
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
              <Select
                name="role"
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setAccess([]);
                }}
              >
                <option value="user">Пользователь</option>
                <option value="admin">Администратор</option>
              </Select>
            </label>
            {!creating && (
              <label className="checkbox">
                <Input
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
                  <Select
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
                  </Select>
                </label>
              ))
          )}
          <Button disabled={busy}>
            {busy ? 'Сохранение…' : 'Сохранить изменения'}
          </Button>
        </form>
      )}
    </Shell>
  );
}
