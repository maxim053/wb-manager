'use client';
import { Shell } from '../../components/shell';
export default function Page() {
  return (
    <Shell module="ab_tests">
      <p className="eyebrow">РАБОЧИЕ МОДУЛИ</p>
      <h1>A/B-тесты обложек</h1>
      <div className="empty">
        <span className="module-icon">◫</span>
        <h2>Модуль в разработке</h2>
        <p>Здесь появятся новые инструменты для вашей команды.</p>
      </div>
    </Shell>
  );
}
