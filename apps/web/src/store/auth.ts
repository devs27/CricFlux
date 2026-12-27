import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PublicUser } from '@cricflux/shared';

interface AuthState {
  token: string | null;
  user: PublicUser | null;
  setAuth: (token: string, user: PublicUser) => void;
  setUser: (user: PublicUser) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      setUser: (user) => set({ user }),
      logout: () => set({ token: null, user: null }),
    }),
    { name: 'cricflux-auth', partialize: (s) => ({ token: s.token, user: s.user }) },
  ),
);
