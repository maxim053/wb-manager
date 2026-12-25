'use client';
import { useParams } from 'next/navigation';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
export default function ModulePage() {
  const { code } = useParams<{ code: string }>();
  const { modules } = useAuth();
  return (
    <Shell module={code}>
      <h1>{modules.find((m) => m.code === code)?.name || 'Модуль'}</h1>
      <div className="empty">
        <h2>Модуль в разработке</h2>
      </div>
    </Shell>
  );
}
