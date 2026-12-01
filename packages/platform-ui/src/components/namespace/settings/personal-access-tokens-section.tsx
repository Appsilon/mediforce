'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { MAX_PERSONAL_ACCESS_TOKEN_EXPIRY_DAYS } from '@mediforce/platform-api/contract';
import type {
  CreatePersonalAccessTokenOutput,
  PersonalAccessTokenView,
} from '@mediforce/platform-api/contract';
import { OneTimeSecretCard } from './one-time-secret-card';
import { mediforce } from '@/lib/mediforce';
import { useAllUserNamespaces } from '@/hooks/use-all-user-namespaces';
import { usePersonalAccessTokens } from '@/hooks/use-personal-access-tokens';

/** The select value for a token that reaches every workspace the user belongs to. */
const ALL_WORKSPACES = '__all__';

/**
 * Personal access tokens (ADR-0032) — per-user, like Preferences: a token acts
 * as the person who minted it, so every signed-in user sees their own.
 *
 * The plaintext is shown once and then never again — only its hash is stored —
 * so the freshly minted token gets a persistent card with a copy button rather
 * than a toast that can be missed.
 */
export function PersonalAccessTokensSection({ handle, userId }: { handle: string; userId: string }) {
  const { tokens, loading, error: listError, refresh } = usePersonalAccessTokens(userId);
  const { namespaces } = useAllUserNamespaces();
  const otherWorkspaces = namespaces.filter((namespace) => namespace.handle !== handle);

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [workspace, setWorkspace] = useState(handle);
  const [expiresInDays, setExpiresInDays] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minted, setMinted] = useState<CreatePersonalAccessTokenOutput | null>(null);

  function openForm() {
    setError(null);
    setName('');
    setWorkspace(handle);
    setExpiresInDays('');
    setShowForm(true);
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const parsedExpiry = expiresInDays.trim() === '' ? undefined : Number.parseInt(expiresInDays, 10);
      const result = await mediforce.tokens.create({
        name: name.trim(),
        ...(workspace !== ALL_WORKSPACES ? { namespace: workspace } : {}),
        ...(parsedExpiry !== undefined ? { expiresInDays: parsedExpiry } : {}),
      });
      setMinted(result);
      setShowForm(false);
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create access token.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    setError(null);
    try {
      await mediforce.tokens.revoke({ id });
      // A revoked token is worthless; drop the card so nobody copies it.
      if (minted?.token.id === id) setMinted(null);
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to revoke access token.');
    }
  }

  return (
    <div className="mb-10">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Personal access tokens
        </h2>
        {showForm === false && (
          <button
            type="button"
            onClick={openForm}
            className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted transition-colors"
          >
            Create token
          </button>
        )}
      </div>

      <p className="mb-4 text-xs text-muted-foreground">
        A token acts as <strong>you</strong>: it gets exactly your access, held to every step&apos;s
        allowed roles, and can be narrowed to one workspace. Use it as{' '}
        <code className="font-mono">MEDIFORCE_API_KEY</code> for the CLI, or as{' '}
        <code className="font-mono">Authorization: Bearer</code> for integrations.
      </p>

      {minted !== null && (
        <OneTimeSecretCard
          key={minted.plaintext}
          icon={<KeyRound className="h-4 w-4" />}
          title={<>Token &ldquo;{minted.token.name}&rdquo; created — copy it now</>}
          value={minted.plaintext}
          valueLabel="Access token"
          note="Only a hash is stored, so this token cannot be shown again. Lost it? Create another and revoke this one."
          onDismiss={() => setMinted(null)}
         />
      )}

      {error !== null && (
        <p className="mb-3 text-xs text-destructive">{error}</p>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="mb-4 flex flex-col gap-3 rounded-lg border bg-card px-4 py-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tokenName" className="text-sm font-medium">Name</label>
            <input
              id="tokenName"
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. CI pipeline"
              className="rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              disabled={creating}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="tokenWorkspace" className="text-sm font-medium">Workspace</label>
            <select
              id="tokenWorkspace"
              value={workspace}
              onChange={(e) => setWorkspace(e.target.value)}
              className="rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              disabled={creating}
            >
              <option value={handle}>This workspace ({handle})</option>
              <option value={ALL_WORKSPACES}>All my workspaces</option>
              {otherWorkspaces.map((namespace) => (
                <option key={namespace.handle} value={namespace.handle}>
                  {namespace.displayName} ({namespace.handle})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="tokenExpiry" className="text-sm font-medium">
              Expires in (days) <span className="text-muted-foreground">(blank = never)</span>
            </label>
            <input
              id="tokenExpiry"
              type="number"
              min={1}
              max={MAX_PERSONAL_ACCESS_TOKEN_EXPIRY_DAYS}
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              placeholder="e.g. 90"
              className="rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              disabled={creating}
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={creating}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {creating ? 'Creating…' : 'Create token'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : listError !== null ? (
        // "No tokens yet" and "we could not read them" are opposite facts that
        // would otherwise render identically — a user must not conclude a
        // leaked token is gone because the read failed.
        <p className="text-sm text-destructive">Could not load access tokens: {listError.message}</p>
      ) : tokens.length === 0 ? (
        <p className="text-sm text-muted-foreground">No access tokens yet.</p>
      ) : (
        <PersonalAccessTokensTable tokens={tokens} onRevoke={handleRevoke} />
      )}
    </div>
  );
}

const STATUS_LABEL: Record<PersonalAccessTokenView['status'], string> = {
  active: 'Active',
  revoked: 'Revoked',
  expired: 'Expired',
};

function formatDate(iso: string | null): string {
  return iso === null ? 'Never' : new Date(iso).toLocaleDateString();
}

function PersonalAccessTokensTable({
  tokens,
  onRevoke,
}: {
  tokens: PersonalAccessTokenView[];
  onRevoke: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table aria-label="Personal access tokens" className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">Name</th>
            <th className="px-4 py-2 font-medium">Token</th>
            <th className="px-4 py-2 font-medium">Workspace</th>
            <th className="px-4 py-2 font-medium">Last used</th>
            <th className="px-4 py-2 font-medium">Expires</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {tokens.map((token) => (
            <tr key={token.id} className="border-b last:border-b-0">
              <td className="px-4 py-2">{token.name}</td>
              <td className="px-4 py-2 font-mono text-xs">{token.tokenPrefix}…</td>
              <td className="px-4 py-2">{token.namespace ?? 'All'}</td>
              <td className="px-4 py-2 text-muted-foreground">{formatDate(token.lastUsedAt)}</td>
              <td className="px-4 py-2 text-muted-foreground">{formatDate(token.expiresAt)}</td>
              <td className="px-4 py-2">{STATUS_LABEL[token.status]}</td>
              <td className="px-4 py-2 text-right">
                {/* Only a live token can be revoked; an expired one is already
                    closed, and revoking it would say nothing. */}
                {token.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => onRevoke(token.id)}
                    aria-label={`Revoke access token ${token.name}`}
                    className="text-xs font-medium text-destructive hover:underline"
                  >
                    Revoke
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
