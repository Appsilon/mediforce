'use client';

import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { differenceInCalendarDays, formatDistanceToNow } from 'date-fns';
import { AlertTriangle, ChevronLeft, History, Loader2, SquarePen, Trash2, X } from 'lucide-react';
import type { AssistantConversation, AssistantConversationSummary, AssistantKind } from '@mediforce/platform-core';
import { mediforce } from '@/lib/mediforce';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/error-message';
import { destructiveButtonClass, secondaryButtonClass } from '@/components/ui/button-styles';
import { selectBase } from '@/components/workflows/workflow-editor/step-editor-fields';
import {
  useAssistantConversations,
  useDeleteAssistantConversation,
  type AssistantConversationFilters,
} from '@/hooks/use-assistant-conversations';

type ConversationLink = 'agentId' | 'workflowName' | 'stepId';
type ConversationLinks = Partial<Record<ConversationLink, string>>;

/** A choice of one link to narrow History by, e.g. the agent a conversation is about. */
export interface AssistantHistoryFilter {
  readonly link: ConversationLink;
  /** The select's label, e.g. "Agent". */
  readonly label: string;
  /** The default, unfiltered choice, e.g. "All agents". */
  readonly allLabel: string;
  /** What a row with no such link shows, e.g. "No agent". */
  readonly noneLabel: string;
  /** `links` narrows by several links at once, e.g. a step's workflow and id; else `{ [link]: value }`. */
  readonly options: readonly { value: string; label: string; links?: ConversationLinks }[];
  /** The option History opens on; the unfiltered choice when absent. */
  readonly defaultValue?: string;
}

/**
 * What a restored conversation is linked to when it is not `links` — the
 * panel's own subject — so the next ask would be refused; null when it may
 * continue here. Mirrors the server's check: a link either side lacks counts as compatible.
 */
export function linkedElsewhere(conversation: AssistantConversation, links: ConversationLinks): string | null {
  const differs = (Object.keys(links) as ConversationLink[])
    .some((link) => conversation[link] !== null && links[link] !== undefined && conversation[link] !== links[link]);
  if (differs === false) return null;
  if (conversation.stepId !== null) return `step '${conversation.stepId}' of '${conversation.workflowName ?? ''}'`;
  if (conversation.workflowName !== null) return `workflow '${conversation.workflowName}'`;
  return `agent '${conversation.agentId ?? ''}'`;
}

const iconButton = 'rounded-md p-1 transition-colors hover:bg-muted disabled:opacity-50 disabled:pointer-events-none';

/** New chat and History, for any assistant panel's header. */
export function AssistantConversationButtons({ historyOpen, onToggleHistory, onNew, disabled }: {
  historyOpen: boolean;
  onToggleHistory: () => void;
  onNew: () => void;
  disabled?: boolean;
}) {
  return (
    <>
      <button type="button" onClick={onNew} disabled={disabled} className={cn(iconButton, 'text-muted-foreground hover:text-foreground')} title="New chat" aria-label="New chat">
        <SquarePen className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onToggleHistory}
        disabled={disabled}
        className={cn(iconButton, historyOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
        title="History"
        aria-label="History"
        aria-pressed={historyOpen}
      >
        <History className="h-4 w-4" />
      </button>
    </>
  );
}

/** Shown above a restored thread: proposals and tool steps are not stored. `linkedTo`: it belongs to another subject, so it is read-only here. */
export function RestoredFromHistoryNote({ linkedTo }: { linkedTo?: string | null }) {
  return (
    <p className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
      Restored from History · text only
      {linkedTo !== undefined && linkedTo !== null && <span className="block">Linked to {linkedTo} — open it there to continue.</span>}
    </p>
  );
}

const GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const;

function groupOf(updatedAt: string, now: Date): (typeof GROUPS)[number] {
  const days = differenceInCalendarDays(now, new Date(updatedAt));
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days <= 7) return 'Previous 7 days';
  return 'Older';
}

/**
 * One assistant's saved conversations, replacing its panel's body: newest
 * first, grouped by day, optionally narrowed by one link. Picking one loads
 * its messages and hands them to `onSelect`; deleting the open one starts a
 * new chat.
 */
