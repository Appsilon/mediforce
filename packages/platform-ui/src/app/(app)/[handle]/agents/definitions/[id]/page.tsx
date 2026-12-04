'use client';

import * as React from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useState, useEffect } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff, Share2, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { mediforce, ApiError } from '@/lib/mediforce';
import { queryKeys } from '@/lib/query-keys';
import { useAgentShares } from '@/hooks/use-agent-shares';
import { ShareResourceDialog } from '@/components/sharing/share-resource-dialog';
import { ModelPicker } from '@/components/workflows/workflow-editor/model-picker';
import { cn } from '@/lib/utils';
import type { AgentOutputSchema, AgentSkillRef } from '@mediforce/platform-core';
import { AgentMcpSection } from '@/components/agents/agent-mcp-section';
import { AgentSkillsSection } from '@/components/agents/agent-skills-section';
import { AGENT_ICON_OPTIONS, AgentImageField, AgentOutputSchemaField, AgentRuntimeField, RecognitionLabel } from '@/components/agents/agent-form-parts';
import { DeleteAgentDialog } from '@/components/agents/delete-agent-dialog';
import { secondaryButtonClass } from '@/components/ui/button-styles';
import { AgentEvaluation } from '@/components/evaluation/agent-evaluation';
import { EVALUATION_QUERY_PARAMS } from '@/components/evaluation/evaluation-tab';
import { AgentVersionsTab } from '@/components/agents/agent-versions-tab';

// ── Loading skeleton ──────────────────────────────────────────────────────────

function FormSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="space-y-1.5">
          <div className="h-4 w-24 rounded bg-muted" />
          <div className="h-9 w-full rounded-md bg-muted" />
        </div>
      ))}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function EditAgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { handle } = useParams<{ handle: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { id } = React.use(params);
  // The Agent's own Evaluation (ADR-0029) and Versions (epic #1673) sit beside its configuration.
  const rawTab = searchParams.get('tab');
  const tab = rawTab === 'evaluation' ? 'evaluation' : rawTab === 'versions' ? 'versions' : 'configuration';
  const selectTab = (next: 'configuration' | 'evaluation' | 'versions') => {
    const query = new URLSearchParams(searchParams.toString());
    if (next === 'configuration') {
      query.delete('tab');
      for (const name of EVALUATION_QUERY_PARAMS) query.delete(name);
    } else {
      query.set('tab', next);
    }
    router.replace(query.size === 0 ? pathname : `${pathname}?${query}`, { scroll: false });
  };

  const [loadingDef, setLoadingDef] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [name, setName] = useState('');
  const [selectedIcon, setSelectedIcon] = useState('Bot');
  const [description, setDescription] = useState('');
  const [inputDescription, setInputDescription] = useState('');
  const [outputDescription, setOutputDescription] = useState('');
  const [outputSchema, setOutputSchema] = useState<AgentOutputSchema | undefined>(undefined);
  const [selectedModelId, setSelectedModelId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');
  const [skills, setSkills] = useState<AgentSkillRef[]>([]);
  const [kind, setKind] = useState<'plugin' | 'cowork'>('plugin');
  const [runtimeId, setRuntimeId] = useState<string | undefined>(undefined);
  const [image, setImage] = useState<string | undefined>(undefined);
  const [agentNamespace, setAgentNamespace] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const queryClient = useQueryClient();
  const shares = useAgentShares(id, shareOpen);

  useEffect(() => {
    mediforce.agents
      .get({ id })
      .then(({ agent: def }) => {
        setName(def.name);
        setSelectedIcon(def.iconName);
        setDescription(def.description);
        setInputDescription(def.inputDescription);
        setOutputDescription(def.outputDescription);
        setOutputSchema(def.outputSchema);
        setSelectedModelId(def.foundationModel);
        setPrompt(def.systemPrompt);
        setVisibility(def.visibility ?? 'private');
        setSkills(def.skills ?? []);
        setKind(def.kind);
        setRuntimeId(def.runtimeId);
        setImage(def.image);
        setAgentNamespace(def.namespace);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
          return;
        }
        setError(err instanceof Error ? `Could not load the agent: ${err.message}` : 'Could not load the agent.');
      })
      .finally(() => setLoadingDef(false));
  }, [id]);

  const canSave = name.trim().length > 0 && selectedModelId !== '' && !saving;

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      await mediforce.agents.update({ id }, {
        name: name.trim(),
        iconName: selectedIcon,
        description,
        inputDescription,
        outputDescription,
        outputSchema: outputSchema ?? null,
        ...(kind === 'plugin' ? { image: image ?? null } : {}),
        foundationModel: selectedModelId,
        systemPrompt: prompt,
        visibility,
        skills,
        ...(runtimeId === undefined ? {} : { runtimeId }),
      });
      router.push(`/${handle}/agents`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not save the agent: ${err.message}`
          : 'Could not save the agent.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cn('flex flex-1 flex-col gap-6 p-6', tab === 'configuration' && 'max-w-2xl')}>
      {notFound === false && (
        <Tabs.Root
          value={tab}
          onValueChange={(next) => selectTab(next === 'evaluation' ? 'evaluation' : next === 'versions' ? 'versions' : 'configuration')}
        >
          <Tabs.List className="flex gap-0 border-b" data-tour="agent-tabs">
            {(['configuration', 'evaluation', 'versions'] as const).map((value) => (
              <Tabs.Trigger
                key={value}
                value={value}
                data-testid={`agent-tab-${value}`}
                className={cn(
                  'border-b-2 px-3 py-2 text-sm transition-colors',
                  'border-transparent text-muted-foreground hover:text-foreground',
                  'data-[state=active]:border-primary data-[state=active]:font-medium data-[state=active]:text-foreground',
                )}
              >
                {value === 'configuration' ? 'Configuration' : value === 'evaluation' ? 'Evaluation' : 'Versions'}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs.Root>
      )}
      {loadingDef ? (
        <FormSkeleton />
      ) : notFound ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          Agent definition not found.
        </div>
      ) : tab === 'evaluation' ? (
        <AgentEvaluation handle={handle} agentId={id} />
      ) : tab === 'versions' ? (
        <AgentVersionsTab handle={handle} agentId={id} />
      ) : (
        <div className="space-y-6">

          {/* 1. Agent name */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Agent name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Risk Analysis Agent"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {/* 2. Icon picker */}
          <div className="space-y-2">
            <label className="text-sm font-medium">Icon</label>
            <div className="flex flex-wrap gap-2">
              {AGENT_ICON_OPTIONS.map(({ icon: Icon, label }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setSelectedIcon(label)}
                  title={label}
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-md border transition-colors',
                    selectedIcon === label
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>

          {/* 3. Description */}
          <div className="space-y-1.5">
            <RecognitionLabel>Description (optional)</RecognitionLabel>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what this agent does and when to use it."
              rows={3}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
            />
          </div>

          {/* 4. Visibility */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Visibility</label>
            <div className="flex items-center gap-2">
              {(['private', 'public'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVisibility(v)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm transition-colors',
                    visibility === v
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'hover:border-primary/50',
                  )}
                >
                  {v === 'private' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {v === 'private' ? 'Private' : 'Public'}
                </button>
              ))}
              {agentNamespace !== undefined && (
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className={cn(secondaryButtonClass, 'text-muted-foreground')}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {visibility === 'private'
                ? 'Only members of this namespace can see this agent.'
                : 'This agent is visible to everyone.'}
            </p>
          </div>

          {/* 5. Input / Output descriptions */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <RecognitionLabel>Input (optional)</RecognitionLabel>
              <input
                type="text"
                value={inputDescription}
                onChange={(e) => setInputDescription(e.target.value)}
                placeholder="e.g. Vendor submission data"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="space-y-1.5">
              <RecognitionLabel>Output (optional)</RecognitionLabel>
              <input
                type="text"
                value={outputDescription}
                onChange={(e) => setOutputDescription(e.target.value)}
                placeholder="e.g. Risk assessment report"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          {/* 6. Foundation model */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Foundation model</label>
            <ModelPicker
              showAllModels
              ariaLabel="Foundation model"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={selectedModelId === '' ? undefined : selectedModelId}
              onChange={(model) => setSelectedModelId(model ?? '')}
            />
            <p className="text-xs text-muted-foreground">
              Used by every workflow step that calls this agent, unless the step sets its own model.
            </p>
          </div>

          <AgentRuntimeField kind={kind} runtimeId={runtimeId} onChange={setRuntimeId} />

          {kind === 'plugin' && <AgentImageField namespace={agentNamespace ?? handle} image={image} onChange={setImage} />}

          {/* 7. System prompt */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">System prompt (optional)</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Optional custom system prompt to guide this agent's behavior and constraints."
              rows={5}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none font-mono"
            />
          </div>

          <AgentOutputSchemaField value={outputSchema} onChange={setOutputSchema} />

          {/* MCP Servers — bindings persisted separately via /mcp-servers endpoints */}
          <AgentMcpSection agentId={id} handle={handle} />

          <AgentSkillsSection
            namespace={agentNamespace ?? handle}
            ownsNamespace={agentNamespace !== undefined}
            visibility={visibility}
            selected={skills}
            onChange={setSkills}
            runtimeId={runtimeId}
          />

          {/* 8. Save */}
          <div className="flex flex-col items-start gap-1.5 pt-2 pb-6">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                disabled={!canSave}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium transition-colors',
                  'bg-primary text-primary-foreground hover:bg-primary/90',
                  !canSave && 'opacity-50 cursor-not-allowed',
                )}
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                className={cn(secondaryButtonClass, 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive')}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
            {error !== null && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>

        </div>
      )}
      {deleteOpen && (
        <DeleteAgentDialog handle={handle} agentId={id} agentName={name} onClose={() => setDeleteOpen(false)} />
      )}
      {shareOpen && (
        <ShareResourceDialog
          label={`Agent '${name}'`}
          visibility={visibility}
          shares={shares.data}
          loading={shares.isLoading}
          onShare={async (targetNamespace) => {
            await mediforce.agents.share({ id, targetNamespace });
            await queryClient.invalidateQueries({ queryKey: queryKeys.agentShares(id) });
          }}
          onUnshare={async (targetNamespace) => {
            await mediforce.agents.unshare({ id, targetNamespace });
            await queryClient.invalidateQueries({ queryKey: queryKeys.agentShares(id) });
          }}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
