'use client';
import Link from 'next/link';
import { Shell } from '../components/shell';
import { paths, useAuth } from '../components/auth';
const descriptions: Record<string, string> = {
  ab_tests: 'Проверяйте гипотезы и выбирайте лучшие обложки.',
  card_compare: 'Находите возможности для улучшения карточек.',
  products: 'Всё о вашем ассортименте в одном месте.',
  users: 'Управляйте командой и правами доступа.',
  settings: 'Настройте рабочее пространство под себя.',
};
export default function Home() {
  const { user, modules } = useAuth();
  return (
    <Shell>
      <p className="eyebrow">ОБЗОР РАБОЧЕГО ПРОСТРАНСТВА</p>
      <h1>Здравствуйте, {user?.name}!</h1>
      <p className="subtitle">Всё для работы вашей команды — в одном месте.</p>
      <div className="summary">
        <div>
          <small>Доступные модули</small>
          <strong>{modules.length.toString().padStart(2, '0')}</strong>
        </div>
        <div>
          <small>Ваш уровень доступа</small>
          <strong className="text-value">
            {user?.role === 'admin' ? 'Администратор' : 'Пользователь'}
          </strong>
        </div>
        <div>
          <small>WB-интеграции</small>
          <strong className="text-value">
            Скоро <span className="badge">В разработке</span>
          </strong>
        </div>
      </div>
      <h2>Рабочие модули</h2>
      <p className="subtitle">Выберите модуль, чтобы продолжить работу.</p>
      <div className="cards">
        {modules.map((m, i) => (
          <Link
            className="card"
            key={m.code}
            href={paths[m.code] ?? `/modules/${m.code}`}
          >
            <div className="card-top">
              <span className="module-icon">
                {['◫', '⇄', '▦', '♙', '⚙'][i % 5]}
              </span>
              <span className="badge">
                {m.level === 'edit' ? 'Редактирование' : 'Просмотр'}
              </span>
            </div>
            <h3>{m.name}</h3>
            <p>{descriptions[m.code] || 'Модуль рабочего пространства.'}</p>
            <div className="card-bottom">
              Открыть модуль <span>↗</span>
            </div>
          </Link>
        ))}
      </div>
      <div className="notice">
        <b>Ваше рабочее пространство готово</b>
        <p>
          Управление командой и доступами уже доступно. Инструменты для работы с
          Wildberries появятся на следующих этапах.
        </p>
      </div>
    </Shell>
  );
}
