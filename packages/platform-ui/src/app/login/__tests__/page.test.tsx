import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

/**
 * The "Expected a setup link? Resend" affordance is the only self-service
 * recovery for an invitee whose one-time activation link expired. It used to be
 * gated on the password / magic-link sign-in display flags, which hid it on a
 * Google/OIDC-only deployment — exactly the estate where the invite arrives as a
 * one-time link and the expired-link dead end bites (#1109). Its real
 * precondition is whether the deployment can send mail at all.
 */
interface AuthState {
  user: null;
  loading: boolean;
  mustChangePassword: boolean;
  passwordAuthEnabled: boolean | null;
  googleAuthEnabled: boolean | null;
  ssoLabel: string | null;
  magicLinkEnabled: boolean | null;
  emailDeliveryEnabled: boolean | null;
  signInWithGoogle: () => Promise<void>;
  signInWithSso: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithMagicLink: () => Promise<void>;
}

let authState: AuthState;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => authState,
  CredentialsSignInError: class extends Error {},
  SignInRateLimitedError: class extends Error {},
}));

import LoginPage from '../page';
import { CredentialsSignInError, SignInRateLimitedError } from '@/contexts/auth-context';

const RESEND_LABEL = /Expected a setup link\? Resend/i;

beforeEach(() => {
  authState = {
    user: null,
    loading: false,
    mustChangePassword: false,
    passwordAuthEnabled: false,
    googleAuthEnabled: true,
    ssoLabel: null,
    magicLinkEnabled: false,
    emailDeliveryEnabled: true,
    signInWithGoogle: vi.fn(),
    signInWithSso: vi.fn(),
    signInWithEmail: vi.fn(),
    signInWithMagicLink: vi.fn(),
  };
});

describe('LoginPage — setup-link recovery', () => {
  it('offers the resend recovery on a Google-only deployment that can send email', () => {
    render(<LoginPage />);

    expect(screen.getByRole('button', { name: /Sign in with Google/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: RESEND_LABEL })).toBeInTheDocument();
  });

  it('hides the resend recovery when the deployment cannot send email', () => {
    authState.emailDeliveryEnabled = false;

    render(<LoginPage />);

    expect(screen.queryByRole('button', { name: RESEND_LABEL })).not.toBeInTheDocument();
  });

  it('keeps offering it on a password deployment', () => {
    authState.passwordAuthEnabled = true;
    authState.googleAuthEnabled = false;

    render(<LoginPage />);

    expect(screen.getByRole('button', { name: RESEND_LABEL })).toBeInTheDocument();
  });

  it('hides it while the provider flags are still loading', () => {
    authState.emailDeliveryEnabled = null;

    render(<LoginPage />);

    expect(screen.queryByRole('button', { name: RESEND_LABEL })).not.toBeInTheDocument();
  });
});

describe('LoginPage — password sign-in errors', () => {
  function submitPassword(): void {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alice@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  }

  beforeEach(() => {
    authState.passwordAuthEnabled = true;
    authState.googleAuthEnabled = false;
  });

  it('reports wrong credentials as such', async () => {
    authState.signInWithEmail = vi.fn().mockRejectedValue(new CredentialsSignInError());
    render(<LoginPage />);

    submitPassword();

    expect(await screen.findByText('Incorrect email or password.')).toBeInTheDocument();
  });

  it('reports a rate-limited attempt as such, not as a wrong password (#1003)', async () => {
    authState.signInWithEmail = vi.fn().mockRejectedValue(new SignInRateLimitedError());
    render(<LoginPage />);

    submitPassword();

    expect(await screen.findByText('Too many attempts. Try again later.')).toBeInTheDocument();
    expect(screen.queryByText('Incorrect email or password.')).not.toBeInTheDocument();
  });
});

describe('LoginPage — customer SSO', () => {
  const SSO_LABEL = 'Sign in with Example Corp';

  it('offers SSO under the configured name when it is the only method', () => {
    authState.googleAuthEnabled = false;
    authState.ssoLabel = SSO_LABEL;

    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: SSO_LABEL }));

    expect(authState.signInWithSso).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: /Google/ })).not.toBeInTheDocument();
    expect(screen.queryByText('or')).not.toBeInTheDocument();
  });

  it('shows SSO next to Google and separates it from the password form', () => {
    authState.ssoLabel = SSO_LABEL;
    authState.passwordAuthEnabled = true;

    render(<LoginPage />);

    expect(screen.getByRole('button', { name: SSO_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
    expect(screen.getAllByText('or')).toHaveLength(1);
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('separates SSO from the password form without Google', () => {
    authState.googleAuthEnabled = false;
    authState.ssoLabel = SSO_LABEL;
    authState.passwordAuthEnabled = true;

    render(<LoginPage />);

    expect(screen.getByText('or')).toBeInTheDocument();
  });

  it('reports a failed redirect and lets the user try again', async () => {
    authState.ssoLabel = SSO_LABEL;
    authState.signInWithSso = vi.fn().mockRejectedValue(new Error('network'));

    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: SSO_LABEL }));

    expect(await screen.findByText('Sign in failed. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SSO_LABEL })).toBeEnabled();
  });
});
