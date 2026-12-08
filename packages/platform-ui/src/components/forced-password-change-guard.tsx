'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';

const CHANGE_PASSWORD_PATH = '/change-password';

// Pages a gated user must still reach: the gate itself, and the sign-in pages
// (which run their own post-sign-in redirect to the gate).
const EXEMPT_PATHS: ReadonlySet<string> = new Set([CHANGE_PASSWORD_PATH, '/login', '/test-login']);

/**
 * The forced-password-change gate (ADR-0002 Decision 1), mounted at the root so
 * it covers every page — not only the `(app)` routes. Google sign-in lands on
 * `/` and magic link on `/workspace-selection`, both outside `(app)` (#1048).
 * Signed-out visitors are left to each page's own sign-in redirect.
 */
export function ForcedPasswordChangeGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, mustChangePassword } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const gated =
    loading === false && user !== null && mustChangePassword === true && EXEMPT_PATHS.has(pathname) === false;

  React.useEffect(() => {
    if (gated === true) {
      router.replace(CHANGE_PASSWORD_PATH);
    }
  }, [gated, router]);

  if (gated === true) return null;
  return <>{children}</>;
}
