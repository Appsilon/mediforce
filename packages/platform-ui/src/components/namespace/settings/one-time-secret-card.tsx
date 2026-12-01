'use client';

import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

interface OneTimeSecretCardProps {
  icon: ReactNode;
  title: ReactNode;
  /** The value shown once — a token, a join URL, a signing secret. */
  value: string;
  valueLabel: string;
  /** Why it cannot be shown again and what to do if it is lost. */
  note: ReactNode;
  onDismiss: () => void;
  /** Anything shown between the value and the note (e.g. a QR code). */
  children?: ReactNode;
}

/**
 * The "created — copy it now" card for a value the platform keeps only as a
 * hash or ciphertext, so the page that created it is the only place it is
 * ever shown. Render it with `key={value}` so a new value starts uncopied.
 */
export function OneTimeSecretCard({ icon, title, value, valueLabel, note, onDismiss, children }: OneTimeSecretCardProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Clipboard access can be denied; the value is selectable in the field
      // beside the button, so there is nothing to recover from.
      setCopied(false);
    }
  }

  return (
    <div className="mb-4 rounded-lg border border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/30 px-4 py-4">
      <div className="flex items-start gap-2">
        <span className="text-green-600 dark:text-green-400 mt-0.5 shrink-0">{icon}</span>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium text-green-800 dark:text-green-200">{title}</p>
          <div className="flex items-center gap-2">
            <input
              readOnly
              aria-label={valueLabel}
              value={value}
              onFocus={(event) => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors"
            >
              {copied === true ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied === true ? 'Copied' : 'Copy'}
            </button>
          </div>
          {children}
          <p className="text-xs text-green-700 dark:text-green-300">{note}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-green-500 hover:text-green-700 transition-colors text-lg leading-none"
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
    </div>
  );
}
