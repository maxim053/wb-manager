'use client';
import { Shell } from '../../components/shell';
export default function Page() {
  return (
    <Shell module="card_compare">
      <p className="eyebrow">РАБОЧИЕ МОДУЛИ</p>
      <h1>Сравнение карточек</h1>
      <div className="empty">
        <span className="module-icon">◫</span>
        <h2>Модуль в разработке</h2>
        <p>Здесь появятся новые инструменты для вашей команды.</p>
      </div>
    </Shell>
  );
}
