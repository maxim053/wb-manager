'use client';
import { PageHeader, Icon } from '../../components/ui';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import { useAuth } from '../../components/auth';
export default function Page() {
  const { user } = useAuth();
  return (
    <Shell module="settings">
      <PageHeader
        title="Настройки"
        description="Профиль и управление рабочим пространством."
      />
      <div className="cards">
        <Link className="card" href="/settings/profile">
          <span className="module-icon">
            <Icon name="users" />
          </span>
          <h3>Мой профиль</h3>
          <p>Имя, должность и пароль учётной записи.</p>
          <div className="card-bottom">
            Открыть <Icon name="arrow" />
          </div>
        </Link>
        {user?.role === 'admin' && (
          <Link className="card" href="/settings/users">
            <span className="module-icon">
              <Icon name="settings" />
            </span>
            <h3>Пользователи и права</h3>
            <p>Доступ команды к рабочим модулям.</p>
            <div className="card-bottom">
              Открыть <Icon name="arrow" />
            </div>
          </Link>
        )}
      </div>
    </Shell>
  );
}
