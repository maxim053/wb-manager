'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, ReactNode } from 'react';
import { paths, useAuth } from './auth';
export function Shell({
  children,
  module,
  admin = false,
}: {
  children: ReactNode;
  module?: string;
  admin?: boolean;
}) {
  const { user, modules, ready, logout, refresh } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (ready && !user) router.replace('/login');
  }, [ready, user, router]);
  useEffect(() => {
    if (user) void refresh().catch(() => {});
  }, [pathname, refresh, user?.id]);
  if (!ready || !user) return <div className="loading">Загрузка…</div>;
  const denied =
    (admin && user.role !== 'admin') ||
    (module &&
      user.role !== 'admin' &&
      !modules.some((m) => m.code === module));
  return (
    <div className="app">
      <aside>
        <Link className="brand" href="/">
          м<span>в</span>
          <strong>
            Менеджер ВБ<small>Рабочее пространство</small>
          </strong>
        </Link>
        <p className="nav-label">РАБОЧИЕ МОДУЛИ</p>
        <nav>
          <Link className={pathname === '/' ? 'active' : ''} href="/">
            ⌂ Обзор
          </Link>
          {modules
            .filter((m) => m.code !== 'users' || user.role === 'admin')
            .map((m) => (
              <Link
                className={pathname === paths[m.code] ? 'active' : ''}
                key={m.code}
                href={paths[m.code] ?? `/modules/${m.code}`}
              >
                {m.name}
                <span>›</span>
              </Link>
            ))}
          {(user.role === 'admin' ||
            modules.some((m) => m.code === 'products')) && (
            <Link
              href="/campaigns"
              className={pathname.startsWith('/campaigns') ? 'active' : ''}
            >
              Рекламные кампании<span>›</span>
            </Link>
          )}
        </nav>
        <div className="aside-bottom">
          <span className="dot" /> Система готова к работе
          <small>Менеджер ВБ · Базовая платформа</small>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <span>Ваш бизнес — под контролем</span>
          <div>
            <Link href="/settings/profile">
              <b>{user.name}</b>
              <small>
                {user.position || 'Без должности'} ·{' '}
                {user.role === 'admin' ? 'Администратор' : 'Пользователь'}
              </small>
            </Link>
            <button
              className="quiet"
              onClick={() => void logout().catch(() => {})}
            >
              Выйти ↗
            </button>
          </div>
        </header>
        <main>
          {denied ? (
            <>
              <p className="eyebrow">ДОСТУП ОГРАНИЧЕН</p>
              <h1>Недостаточно прав</h1>
              <p>Обратитесь к администратору для доступа к этому модулю.</p>
              <Link href="/">Вернуться к обзору →</Link>
            </>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
