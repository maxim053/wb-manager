import { ReactNode } from 'react';
import { AuthProvider } from '../components/auth';
import './globals.css';
export const metadata = {
  title: 'Менеджер ВБ',
  description: 'Рабочее пространство команды Wildberries',
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
