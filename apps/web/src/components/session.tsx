'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { User } from '@rental/types';
import { api } from '@/lib/client';
const Context = createContext<{
  user: User | null;
  loading: boolean;
  savedIds: string[];
  setSavedIds: Dispatch<SetStateAction<string[]>>;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}>({
  user: null,
  loading: true,
  savedIds: [],
  setSavedIds: () => {},
  refresh: async () => {},
  logout: async () => {},
});
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [savedIds, setSavedIds] = useState<string[]>([]);
  const refresh = useCallback(async () => {
    try {
      setUser(await api<User>('/auth/me'));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    let active = true;
    if (!user) {
      setSavedIds([]);
      return;
    }
    api<{ id: string }[]>('/wishlists')
      .then((items) => {
        if (active) setSavedIds(items.map((p) => p.id));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id]);
  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // An expired session is already logged out on the server; still clear the client state.
    } finally {
      setUser(null);
      setSavedIds([]);
      window.location.replace('/');
    }
  }
  return (
    <Context.Provider value={{ user, loading, refresh, logout, savedIds, setSavedIds }}>
      {children}
    </Context.Provider>
  );
}
export const useSession = () => useContext(Context);
