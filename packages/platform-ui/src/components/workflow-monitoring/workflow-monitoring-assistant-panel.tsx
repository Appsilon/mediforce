'use client';

import * as React from 'react';
import { Bot, Loader2, Send, Settings, Sparkles, Square, User } from 'lucide-react';
import { mediforce } from '@/lib/mediforce';
import { cn } from '@/lib/utils';
import { MarkdownPresentation } from '@/components/tasks/markdown-presentation';
import { ModelPicker } from '@/components/workflows/workflow-editor/model-picker';
import { useDefaultModel } from '@/hooks/use-model-registry';
import { selectBase } from '@/components/workflows/workflow-editor/step-editor-fields';
import type { AssistantConversation } from '@mediforce/platform-core';
import { AssistantConversationButtons, AssistantHistory, RestoredFromHistoryNote, linkedElsewhere } from '@/components/assistant/assistant-history';
import { useInvalidateAssistantConversations } from '@/hooks/use-assistant-conversations';

interface PanelMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

const THINKING_PHASES = ['Thinking…', 'Reading the step’s numbers…'] as const;

/** Read-only chat scoped to one Monitoring step: no proposals, no writes —
 *  it only reads that step's own stats within the tab's version/date window.
 *  Same chrome as the Agent / Evaluation Assistant panels. */
