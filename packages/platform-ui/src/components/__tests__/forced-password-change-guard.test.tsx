import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * #1048: the forced-password-change gate used to live in the `(app)` layout
 * alone, so Google sign-in (lands on `/`), magic link (lands on
 * `/workspace-selection`) and `/join/[token]` all rendered past it. The guard
 * is mounted at the root and covers every page except the ones a gated user
 * must still reach.
 */
interface AuthState {
  user: { uid: string } | null;
  loading: boolean;
  mustChangePassword: boolean;
}

let authState: AuthState;
let pathname: string;
const replace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname,
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => authState,
}));

import { ForcedPasswordChangeGuard } from '../forced-password-change-guard';

function renderGuard() {
  return render(
    <ForcedPasswordChangeGuard>
      <p>page content</p>
    </ForcedPasswordChangeGuard>,
  );
}

beforeEach(() => {
  replace.mockReset();
  authState = { user: { uid: 'uid-marek' }, loading: false, mustChangePassword: true };
  pathname = '/';
});

describe('ForcedPasswordChangeGuard', () => {
  it.each(['/', '/workspace-selection', '/join/some-token', '/acme/workflows'])(
    'sends a gated user on %s to /change-password without rendering the page',
    (route) => {
      pathname = route;

      renderGuard();

      expect(replace).toHaveBeenCalledWith('/change-password');
      expect(screen.queryByText('page content')).not.toBeInTheDocument();
    },
  );

  it.each(['/change-password', '/login', '/test-login'])('leaves a gated user on %s alone', (route) => {
    pathname = route;

    renderGuard();

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText('page content')).toBeInTheDocument();
  });

  it('renders the page for a user who is not gated', () => {
    authState.mustChangePassword = false;
    pathname = '/workspace-selection';

    renderGuard();

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText('page content')).toBeInTheDocument();
  });

  it('does not redirect a signed-out visitor', () => {
    authState = { user: null, loading: false, mustChangePassword: false };
    pathname = '/workspace-selection';

    renderGuard();

    expect(replace).not.toHaveBeenCalled();
  });

  it('waits for the auth state to settle before deciding', () => {
    authState.loading = true;
    pathname = '/workspace-selection';

    renderGuard();

    expect(replace).not.toHaveBeenCalled();
  });
});
