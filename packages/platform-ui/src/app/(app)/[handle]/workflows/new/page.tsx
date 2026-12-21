'use client';

import { pruneWorkflowSettings } from '@/components/workflows/workflow-settings-utils';
import type { WorkflowSettingsDraft } from '@/components/workflows/workflow-settings-utils';
import { useState, useCallback, useEffect, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Loader2, Save } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useAllUserNamespaces } from '@/hooks/use-all-user-namespaces';
import { WorkflowEditorCanvas } from '@/components/workflows/workflow-editor-canvas';
import { SaveVersionDialog } from '@/components/workflows/save-version-dialog';
import { NameWorkflowDialog } from '@/components/workflows/name-workflow-dialog';
import { UnsavedChangesGuard } from '@/components/unsaved-changes-guard';
import { StartRunButton } from '@/components/processes/start-run-button';
import { mediforce, mediforceSilent } from '@/lib/mediforce';
import { validateSteps, toastRegistrationWarnings, handleSaveFailure, DISPLAY_NAME_KEY } from '@/lib/workflow-save-utils';
import { pastedWorkflowName, withDefaultModel, selectAgentPatch } from '@/components/workflows/workflow-editor-utils';
import { useModelRegistry, usePreferredDefaultModel } from '@/hooks/use-model-registry';
import { useToast } from '@/components/command-palette';
import { cn } from '@/lib/utils';
import { routes } from '@/lib/routes';
import { mergeVerdictTransitions, ensureEntryStepFirst, pinDefaultModel } from '@mediforce/platform-core';
import type { WorkflowDefinition, WorkflowStep } from '@mediforce/platform-core';

// ---------------------------------------------------------------------------
// Starter template — shown to new users as a concrete example
// ---------------------------------------------------------------------------

const TEMPLATE_STEPS: WorkflowStep[] = [
  {
    id: 'draft',
    name: 'Draft Document',
    type: 'creation',
    executor: 'human',
    description: 'A team member creates or prepares the initial content.',
  },
  {
    id: 'ai-review',
    name: 'AI Review',
    type: 'creation',
    executor: 'agent',
    plugin: 'opencode-agent',
    autonomyLevel: 'L2',
    description: 'An AI agent reviews the draft and suggests improvements.',
    agent: {
      prompt: 'Review the submitted draft for completeness, accuracy, and clarity. Return a structured assessment.',
    },
  },
  {
    id: 'done',
    name: 'Done',
    type: 'terminal',
    executor: 'human',
  },
];

const TEMPLATE_TRANSITIONS: WorkflowDefinition['transitions'] = [
  { from: 'draft', to: 'ai-review' },
  { from: 'ai-review', to: 'done' },
];

type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; name: string }
  | { status: 'error'; message: string };

