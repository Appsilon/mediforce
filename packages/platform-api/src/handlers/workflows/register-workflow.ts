import { agentImageOf, parseWorkflowDefinitionForCreation, splitImageRef, stepHasBuildSource, DEFAULT_AGENT_IMAGE } from '@mediforce/platform-core';
import { validateWorkflowGraphAndReferences } from '@mediforce/workflow-engine';
import type {
  RegisterWorkflowInput,
  RegisterWorkflowOutput,
  RegistrationWarning,
} from '../../contract/workflows';
import type { CallerScope } from '../../repositories/index';
import {
  ConflictError,
  ForbiddenError,
  HandlerError,
  ValidationError,
} from '../../errors';
import { actorFromCaller } from '../_helpers';
import { assertCallerMayEditWorkflow } from './_access-gate';
import { checkRetiredModels } from './model-checks';
import { seedDefaultWorkflowAccess } from './_seed-access';
import { seedManualTrigger } from './_seed-triggers';
import { assertStepsMayUseReferences } from '../skills/may-hold-skills';
import { isLocalAgentMode, fetchFromContainerWorker, fetchFromLocalDocker } from '../system/_docker';

interface RegisterScopedInput extends RegisterWorkflowInput {
  namespace: string;
}

export async function registerWorkflow(
  input: RegisterScopedInput,
  scope: CallerScope,
): Promise<RegisterWorkflowOutput> {
  if (typeof input.namespace !== 'string' || input.namespace.length === 0) {
    throw new ForbiddenError('Missing required query parameter: namespace');
  }

  // ADR-0019 `edit`: registering a version of an existing workflow changes what
  // that workflow does, so it answers to the same list as archive and delete.
  // A name nobody has registered yet has no access rows and is therefore open,
  // which is what keeps creating a workflow a plain member's act.
  await assertCallerMayEditWorkflow(scope, input.namespace, input.name);

  const isDeleted = await scope.workflowDefinitions.isNameDeleted(input.namespace, input.name);
  if (isDeleted) {
    throw new ValidationError(
      `The name "${input.name}" was previously used by a deleted workflow. Please choose a different name.`,
    );
  }

  const parsed = parseWorkflowDefinitionForCreation({ ...input, namespace: input.namespace });
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join(', '),
      parsed.error.issues,
    );
  }

  await assertStepsMayUseReferences(parsed.data, scope);

  const allModels = await scope.models.list();
  const retired = checkRetiredModels(parsed.data, allModels);
  if (retired !== null) {
    const retiredDetails = retired.refs.flatMap((ref) => ref.steps.flatMap(({ stepId }) => {
      const index = parsed.data.steps.findIndex((s) => s.id === stepId);
      return index === -1 ? [] : [{ path: ['steps', index, 'id'], message: retired.message }];
    }));
    throw new ValidationError(
      retired.message.replace('Cannot run', 'Cannot save'),
      retiredDetails.length > 0 ? retiredDetails : undefined,
    );
  }

  // Every agent step must carry an image so the saved definition is deployable
  // in any mode: one with neither an image nor a build source gets its Agent's
  // (by the caller's scoped read) or golden, frozen at save (ADR-0029 D9).
  for (const step of parsed.data.steps) {
    if (step.executor !== 'agent') continue;
    const cfg = step.agent;
    const hasImage = typeof cfg?.image === 'string' && cfg.image.length > 0;
    if (hasImage || stepHasBuildSource(cfg, parsed.data)) continue;
    const agent = step.agentId === undefined ? null : await scope.agentDefinitions.getById(step.agentId);
    step.agent = { ...cfg, image: agent === null ? DEFAULT_AGENT_IMAGE : agentImageOf(agent) };
  }

  const latestVersion = await scope.workflowDefinitions.getLatestVersion(
    input.namespace,
    parsed.data.name,
  );
  const nextVersion = latestVersion + 1;

  const definition = {
    ...parsed.data,
    version: nextVersion,
    createdAt: new Date().toISOString(),
  };

  const { errors: validationErrors, referenceIssues } = validateWorkflowGraphAndReferences(definition);
  if (validationErrors.length > 0) {
    const stepIds = new Set(definition.steps.map((s) => s.id));
    const graphDetails = [...new Set([...validationErrors[0].matchAll(/"([^"]+)"/g)].map((m) => m[1]))]
      .flatMap((stepId) => {
        if (!stepIds.has(stepId)) return [];
        const index = definition.steps.findIndex((s) => s.id === stepId);
        return [{ path: ['steps', index, 'id'], message: validationErrors[0] }];
      });
    throw new ValidationError(validationErrors[0], graphDetails.length > 0 ? graphDetails : undefined);
  }

  try {
    await scope.workflowDefinitions.save(definition);
  } catch (err) {
    if (err instanceof HandlerError) throw err;
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (/already exists/i.test(message)) {
      throw new ConflictError('Version conflict — please retry.');
    }
    throw err;
  }

  const actor = actorFromCaller(scope);
  await scope.system.audit.append({
    ...actor,
    action: nextVersion === 1 ? 'workflow.created' : 'workflow.version_added',
    description: `Workflow '${definition.name}' v${nextVersion} registered in '${input.namespace}'`,
    timestamp: new Date().toISOString(),
    inputSnapshot: { namespace: input.namespace, name: definition.name },
    outputSnapshot: { version: nextVersion },
    basis: 'Workflow definition registered via API',
    entityType: 'workflow_definition',
    entityId: definition.name,
    namespace: input.namespace,
  });

  // ADR-0011: seed the detached manual Trigger singleton so the workflow is
  // hand-startable by default (Issue #930). Cron/webhook triggers are created
  // separately via the triggers table — definitions are trigger-free (Issue #932).
  await seedManualTrigger(scope, input.namespace, definition.name);

  // ADR-0020: v1 of a workflow a person created starts out gated by the
  // built-in roles, with its creator granted `workflow-manager` on it. Later
  // versions leave the lists alone — they belong to the workspace's admins by
  // then, and an empty pair is a deliberate "open to every member".
  if (nextVersion === 1) {
    await seedDefaultWorkflowAccess(scope, input.namespace, definition.name);
  }

  const warnings: RegistrationWarning[] = [];

  for (const issue of referenceIssues) {
    if (issue.severity === 'warning') {
      warnings.push({ code: 'reference-warning', message: issue.message, stepName: '' });
    }
  }

  const hasDockerSteps = definition.steps.some(
    (s) => s.executor === 'agent' || s.executor === 'script',
  );

  if (hasDockerSteps) {
    try {
      const dockerInfo = isLocalAgentMode()
        ? await fetchFromLocalDocker()
        : await fetchFromContainerWorker();
      if (dockerInfo.available) {
        for (const step of definition.steps) {
          if (step.executor !== 'agent' && step.executor !== 'script') continue;
          const cfg = step.executor === 'script' ? step.script : step.agent;
          const image = cfg?.image;
          if (typeof image !== 'string' || image.length === 0) continue;
          if (stepHasBuildSource(cfg, definition)) continue;
          const { repository, tag } = splitImageRef(image);
          const found = dockerInfo.images.some(
            (img) => img.repository === repository && img.tag === tag,
          );
          if (!found) {
            warnings.push({
              code: 'image-not-found',
              message: `Image '${image}' not found on platform (step '${step.name}'). The workflow will fail at runtime unless this image is built or pushed before starting a run.`,
              stepName: step.name,
            });
          }
        }
      }
    } catch {
      warnings.push({
        code: 'image-check-unavailable',
        message: 'Could not verify Docker images — the container runtime is unreachable. Image availability will be checked again at run start.',
        stepName: '',
      });
    }
  }

  return {
    success: true as const,
    name: definition.name,
    version: definition.version,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
