'use client';

import { useState, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { Bot, Cpu, Terminal, BarChart3, Settings, Plus, Search, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getModelDisplayName } from '@/lib/agent-models';
import { mediforce } from '@/lib/mediforce';
import { cn } from '@/lib/utils';
import { ConceptPopover } from '@/components/ui/concept-intro';
import { AgentAssistantPanel } from '@/components/agents/agent-assistant-panel';
import { AGENT_ASSISTANT_WIDTH_KEY, AssistantResizeHandle, useAssistantWidth } from '@/components/assistant/assistant-width';
import { VALIDATION_STATUS } from '@/components/evaluation/validation-status';
import { useStepQualification } from '@/hooks/use-step-evaluation';
import { routes } from '@/lib/routes';
import type { LucideIcon } from 'lucide-react';
import type { AgentDefinition } from '@mediforce/platform-core';

interface AgentMetadata {
  name: string;
  description: string;
  inputDescription: string;
  outputDescription: string;
  roles: ('executor' | 'reviewer')[];
  foundationModel?: string;
  mcpServerNames: string[];
  /** `namespace/id` of each Skill the agent holds. */
  skillRefs: string[];
}

interface AgentEntry {
  name: string;
  metadata?: AgentMetadata;
  definitionId?: string;
  visibility?: 'public' | 'private';
  /** A container agent of this workspace: the only kind an Eval Run assesses. */
  evaluable?: boolean;
}



function getAgentIcon(agentId: string): { Icon: LucideIcon; colorClass: string; bgClass: string } {
  const id = agentId.toLowerCase();
  if (id.includes('claude')) return { Icon: Bot, colorClass: 'text-violet-500', bgClass: 'bg-violet-500/10' };
  if (id.includes('opencode')) return { Icon: Cpu, colorClass: 'text-blue-500', bgClass: 'bg-blue-500/10' };
  if (id.includes('script')) return { Icon: Terminal, colorClass: 'text-slate-500', bgClass: 'bg-slate-500/10' };
  if (id.includes('risk') || id.includes('driver') || id.includes('supply')) return { Icon: BarChart3, colorClass: 'text-emerald-500', bgClass: 'bg-emerald-500/10' };
  return { Icon: Bot, colorClass: 'text-primary', bgClass: 'bg-primary/10' };
}

/** The agent's current version and validation; the status links to its Evaluation tab. */
function AgentValidationRows({ handle, definitionId }: { handle: string; definitionId: string }) {
  const qualification = useStepQualification({ kind: 'agent', namespace: handle, agentId: definitionId });
  const status = qualification.data?.validation.status;
  const display = status === undefined ? undefined : VALIDATION_STATUS[status];
  const agentVersion = qualification.data?.agentVersion ?? null;
  return (
    <>
      <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Version</span>
        <p className="text-xs text-foreground/80" data-testid="agent-card-version">
          {qualification.isLoading ? '…' : agentVersion !== null ? `v${agentVersion}` : '—'}
        </p>
      </div>
      <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Validation</span>
        {display !== undefined && status !== undefined ? (
          <Link
            href={`${routes.agentDefinition(handle, definitionId)}?tab=evaluation`}
            title={qualification.data?.validation.reason}
            data-testid="agent-card-validation"
            data-status={status}
            className={cn('inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', display.buttonClassName)}
          >
            <display.icon className="h-3 w-3" aria-hidden />
            {display.versionLabel}
          </Link>
        ) : (
          <p className="text-xs text-muted-foreground">{qualification.isLoading ? '…' : '—'}</p>
        )}
      </div>
    </>
  );
}

function AgentCard({ agent, handle, scanning, matched }: { agent: AgentEntry; handle: string; scanning: boolean; matched: boolean }) {
  const meta = agent.metadata;
  const { Icon, colorClass, bgClass } = getAgentIcon(agent.name);
  const descRef = useRef<HTMLParagraphElement>(null);
  const [isClamped, setIsClamped] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const el = descRef.current;
    if (el) {
      setIsClamped(el.scrollHeight > el.clientHeight);
    }
  }, [meta?.description]);

  if (!meta) {
    return (
      <div className="rounded-lg border bg-card shadow-sm overflow-hidden transition-all hover:border-primary/40 mb-[10px]">
        <div className="px-4 py-4 flex items-center gap-3">
          <div className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', bgClass)}>
            <Icon className={cn('h-3.5 w-3.5', colorClass)} />
          </div>
          <h3 className="font-semibold text-base">{agent.name}</h3>
        </div>
        <div className="border-t border-border/50 px-4 py-3">
          <p className="text-sm text-muted-foreground">No metadata available</p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="agent-card"
      className={cn(
        'rounded-lg border bg-card shadow-sm overflow-hidden transition-all hover:border-primary/40 hover:shadow-md flex flex-col mb-[10px]',
        scanning && 'border-primary ring-2 ring-primary/20',
        matched && !scanning && 'border-primary bg-primary/5',
      )}
    >
      {/* Header: icon + name + description, actions on their own row below */}
      <div className="px-4 py-4">
        <div className="flex items-start gap-3">
          <div className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md mt-0.5', bgClass)}>
            <Icon className={cn('h-3.5 w-3.5', colorClass)} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-base">{meta.name}</h3>
              {agent.visibility === 'private' && (
                <span className="shrink-0 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-600">
                  Private
                </span>
              )}
            </div>
            <p
              ref={descRef}
              className={cn('mt-1 text-sm text-muted-foreground', !expanded && 'line-clamp-2')}
            >
              {meta.description}
            </p>
            {(isClamped || expanded) && (
              <button
                onClick={() => setExpanded((prev) => !prev)}
                className="mt-0.5 text-[11px] text-muted-foreground/70 hover:text-primary transition-colors"
              >
                {expanded ? 'read less' : 'read more'}
              </button>
            )}
          </div>
        </div>
        {agent.definitionId && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Link
              href={`/${handle}/workflows/new?agentId=${agent.definitionId}`}
              title="Start a new workflow with this agent as its first step"
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <Workflow className="h-3 w-3" />
              Start workflow
            </Link>
            <Link
              href={`/${handle}/agents/definitions/${agent.definitionId}`}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <Settings className="h-3 w-3" />
              Configure
            </Link>
          </div>
        )}
      </div>

      {/* 5-row table: label | value */}
      <div className="border-t border-border/50 divide-y divide-border/50 flex-1">
        {agent.definitionId !== undefined && agent.evaluable === true && (
          <AgentValidationRows handle={handle} definitionId={agent.definitionId} />
        )}
        <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Model</span>
          <div>
            {meta.foundationModel ? (
              <p className="text-xs text-foreground/80">{getModelDisplayName(meta.foundationModel)}</p>
            ) : (
              <p className="text-xs text-muted-foreground">—</p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Input</span>
          <p className="text-xs text-foreground/80">{meta.inputDescription}</p>
        </div>
        <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Output</span>
          <p className="text-xs text-foreground/80">{meta.outputDescription}</p>
        </div>
        <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Tools</span>
          {meta.mcpServerNames.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {meta.mcpServerNames.map((serverName) => (
                <span key={serverName} className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                  {serverName}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">—</p>
          )}
        </div>
        <div className="grid grid-cols-[5rem_1fr] items-start px-4 py-2 gap-3">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground pt-0.5">Skills</span>
          {meta.skillRefs.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {meta.skillRefs.map((skillRef) => (
                <span
                  key={skillRef}
                  title={skillRef}
                  className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground/80"
                >
                  {skillRef.slice(skillRef.indexOf('/') + 1)}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">—</p>
          )}
        </div>
      </div>
    </div>
  );
}

function AgentSkeletonCard() {
  return (
    <div className="rounded-lg border bg-card shadow-sm overflow-hidden animate-pulse flex flex-col">
      <div className="px-4 py-4 flex items-start gap-3">
        <div className="h-7 w-7 rounded-md bg-muted shrink-0" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-2/3 rounded bg-muted" />
          <div className="h-3 w-full rounded bg-muted" />
          <div className="h-3 w-5/6 rounded bg-muted" />
        </div>
      </div>
      <div className="border-t border-border/50 divide-y divide-border/50">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="grid grid-cols-[5rem_1fr] px-4 py-2 gap-3">
            <div className="h-2.5 w-10 rounded bg-muted mt-0.5" />
            <div className="space-y-1.5">
              <div className="h-2.5 w-full rounded bg-muted" />
              <div className="h-2.5 w-4/5 rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function agentMatchesQuery(agent: AgentEntry, query: string): boolean {
  const q = query.toLowerCase();
  const meta = agent.metadata;
  return (
    agent.name.toLowerCase().includes(q) ||
    (meta?.name.toLowerCase().includes(q) ?? false) ||
    (meta?.description.toLowerCase().includes(q) ?? false) ||
    (meta?.foundationModel?.toLowerCase().includes(q) ?? false) ||
    (meta?.inputDescription.toLowerCase().includes(q) ?? false) ||
    (meta?.outputDescription.toLowerCase().includes(q) ?? false) ||
    (meta?.mcpServerNames.some((serverName) => serverName.toLowerCase().includes(q)) ?? false) ||
    (meta?.skillRefs.some((skillRef) => skillRef.toLowerCase().includes(q)) ?? false)
  );
}

function agentDefinitionToEntry(def: AgentDefinition, namespace: string): AgentEntry {
  return {
    name: def.runtimeId ?? def.id,
    definitionId: def.id,
    visibility: def.visibility ?? 'private',
    evaluable: def.kind === 'plugin' && def.runtimeId !== undefined && def.namespace === namespace,
    metadata: {
      name: def.name,
      description: def.description,
      inputDescription: def.inputDescription,
      outputDescription: def.outputDescription,
      roles: [],
      foundationModel: def.foundationModel,
      mcpServerNames: Object.keys(def.mcpServers ?? {}),
      skillRefs: (def.skills ?? []).map((ref) => `${ref.namespace}/${ref.id}`),
    },
  };
}

function AgentCatalog({ handle, scanningId, matchedId, refreshKey, query }: { handle: string; scanningId: string | null; matchedId: string | null; refreshKey: number; query: string }) {
  const [agents, setAgents] = useState<AgentEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mediforce.agents
      .list({ namespace: handle })
      .then((definitionsData) => {
        setAgents((definitionsData.agents ?? []).map((def) => agentDefinitionToEntry(def, handle)));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unknown error');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [handle, refreshKey]);

  const filtered = useMemo(
    () => (query.trim() === '' ? agents : agents.filter((a) => agentMatchesQuery(a, query.trim()))),
    [agents, query],
  );

  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-tour="agents-grid">
        <AgentSkeletonCard />
        <AgentSkeletonCard />
        <AgentSkeletonCard />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
        Failed to load agents: {error}
      </div>
    );
  }

  if (agents.length === 0) {
    return <p className="text-sm text-muted-foreground">No agents available</p>;
  }

  if (filtered.length === 0) {
    return <p className="text-sm text-muted-foreground py-8 text-center">No agents match your search.</p>;
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-tour="agents-grid">
      {filtered.map((agent) => (
        <AgentCard
          key={agent.definitionId ?? agent.name}
          agent={agent}
          handle={handle}
          scanning={agent.definitionId !== undefined && agent.definitionId === scanningId}
          matched={agent.definitionId !== undefined && agent.definitionId === matchedId}
        />
      ))}
    </div>
  );
}

export default function AgentsPage() {
  const { handle } = useParams<{ handle: string }>();
  const [assistantOpen, setAssistantOpen] = useState(true);
  const layoutRef = useRef<HTMLDivElement>(null);
  const assistantWidth = useAssistantWidth(layoutRef, { storageKey: AGENT_ASSISTANT_WIDTH_KEY, defaultWidth: 320 });
  const [assistantActivity, setAssistantActivity] = useState<{ scanningId: string | null; matchedId: string | null }>({ scanningId: null, matchedId: null });
  const [catalogRefreshKey, setCatalogRefreshKey] = useState(0);
  const [query, setQuery] = useState('');

  return (
    <div className="flex h-full flex-col gap-4 p-6">
      <div className="shrink-0 flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-2xl font-bold" data-tour="agents-header">Custom Agents</h1>
            <ConceptPopover label="What is an agent?">
              <p>
                <strong>An agent is a reusable configuration a workflow step calls by id</strong> — a system prompt
                plus the MCP servers that step is allowed to reach. One agent can power many steps, and agents are
                versioned: saving a change to its runtime, image, model, system prompt, output schema, MCP servers or Skills records a new
                version, and a step that references the agent uses its current one.
              </p>
              <p>
                A run uses the agent&apos;s foundation model unless the workflow step that calls it names its own.
              </p>
            </ConceptPopover>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Reusable agent configurations that workflow steps call by id
          </p>
        </div>
        <Link
          href={`/${handle}/agents/new`}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium',
            'bg-primary text-primary-foreground hover:bg-primary/90 transition-colors',
          )}
        >
          <Plus className="h-3.5 w-3.5" />
          New Agent
        </Link>
      </div>

      <div className="shrink-0 relative w-full lg:w-1/3" data-tour="agents-search">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          placeholder="Search agents by name, model, input, output, tools, skills…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-md border bg-background pl-9 pr-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <div ref={layoutRef} className="flex flex-1 min-h-0 flex-col gap-4 lg:flex-row lg:items-stretch">
        <div className="flex-1 min-w-0 overflow-y-auto">
          <AgentCatalog handle={handle} scanningId={assistantActivity.scanningId} matchedId={assistantActivity.matchedId} refreshKey={catalogRefreshKey} query={query} />
        </div>

        <div
          className={cn(
            'relative shrink-0',
            assistantOpen ? 'h-[32rem] lg:h-auto lg:w-[var(--assistant-width)]' : 'h-auto lg:w-10',
          )}
          style={{ '--assistant-width': assistantWidth.cssWidth } as CSSProperties}
        >
          {assistantOpen && <AssistantResizeHandle {...assistantWidth} label="Resize Agent Assistant" testId="agent-assistant-resize" />}
          <AgentAssistantPanel
            namespace={handle}
            open={assistantOpen}
            onToggleOpen={() => setAssistantOpen((current) => !current)}
            onActivityChange={setAssistantActivity}
            onAccepted={() => setCatalogRefreshKey((current) => current + 1)}
          />
        </div>
      </div>
    </div>
  );
}
