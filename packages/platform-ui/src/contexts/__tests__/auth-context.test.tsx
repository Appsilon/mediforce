import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_ERROR_EVENT } from '@/lib/api-error-events';

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated', update: vi.fn() }),
  signIn: vi.fn(),
  signOut: vi.fn(),
  getProviders: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/lib/mediforce', () => ({
  mediforce: { users: { clearMustChangePassword: vi.fn() } },
  ApiError: class extends Error {},
}));

vi.mock('@/hooks/use-user-me', () => ({
  useUserMe: () => ({ data: undefined, isError: false }),
}));

const { getProviders, signIn } = await import('next-auth/react');
const { AuthProvider, useAuth, CredentialsSignInError, SignInRateLimitedError } = await import('../auth-context');

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe('AuthProvider — password sign-in', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 401, statusText: 'Unauthorized' })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not raise the global session-expiry toast for wrong credentials', async () => {
    const listener = vi.fn();
    window.addEventListener(API_ERROR_EVENT, listener);
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => wrapper({ children: <AuthProvider>{children}</AuthProvider> }),
    });

    await expect(result.current.signInWithEmail('user@example.com', 'wrong')).rejects.toBeInstanceOf(
      CredentialsSignInError,
    );
    await waitFor(() => expect(result.current.passwordAuthEnabled).not.toBeNull());

    window.removeEventListener(API_ERROR_EVENT, listener);
    expect(listener).not.toHaveBeenCalled();
  });

  it('tells a rate-limited 429 apart from wrong credentials', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Too many attempts. Try again later.' }), {
          status: 429,
          headers: { 'Retry-After': '900' },
        }),
      ),
    );
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => wrapper({ children: <AuthProvider>{children}</AuthProvider> }),
    });

    await expect(result.current.signInWithEmail('user@example.com', 'wrong')).rejects.toBeInstanceOf(
      SignInRateLimitedError,
    );
  });
});

describe('AuthProvider — customer SSO', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('{}')));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(getProviders).mockResolvedValue({});
  });

  function renderAuth() {
    return renderHook(() => useAuth(), {
      wrapper: ({ children }) => wrapper({ children: <AuthProvider>{children}</AuthProvider> }),
    });
  }

  it('exposes the name of a configured OIDC provider and signs in through it', async () => {
    vi.mocked(getProviders).mockResolvedValue({
      'customer-sso': {
        id: 'customer-sso',
        name: 'Sign in with Example Corp',
        type: 'oidc',
        signinUrl: '',
        callbackUrl: '',
      },
    });
    const { result } = renderAuth();

    await waitFor(() => expect(result.current.ssoLabel).toBe('Sign in with Example Corp'));
    expect(result.current.googleAuthEnabled).toBe(false);

    await result.current.signInWithSso();
    expect(signIn).toHaveBeenCalledWith('customer-sso', { callbackUrl: '/' });
  });

  it('has no SSO name when no OIDC provider is configured', async () => {
    const { result } = renderAuth();

    await waitFor(() => expect(result.current.googleAuthEnabled).toBe(false));
    expect(result.current.ssoLabel).toBeNull();
  });
});