export function WorkflowMonitoringAssistantPanel({ namespace, workflowName, stepId, stepName, version, since, until }: {
  namespace: string;
  workflowName: string;
  stepId: string;
  stepName: string;
  version?: number;
  since?: string;
  until?: string;
}) {
  const defaultModel = useDefaultModel(namespace);
  const [assistantModel, setAssistantModel] = React.useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<PanelMessage[]>([]);
  const [conversationId, setConversationId] = React.useState<string | undefined>(undefined);
  const [input, setInput] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [phase, setPhase] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [restored, setRestored] = React.useState<{ linkedTo: string | null } | null>(null);
  const invalidateConversations = useInvalidateAssistantConversations(namespace);
  const readOnly = restored !== null && restored.linkedTo !== null;
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages.length, pending, historyOpen]);

  React.useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setPhase((current) => (current + 1) % THINKING_PHASES.length), 2500);
    return () => clearInterval(timer);
  }, [pending]);

  function newChat() {
    setMessages([]);
    setConversationId(undefined);
    setError(null);
    setRestored(null);
  }

  function restore(conversation: AssistantConversation) {
    setMessages(conversation.messages);
    setConversationId(conversation.id);
    setError(null);
    setRestored({ linkedTo: linkedElsewhere(conversation, { workflowName, stepId }) });
    setHistoryOpen(false);
  }

  const send = async () => {
    const content = input.trim();
    if (content === '' || pending || readOnly) return;
    const thread: PanelMessage[] = [...messages, { role: 'user', content }];
    setMessages(thread);
    setInput('');
    setPending(true);
    setPhase(0);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await mediforce.workflowMonitoring.askAssistant({
        namespace,
        workflowName,
        stepId,
        version,
        since,
        until,
        messages: thread,
        ...(conversationId === undefined ? {} : { conversationId }),
        ...(assistantModel === undefined ? {} : { model: assistantModel }),
      }, { signal: controller.signal });
      setConversationId(result.conversationId);
      if (result.conversationId !== undefined) invalidateConversations();
      setMessages([...thread, { role: 'assistant', content: result.reply }]);
    } catch (err) {
      // Halted on purpose: said in the thread rather than as an error, same as the other Assistant panes.
      if (controller.signal.aborted) {
        setMessages([...thread, { role: 'assistant', content: 'Stopped. Nothing was read after this point.' }]);
      } else {
        setError(err instanceof Error ? err.message : 'The assistant did not answer.');
      }
    } finally {
      setPending(false);
      abortRef.current = null;
    }
  };

  return (
    <aside className="flex h-[32rem] w-full flex-col rounded-xl border bg-card shadow-lg md:w-80" data-testid="workflow-monitoring-assistant">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Monitoring Assistant</span>
        </div>
        <div className="flex items-center gap-1">
          <AssistantConversationButtons
            historyOpen={historyOpen}
            onToggleHistory={() => setHistoryOpen((current) => !current)}
            onNew={() => {
              newChat();
              setHistoryOpen(false);
            }}
            disabled={pending}
          />
          <button
            type="button"
            onClick={() => setSettingsOpen((current) => !current)}
            className={cn('rounded-md p-1 transition-colors hover:bg-muted', settingsOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
            title="Assistant settings"
            aria-label="Assistant settings"
            aria-expanded={settingsOpen}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
      {settingsOpen && (
        <div className="shrink-0 space-y-1.5 border-b px-4 py-2">
          <p className="text-xs text-muted-foreground">
            Scope: <span className="font-medium text-foreground">{stepName}</span> only, read-only
          </p>
          <span className="text-xs font-medium text-muted-foreground">Model</span>
          <ModelPicker
            value={assistantModel}
            onChange={setAssistantModel}
            defaultModel={defaultModel}
            requireToolSupport
            minContextTokens={32000}
            ariaLabel="Monitoring Assistant Model"
            className={selectBase}
          />
        </div>
      )}
      {historyOpen && (
        <AssistantHistory
          namespace={namespace}
          kind="monitoring"
          filter={{
            link: 'stepId',
            label: 'Step',
            allLabel: 'All steps',
            noneLabel: 'No step',
            options: [{ value: stepId, label: stepName, links: { workflowName, stepId } }],
            defaultValue: stepId,
          }}
          activeId={conversationId}
          onSelect={restore}
          onNew={newChat}
          onBack={() => setHistoryOpen(false)}
        />
      )}
      <div ref={scrollRef} className={cn('min-h-0 flex-1 space-y-3 overflow-y-auto p-3', historyOpen && 'hidden')}>
        {restored !== null && <RestoredFromHistoryNote linkedTo={restored.linkedTo} />}
        {messages.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Ask about this step&apos;s run count, acceptance rate or duration — it reads the numbers for the window above.
          </p>
        )}
        {messages.map((message, index) => (
          <div key={index} className={cn('flex gap-2 text-sm', message.role === 'user' ? 'flex-row-reverse' : 'flex-row')}>
            <div className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full', message.role === 'user' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
              {message.role === 'user' ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
            </div>
            <div className={cn('min-w-0 max-w-[88%] rounded-lg px-3 py-2 break-words', message.role === 'user' ? 'bg-primary/10 whitespace-pre-wrap' : 'bg-muted')}>
              {message.role === 'user' ? message.content : <MarkdownPresentation content={message.content} />}
            </div>
          </div>
        ))}
        {pending && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="workflow-monitoring-assistant-activity">
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
            <span className="min-w-0 flex-1 truncate">{THINKING_PHASES[phase]}</span>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors hover:bg-muted hover:text-foreground"
              title="Stop the assistant"
              aria-label="Stop the assistant"
            >
              <Square className="h-2 w-2 fill-current" />
            </button>
          </div>
        )}
        {error !== null && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <div className={cn('flex shrink-0 gap-2 border-t p-2', historyOpen && 'hidden')}>
        <textarea
          data-testid="workflow-monitoring-assistant-input"
          className="min-h-9 flex-1 resize-none rounded-md border bg-background px-2 py-1.5 text-sm"
          rows={2}
          placeholder="Ask about this step's numbers"
          disabled={readOnly}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.shiftKey === false) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="button"
          data-testid="workflow-monitoring-assistant-send"
          aria-label="Send"
          className="rounded-md bg-primary px-2.5 text-primary-foreground disabled:opacity-50"
          disabled={pending || readOnly || input.trim() === ''}
          onClick={() => void send()}
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
