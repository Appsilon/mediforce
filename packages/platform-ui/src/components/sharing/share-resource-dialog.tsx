'use client';

import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, Share2, Trash2, X } from 'lucide-react';
import type { ResourceShare } from '@mediforce/platform-core';
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui/button-styles';

export function ShareResourceDialog({
  label,
  visibility,
  shares,
  loading,
  onShare,
  onUnshare,
  onClose,
}: {
  label: string;
  visibility: 'public' | 'private';
  shares: ResourceShare[] | undefined;
  loading: boolean;
  onShare: (targetNamespace: string) => Promise<void>;
  onUnshare: (targetNamespace: string) => Promise<void>;
  onClose: () => void;
}) {
  const [targetNamespace, setTargetNamespace] = React.useState('');
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const share = async (): Promise<void> => {
    const target = targetNamespace.trim();
    if (target === '') return;
    setBusy(target);
    setError(null);
    try {
      await onShare(target);
      setTargetNamespace('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Share failed.');
    } finally {
      setBusy(null);
    }
  };

  const unshare = async (target: string): Promise<void> => {
    setBusy(target);
    setError(null);
    try {
      await onUnshare(target);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unshare failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (open === false) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-6 shadow-lg">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
              <Share2 className="h-5 w-5" />
              Share
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="rounded-sm p-1 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="text-sm text-muted-foreground">
            {visibility === 'public'
              ? `${label} is public — every workspace can already reach it. A share here only takes effect if it's made private again.`
              : `${label} stays private. Share it with another workspace and only that workspace can reach it — nobody else.`}
          </Dialog.Description>

          <div className="mt-4 flex gap-2">
            <input
              value={targetNamespace}
              onChange={(e) => setTargetNamespace(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void share(); }}
              placeholder="Workspace handle"
              className="flex-1 rounded-md border bg-background px-3 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              onClick={() => void share()}
              disabled={targetNamespace.trim() === '' || busy !== null}
              className={primaryButtonClass}
            >
              {busy === targetNamespace.trim() && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Share
            </button>
          </div>

          {error !== null && (
            <div role="alert" className="mt-3 rounded-md border border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          )}

          <div className="mt-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Shared with</p>
            {loading ? (
              <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
            ) : shares === undefined || shares.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Not shared with any workspace.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {shares.map((grant) => (
                  <li key={grant.targetNamespace} className="flex items-center justify-between rounded-md border px-3 py-1.5 text-sm">
                    <span className="font-mono">{grant.targetNamespace}</span>
                    <button
                      type="button"
                      onClick={() => void unshare(grant.targetNamespace)}
                      disabled={busy !== null}
                      aria-label={`Revoke ${grant.targetNamespace}`}
                      className="rounded-sm p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                    >
                      {busy === grant.targetNamespace ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-5 flex justify-end">
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Done
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
