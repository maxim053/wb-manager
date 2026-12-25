'use client';
import { Shell } from '../../components/shell';
export default function Forbidden() {
  return (
    <Shell>
      <h1>Недостаточно прав</h1>
      <p>Обратитесь к администратору для получения доступа.</p>
    </Shell>
  );
}
