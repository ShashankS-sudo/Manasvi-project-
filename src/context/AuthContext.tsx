import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOutFirebase, signInWithGoogle } from '../lib/firebase.ts';
import type { AuthUser } from '../lib/types.ts';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  hasExistingUsers: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithPassword: (email: string, password: string) => Promise<void>;
  registerWithPassword: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasExistingUsers, setHasExistingUsers] = useState(true);
  // Keep custom local session bearer tokens strictly in memory (never localStorage/sessionStorage)
  const localTokenRef = useRef<string | null>(null);

  const getBearerToken = useCallback(async (): Promise<string | null> => {
    if (localTokenRef.current) {
      return localTokenRef.current;
    }
    await auth.authStateReady();
    if (auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
    return null;
  }, []);

  const apiFetch = useCallback(
    async <T = unknown,>(url: string, init: RequestInit = {}): Promise<T> => {
      const token = await getBearerToken();
      const headers = new Headers(init.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, { ...init, headers });
      let data: unknown = null;
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        data = await res.json();
      }
      if (!res.ok) {
        const msg =
          data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
            ? (data as { error: string }).error
            : `Request failed (${res.status})`;
        if (res.status === 401 && localTokenRef.current) {
          localTokenRef.current = null;
          setUser(null);
        }
        throw new Error(msg);
      }
      return data as T;
    },
    [getBearerToken],
  );

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    }
  }, [apiFetch]);

  useEffect(() => {
    let active = true;

    fetch('/api/auth/setup-status')
      .then((r) => r.json())
      .then((d: { hasUsers?: boolean }) => {
        if (active && typeof d.hasUsers === 'boolean') {
          setHasExistingUsers(d.hasUsers);
        }
      })
      .catch(() => {});

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (localTokenRef.current) {
        setLoading(false);
        return;
      }
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          const res = await fetch('/api/auth/me', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const payload = (await res.json()) as { user: AuthUser };
            if (active) setUser(payload.user);
          } else {
            if (active) setUser(null);
          }
        } catch {
          if (active) setUser(null);
        }
      } else {
        if (active) setUser(null);
      }
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const loginWithGoogle = useCallback(async () => {
    localTokenRef.current = null;
    const cred = await signInWithGoogle();
    const token = await cred.user.getIdToken();
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = (await res.json()) as { user?: AuthUser; error?: string };
    if (!res.ok || !payload.user) {
      throw new Error(payload.error ?? 'Failed to complete Google sign-in.');
    }
    setUser(payload.user);
  }, []);

  const loginWithPassword = useCallback(async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const payload = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
    if (!res.ok || !payload.token || !payload.user) {
      throw new Error(payload.error ?? 'Invalid email or password.');
    }
    localTokenRef.current = payload.token;
    setUser(payload.user);
  }, []);

  const registerWithPassword = useCallback(
    async (fullName: string, email: string, password: string) => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password }),
      });
      const payload = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !payload.token || !payload.user) {
        throw new Error(payload.error ?? 'Failed to create account.');
      }
      localTokenRef.current = payload.token;
      setHasExistingUsers(true);
      setUser(payload.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    localTokenRef.current = null;
    try {
      await logOutFirebase();
    } catch {
      // Ignore if signed in via local credentials only
    }
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasExistingUsers,
        loginWithGoogle,
        loginWithPassword,
        registerWithPassword,
        logout,
        apiFetch,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