export function AssistantHistory({ namespace, kind, scope, filter, activeId, onSelect, onNew, onBack }: {
  namespace: string;
  kind: AssistantKind;
  /** Links every listed conversation must have, e.g. the panel's own workflow. */
  scope?: ConversationLinks;
  filter?: AssistantHistoryFilter;
  activeId: string | undefined;
  onSelect: (conversation: AssistantConversation) => void;
  onNew: () => void;
  onBack: () => void;
}) {
  const filterId = React.useId();
  const [choice, setChoice] = React.useState(filter?.defaultValue ?? '');
  const [opening, setOpening] = React.useState<string | null>(null);
  const [openError, setOpenError] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<AssistantConversationSummary | null>(null);
  const filters: AssistantConversationFilters = {
    kind,
    ...scope,
    ...(filter !== undefined && choice !== ''
      ? filter.options.find((option) => option.value === choice)?.links ?? { [filter.link]: choice }
      : {}),
  };
  const conversations = useAssistantConversations(namespace, filters);

  async function open(conversation: AssistantConversationSummary) {
    setOpening(conversation.id);
    setOpenError(null);
    try {
      onSelect((await mediforce.assistant.getConversation({ namespace, id: conversation.id })).conversation);
    } catch (err) {
      setOpenError(errorMessage(err, 'Failed to open the conversation.'));
    } finally {
      setOpening(null);
    }
  }

  function meta(conversation: AssistantConversationSummary): string {
    const when = formatDistanceToNow(new Date(conversation.updatedAt), { addSuffix: true });
    if (filter === undefined) return when;
    const value = conversation[filter.link];
    // An option with `links` names a row only when every link matches: a step id alone recurs across workflows.
    const option = filter.options.find((candidate) => Object.entries(candidate.links ?? { [filter.link]: candidate.value })
      .every(([link, linked]) => conversation[link as ConversationLink] === linked));
    const label = value === null ? filter.noneLabel : option?.label ?? value;
    return `${label} · ${when}`;
  }

  const now = new Date();
  const items = conversations.data ?? [];
  const groups = GROUPS.map((label) => ({ label, items: items.filter((item) => groupOf(item.updatedAt, now) === label) }))
    .filter((group) => group.items.length > 0);

  return (
    <section aria-label="Conversation history" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} className={cn(iconButton, 'text-muted-foreground hover:text-foreground')} title="Back to chat" aria-label="Back to chat">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <h2 className="flex-1 text-sm font-semibold">History</h2>
        {/* No options (a new workflow): rows still name their link, but there is nothing to narrow by. */}
        {filter !== undefined && filter.options.length > 0 && (
          <>
            <label htmlFor={filterId} className="text-xs text-muted-foreground">{filter.label}</label>
            <select id={filterId} className={cn(selectBase, 'w-auto max-w-[11rem]')} value={choice} onChange={(event) => setChoice(event.target.value)}>
              <option value="">{filter.allLabel}</option>
              {filter.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {conversations.isLoading && <p className="flex items-center gap-1.5 px-2 py-4 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Loading…</p>}
        {conversations.error !== null && <p role="alert" className="px-2 py-2 text-xs text-destructive">{errorMessage(conversations.error, 'Failed to load History.')}</p>}
        {openError !== null && <p role="alert" className="px-2 py-2 text-xs text-destructive">{openError}</p>}
        {conversations.isSuccess && items.length === 0 && (
          <p className="px-2 py-8 text-center text-xs text-muted-foreground">
            {filter !== undefined && choice !== '' ? `No conversations linked to this ${filter.label.toLowerCase()} yet.` : 'No conversations yet.'}
          </p>
        )}
        {groups.map((group) => (
          <div key={group.label}>
            <h3 className="px-2 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</h3>
            <ul>
              {group.items.map((conversation) => {
                const active = conversation.id === activeId;
                return (
                  <li key={conversation.id} className={cn('group flex items-center gap-1 rounded-md pr-1 hover:bg-muted/60', active && 'bg-primary/10')}>
                    <button
                      type="button"
                      className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left"
                      aria-current={active ? 'true' : undefined}
                      disabled={opening !== null}
                      onClick={() => void open(conversation)}
                    >
                      <span className={cn('block truncate text-sm', active && 'font-semibold')}>{conversation.title === '' ? 'Untitled' : conversation.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{meta(conversation)}</span>
                    </button>
                    {opening === conversation.id && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />}
                    <button
                      type="button"
                      className={cn(iconButton, 'text-muted-foreground opacity-60 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100')}
                      title="Delete"
                      aria-label={`Delete conversation: ${conversation.title}`}
                      onClick={() => setDeleting(conversation)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {deleting !== null && (
        <DeleteConversationDialog
          namespace={namespace}
          conversation={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            if (deleting.id === activeId) onNew();
            setDeleting(null);
          }}
        />
      )}
    </section>
  );
}

function DeleteConversationDialog({ namespace, conversation, onClose, onDeleted }: {
  namespace: string;
  conversation: AssistantConversationSummary;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const remove = useDeleteAssistantConversation(namespace);
  return (
    <Dialog.Root open onOpenChange={(open) => { if (open === false && remove.isPending === false) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-6 shadow-lg">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Delete conversation
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" disabled={remove.isPending} className="rounded-sm p-1 text-muted-foreground hover:text-foreground disabled:opacity-40">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="text-sm text-muted-foreground">
            Delete <span className="text-foreground">{conversation.title === '' ? 'Untitled' : conversation.title}</span> from your History. This cannot be undone.
          </Dialog.Description>
          {remove.error !== null && (
            <div role="alert" className="mt-3 rounded-md border border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {errorMessage(remove.error, 'Delete failed.')}
            </div>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={remove.isPending} className={secondaryButtonClass}>
              Cancel
            </button>
            <button type="button" onClick={() => remove.mutate(conversation.id, { onSuccess: onDeleted })} disabled={remove.isPending} className={destructiveButtonClass}>
              {remove.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Delete
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
