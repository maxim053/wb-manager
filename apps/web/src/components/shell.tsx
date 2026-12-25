'use client';
import { Icon, Spinner, EmptyState } from './ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, ReactNode } from 'react';
import { useAuth } from './auth';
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
  if (!ready || !user) return <Spinner />;
  const denied =
    (admin && user.role !== 'admin') ||
    (module &&
      user.role !== 'admin' &&
      !modules.some((m) => m.code === module));
  return (
    <div className="app">
      <aside>
        <Link className="brand" href="/">
          <span className="brand-mark">МВ</span>
          <strong>
            Менеджер ВБ<small>Рабочее пространство</small>
          </strong>
        </Link>
        <div className="company-card">
          <Icon name="products" />
          <div>
            <small>Ваш бизнес</small>
            <b>Wildberries</b>
          </div>
        </div>
        <p className="nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</p>
        <nav aria-label="Главное меню">
          {[
            { href: '/', label: 'Обзор', icon: 'home', allowed: true },
            {
              href: '/products',
              label: 'Товары',
              icon: 'products',
              allowed: modules.some((m) => m.code === 'products'),
            },
            {
              href: '/campaigns',
              label: 'Кампании',
              icon: 'campaigns',
              allowed: modules.some((m) => m.code === 'products'),
            },
            {
              href: '/ab-tests',
              label: 'A/B-тесты',
              icon: 'ab_tests',
              allowed: modules.some((m) => m.code === 'ab_tests'),
            },
            {
              href: '/card-compare',
              label: 'Сравнение карточек',
              icon: 'card_compare',
              allowed: modules.some((m) => m.code === 'card_compare'),
            },
            {
              href: '/settings/users',
              label: 'Пользователи',
              icon: 'users',
              allowed: user.role === 'admin',
            },
            {
              href:
                modules.some((m) => m.code === 'settings') ||
                user.role === 'admin'
                  ? '/settings'
                  : '/settings/profile',
              label: 'Настройки',
              icon: 'settings',
              allowed: true,
            },
          ]
            .filter((item) => item.allowed || user.role === 'admin')
            .map((item) => {
              const active =
                item.href === '/'
                  ? pathname === '/'
                  : item.icon === 'settings'
                    ? pathname.startsWith('/settings') &&
                      !pathname.startsWith('/settings/users')
                    : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={active ? 'active' : ''}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon name={item.icon} />
                  {item.label}
                </Link>
              );
            })}
        </nav>
        <div className="aside-bottom">
          <Icon name="users" size={16} /> Пространство команды
          <small>Товары · Реклама · Аналитика</small>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <span className="header-label">
            <Icon name="grid" size={18} /> Рабочее пространство / Wildberries
          </span>
          <div>
            <span className="avatar" aria-hidden="true">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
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
              <Icon name="logout" size={16} /> Выйти
            </button>
          </div>
        </header>
        <main>
          {denied ? (
            <EmptyState
              title="Недостаточно прав"
              description="Обратитесь к администратору для доступа к этому модулю."
            >
              <Link className="button secondary" href="/">
                Вернуться к обзору
              </Link>
            </EmptyState>
          ) : (
            children
          )}
          {!denied && (
            <small className="data-legend">
              «—» означает: значение не задано или ещё не получено из источника.
            </small>
          )}
        </main>
      </div>
    </div>
  );
}