function toWorkflowId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export default function NewWorkflowPage() {
  const { handle } = useParams<{ handle: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const seedAgentId = searchParams.get('agentId');
  const { toast } = useToast();
  const { user } = useAuth();
  const { namespaces, loading: namespacesLoading } = useAllUserNamespaces(user?.id);

  const [workflowName, setWorkflowName] = useState('');
  const [namespace, setNamespace] = useState('');
  const [description, setDescription] = useState('');
  const [saveState, setSaveState] = useState<SaveState>({ status: 'idle' });
  const [stepErrors, setStepErrors] = useState<Record<string, Record<string, string>>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [canvasDirty, setCanvasDirty] = useState(false);

  // The template's agent step starts on the same default as a block added by
  // hand: the member's or workspace's, else the pinned platform default. The
  // canvas reads its steps once on mount, so they are fixed
  // the first time the registry answers, and a later refetch cannot move them.
  // Coming from an agent's "Start a workflow" button (?agentId=…) replaces the
  // generic demo template with a single step bound to that agent.
  const modelRegistry = useModelRegistry();
  const preferredModel = usePreferredDefaultModel(handle);
  const [template, setTemplate] = useState<{ steps: WorkflowStep[]; transitions: WorkflowDefinition['transitions'] } | null>(null);
  useEffect(() => {
    if (template !== null) return;
    if (modelRegistry.data === undefined && modelRegistry.isError === false) return;
    if (preferredModel.ready === false) return;
    const defaultModel = pinDefaultModel(modelRegistry.data ?? [], preferredModel.model);
    if (seedAgentId === null) {
      setTemplate({ steps: TEMPLATE_STEPS.map((step) => withDefaultModel(step, defaultModel)), transitions: TEMPLATE_TRANSITIONS });
      return;
    }
    let cancelled = false;
    Promise.all([mediforce.agents.get({ id: seedAgentId }), mediforce.agents.listVersions({ id: seedAgentId })])
      .then(([{ agent }, { current }]) => {
        if (cancelled) return;
        const patch = selectAgentPatch({}, agent, defaultModel, { pinVersion: current });
        setTemplate({
          steps: [
            { id: 'start', name: agent.name, type: 'creation', executor: 'agent', ...patch },
            { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
          ],
          transitions: [{ from: 'start', to: 'done' }],
        });
      })
      .catch(() => {
        if (cancelled) return;
        setTemplate({ steps: TEMPLATE_STEPS.map((step) => withDefaultModel(step, defaultModel)), transitions: TEMPLATE_TRANSITIONS });
      });
    return () => { cancelled = true; };
  }, [template, modelRegistry.data, modelRegistry.isError, seedAgentId, preferredModel.ready, preferredModel.model]);

  // Track current canvas state so the header button can trigger save
  const currentStepsRef = useRef<WorkflowStep[]>(TEMPLATE_STEPS);
  const currentTransitionsRef = useRef<WorkflowDefinition['transitions']>(TEMPLATE_TRANSITIONS);
  const currentInputForNextRunRef = useRef<WorkflowDefinition['inputForNextRun']>(undefined);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const assistantConversationRef = useRef<{ namespace: string; id: string } | undefined>(undefined);
  const handleAssistantConversationChange = useCallback((conversation: { namespace: string; id: string } | undefined) => {
    assistantConversationRef.current = conversation;
  }, []);
  const startAfterSaveResolverRef = useRef<((saved: { version: number; namespace: string } | undefined) => void) | null>(null);

  useEffect(() => () => { if (redirectTimerRef.current !== null) clearTimeout(redirectTimerRef.current); }, []);

  const handleCanvasChange = useCallback(
    (
      steps: WorkflowStep[],
      transitions: WorkflowDefinition['transitions'],
      inputForNextRun: WorkflowDefinition['inputForNextRun'],
    ) => {
      currentStepsRef.current = steps;
      currentTransitionsRef.current = transitions;
      currentInputForNextRunRef.current = inputForNextRun;
    },
    [],
  );

  // The workspace the user is standing in, which `namespaces[0]` (usually their
  // personal one) is not. Falls back only when the route handle is not one the
  // user can write to, so the picker never shows a target the save would reject.
  // Before the workspaces load there is nothing to check the handle against, so
  // the route handle stands until they arrive.
  const routeIsWritable = namespacesLoading || namespaces.some((ns) => ns.handle === handle);
  const effectiveNamespace = namespace || (routeIsWritable ? handle : namespaces[0]?.handle ?? handle);

  // Fields outside the graph that a pasted definition carried — the only way
  // to declare them when creating a workflow, since there is no settings form
  // yet. Merged under the page's own fields on register.
  // The workflow-level fields: what the settings panel edits and what a pasted
  // definition supplies. One state, so the two surfaces cannot disagree.
  const [settingsDraft, setSettingsDraft] = useState<WorkflowSettingsDraft>({});

  const registerCurrentCanvas = useCallback(async (versionTitle: string) => {
    const steps = currentStepsRef.current;
    const transitions = currentTransitionsRef.current;
    const workflowId = toWorkflowId(workflowName);
    if (!workflowId) {
      const message = 'Workflow name is required.';
      setSaveState({ status: 'error', message });
      throw new Error(message);
    }
    if (!description.trim()) {
      const message = 'Description is required.';
      setSaveState({ status: 'error', message });
      throw new Error(message);
    }

    const validationError = validateSteps(steps);
    if (validationError !== null) {
      setSaveState({ status: 'error', message: validationError });
      throw new Error(validationError);
    }

    setStepErrors({});
    setSaveState({ status: 'saving' });

    const mergedTransitions = mergeVerdictTransitions(steps, transitions);
    const orderedSteps = ensureEntryStepFirst(steps, mergedTransitions);

    try {
      const pasted = pruneWorkflowSettings(settingsDraft);
      const result = await mediforceSilent.workflows.register(
        {
          steps: orderedSteps,
          transitions: mergedTransitions,
          // Declarable here only through the source-code panel, which applies it
          // with the rest of the graph — a field that panel accepts has to reach
          // the registration, not be dropped on the way out.
          inputForNextRun: currentInputForNextRunRef.current,
          ...pasted,
          // This page's own fields last: each one has an input the author can
          // see, so a pasted value that fills that input is already what they
          // are looking at, and letting the paste win instead meant editing it
          // here was silently discarded. The display name follows the name
          // field for the same reason, without dropping the rest of a pasted
          // `metadata`.
          title: versionTitle || undefined,
          description: description.trim() || undefined,
          name: workflowId,
          metadata: { ...pasted.metadata, [DISPLAY_NAME_KEY]: workflowName.trim() },
        },
        { namespace: effectiveNamespace },
      );
      const conversation = assistantConversationRef.current;
      if (conversation !== undefined && conversation.namespace === effectiveNamespace) {
        // The workflow is saved either way; an unlinked conversation is still in History, just unfiled.
        await mediforceSilent.assistant.linkConversation({ ...conversation, workflowName: result.name })
          .catch((err: unknown) => console.warn('[new-workflow] could not link the assistant conversation to the workflow:', err));
      }
      setSaveState({ status: 'saved', name: result.name });
      toastRegistrationWarnings(result.warnings, toast);
      return { name: result.name, version: result.version, namespace: effectiveNamespace };
    } catch (err) {
      const { stepErrors: failedSteps, message } = handleSaveFailure(err, orderedSteps);
      setStepErrors(failedSteps);
      setSaveState({ status: 'error', message });
      toast({ title: 'Save failed', description: message, variant: 'error' });
      throw err;
    }
  }, [workflowName, effectiveNamespace, description, settingsDraft, toast]);

  const handleSave = useCallback(async (versionTitle: string) => {
    setDialogOpen(false);
    const startResolver = startAfterSaveResolverRef.current;
    startAfterSaveResolverRef.current = null;
    try {
      const result = await registerCurrentCanvas(versionTitle);
      if (startResolver) {
        startResolver({ version: result.version, namespace: result.namespace });
      } else {
        redirectTimerRef.current = setTimeout(() => {
          router.push(routes.workflow(result.namespace, result.name));
        }, 500);
      }
    } catch {
      if (startResolver) startResolver(undefined);
    }
  }, [registerCurrentCanvas, router]);

  const resolvePendingStart = useCallback(() => {
    if (startAfterSaveResolverRef.current) {
      startAfterSaveResolverRef.current(undefined);
      startAfterSaveResolverRef.current = null;
    }
  }, []);
  const handleDialogClose = useCallback(() => { setDialogOpen(false); resolvePendingStart(); }, [resolvePendingStart]);
  const handleNameDialogClose = useCallback(() => { setNameDialogOpen(false); resolvePendingStart(); }, [resolvePendingStart]);

  const wdJsonFields: Record<string, unknown> = {
    name: toWorkflowId(workflowName) || 'my-workflow',
    namespace: effectiveNamespace,
    description: description || undefined,
  };

  const isSaving = saveState.status === 'saving';
  const canSave = !isSaving && !!toWorkflowId(workflowName) && !!description.trim();
  const hasUnsavedChanges = canvasDirty || workflowName.trim() !== '' || description.trim() !== '';

  const openSaveOrNameDialog = useCallback(() => {
    if (canSave) setDialogOpen(true); else setNameDialogOpen(true);
  }, [canSave]);

  const handleNameDialogConfirm = useCallback((name: string, desc: string) => {
    setWorkflowName(name);
    setDescription(desc);
    setNameDialogOpen(false);
    setDialogOpen(true);
  }, []);

  return (
    <div className="flex h-full flex-col relative bg-white dark:bg-background">
      {/* Header */}
      <div className="border-b px-6 py-3 sticky top-0 z-30 bg-white dark:bg-background">
        <div className="flex items-start justify-between gap-6">
          {/* Left: workflow identity */}
          <div className="flex-1 min-w-0" data-tour="wf-new-identity">
            <div className="flex items-baseline gap-1">
              {!toWorkflowId(workflowName) && (
                <span className="text-destructive shrink-0" aria-hidden="true" title="Required to save">*</span>
              )}
              <input
                value={workflowName}
                onChange={(e) => setWorkflowName(e.target.value)}
                placeholder="Add a Workflow Name…"
                aria-required="true"
                className="flex-1 min-w-0 bg-transparent text-xl font-bold tracking-tight text-foreground placeholder:text-muted-foreground/60 border-0 outline-none px-0 py-0"
              />
            </div>
            <div className="flex items-baseline gap-1">
              {!description.trim() && (
                <span className="text-destructive text-sm shrink-0" aria-hidden="true" title="Required to save">*</span>
              )}
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add a workflow description…"
                aria-required="true"
                className="flex-1 min-w-0 bg-transparent text-sm text-muted-foreground placeholder:text-muted-foreground/70 placeholder:italic border-0 outline-none px-0 py-0"
              />
            </div>
            {/* Secondary metadata row */}
            <div className="flex items-center gap-2 mt-1.5 text-xs text-muted-foreground/60 flex-wrap" data-tour="wf-new-namespace">
              <span className="shrink-0">Namespace:</span>
              <select
                aria-label="Namespace"
                value={effectiveNamespace}
                onChange={(e) => setNamespace(e.target.value)}
                disabled={namespacesLoading || namespaces.length === 0}
                className="bg-transparent border-0 text-xs text-muted-foreground/60 outline-none cursor-pointer hover:text-muted-foreground disabled:cursor-not-allowed py-0 max-w-[160px]"
              >
                {namespacesLoading ? (
                  // Carries the save target rather than an empty placeholder: a
                  // `value` no option matches leaves the select displaying a
                  // workspace other than the one the save would write to.
                  <option value={effectiveNamespace}>{effectiveNamespace}</option>
                ) : (
                  namespaces.map((ns) => (
                    <option key={ns.handle} value={ns.handle}>{ns.handle}</option>
                  ))
                )}
              </select>
              {toWorkflowId(workflowName) && (
                <>
                  <span>·</span>
                  <span className="font-mono">{toWorkflowId(workflowName)}</span>
                </>
              )}
              <span>·</span>
              <span className="text-muted-foreground">You are adding a new workflow</span>
            </div>
          </div>

          {/* Right: save controls */}
          <div className="flex items-center gap-2 shrink-0 pt-0.5" data-tour="wf-new-actions">
            {saveState.status === 'saved' && (
              <span className="text-sm text-green-600 dark:text-green-400 font-medium">
                Created — redirecting…
              </span>
            )}
            {saveState.status === 'error' && (
              <span className="text-sm text-red-600 dark:text-red-400 max-w-md whitespace-normal break-words text-right">
                {saveState.message}
              </span>
            )}
            <button
              onClick={openSaveOrNameDialog}
              disabled={isSaving}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap',
                isSaving && 'opacity-50 cursor-not-allowed',
              )}
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? 'Saving…' : 'Save'}
            </button>
            <StartRunButton
              workflowName={toWorkflowId(workflowName) || 'workflow'}
              hasManualTrigger
              label="Save & Dry Run"
              mode="dry-run"
              disabled={isSaving}
              preflightEnabled={false}
              onBeforeStart={() => new Promise<{ version: number; namespace: string } | undefined>((resolve) => {
                startAfterSaveResolverRef.current = resolve;
                openSaveOrNameDialog();
              })}
            />
            <StartRunButton
              workflowName={toWorkflowId(workflowName) || 'workflow'}
              hasManualTrigger
              label="Save & Start Run"
              mode="production"
              disabled={isSaving}
              preflightEnabled={false}
              onBeforeStart={() => new Promise<{ version: number; namespace: string } | undefined>((resolve) => {
                startAfterSaveResolverRef.current = resolve;
                openSaveOrNameDialog();
              })}
            />
          </div>
        </div>
      </div>

      {/* Editor canvas */}
      {template === null ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <WorkflowEditorCanvas
          initialSteps={template.steps}
          initialTransitions={template.transitions}
          namespace={effectiveNamespace}
          wdJsonFields={{ ...wdJsonFields, ...settingsDraft }}
          settingsDraft={settingsDraft}
          onSettingsChange={setSettingsDraft}
          onNonGraphFieldsChange={(fields) => {
            setSettingsDraft(fields);
            // The create page owns the name and description as form state, so a
            // paste has to fill the inputs rather than register values the author
            // cannot see. The name comes from the pasted `title`, not its `name`:
            // `name` is the definition's id, so using it put "landing-zone-
            // CDISCPILOT01" where "Landing Zone — CDISCPILOT01" belongs, and the
            // id this page registers is slugified from the field anyway.
            if (typeof fields.description === 'string') setDescription(fields.description);
            const pastedName = pastedWorkflowName(fields);
            if (pastedName !== null) setWorkflowName(pastedName);
          }}
          onChange={handleCanvasChange}
          onDirtyChange={setCanvasDirty}
          onAssistantConversationChange={handleAssistantConversationChange}
          stepErrors={stepErrors}
        />
      )}

      <UnsavedChangesGuard when={hasUnsavedChanges} />

      <NameWorkflowDialog
        open={nameDialogOpen}
        name={workflowName}
        description={description}
        onClose={handleNameDialogClose}
        onConfirm={handleNameDialogConfirm}
      />

      <SaveVersionDialog
        suggestedTitle={typeof settingsDraft.title === 'string' ? settingsDraft.title : undefined}
        open={dialogOpen}
        nextVersion={1}
        confirmLabel="Publish workflow"
        onClose={handleDialogClose}
        onConfirm={handleSave}
      />
    </div>
  );
}
