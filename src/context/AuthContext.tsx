import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { syncUserProfileToFirestore } from '../lib/firestoreDocuments';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  getAuthHeaders: (forceRefresh?: boolean) => Promise<Record<string, string>>;
  getOptionalAuthHeaders: (forceRefresh?: boolean) => Promise<Record<string, string>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (firebaseUser && syncedUidRef.current !== firebaseUser.uid) {
        syncedUidRef.current = firebaseUser.uid;
        void syncUserProfileToFirestore(firebaseUser).catch((err) => {
          console.warn('User profile Firestore sync warning:', err);
        });
      }
      if (!firebaseUser) {
        syncedUidRef.current = null;
      }
    });
    return () => unsub();
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups to sign in.');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to sign in with Google.'
        );
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const getAuthHeaders = useCallback(
    async (forceRefresh = false): Promise<Record<string, string>> => {
      const current = auth.currentUser;
      if (!current) {
        throw new Error('Authentication required. Please sign in first.');
      }
      const token = await current.getIdToken(forceRefresh);
      return { Authorization: `Bearer ${token}` };
    },
    []
  );

  const getOptionalAuthHeaders = useCallback(
    async (forceRefresh = false): Promise<Record<string, string>> => {
      const current = auth.currentUser;
      if (!current) return {};
      try {
        const token = await current.getIdToken(forceRefresh);
        return { Authorization: `Bearer ${token}` };
      } catch {
        return {};
      }
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        authError,
        clearAuthError,
        signInWithGoogle,
        signOutUser,
        getAuthHeaders,
        getOptionalAuthHeaders,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
