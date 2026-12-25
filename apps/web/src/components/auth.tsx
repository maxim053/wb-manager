'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
export type User = {
  id: string;
  email: string;
  name: string;
  position: string | null;
  role: 'admin' | 'user';
  is_active: boolean;
};
export type Module = { code: string; name: string; level: 'view' | 'edit' };
export const paths: Record<string, string> = {
  ab_tests: '/ab-tests',
  card_compare: '/card-compare',
  products: '/products',
  users: '/settings/users',
  settings: '/settings',
};
const Context = createContext<{
  user: User | null;
  modules: Module[];
  ready: boolean;
  api: <T>(path: string, init?: RequestInit) => Promise<T>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}>(null!);
export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [ready, setReady] = useState(false);
  const api = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const token = sessionStorage.getItem('accessToken');
      const r = await fetch(
        (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3100/api') + path,
        {
          ...init,
          headers: {
            ...(init?.body instanceof FormData
              ? {}
              : { 'Content-Type': 'application/json' }),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...init?.headers,
          },
        },
      );
      if (r.status === 401) {
        sessionStorage.removeItem('accessToken');
        setUser(null);
        setModules([]);
        router.replace('/login');
        throw new Error('Неверный email или пароль, либо сессия завершена');
      }
      if (r.status === 403) {
        router.replace('/forbidden');
        throw new Error('Недостаточно прав');
      }
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(
          typeof data.message === 'string'
            ? data.message
            : 'Проверьте введённые данные',
        );
      }
      return r.status === 204 ? (undefined as T) : r.json();
    },
    [router],
  );
  const refresh = useCallback(async () => {
    const [u, m] = await Promise.all([
      api<User>('/auth/me'),
      api<Module[]>('/modules'),
    ]);
    setUser(u);
    setModules(m);
  }, [api]);
  useEffect(() => {
    if (sessionStorage.getItem('accessToken'))
      refresh()
        .catch(() => {})
        .finally(() => setReady(true));
    else setReady(true);
  }, [refresh]);
  useEffect(() => {
    const onFocus = () => {
      if (sessionStorage.getItem('accessToken')) void refresh().catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);
  const login = async (email: string, password: string) => {
    const d = await api<{ accessToken: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    sessionStorage.setItem('accessToken', d.accessToken);
    await refresh();
    router.replace('/');
  };
  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      sessionStorage.removeItem('accessToken');
      setUser(null);
      setModules([]);
      router.replace('/login');
    }
  };
  return (
    <Context.Provider
      value={{ user, modules, ready, api, login, logout, refresh }}
    >
      {children}
    </Context.Provider>
  );
}
export const useAuth = () => useContext(Context);
