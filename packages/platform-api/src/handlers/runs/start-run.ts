import { resolveRunnableVersion, validatePayload } from '@mediforce/platform-core';
import { ManualTriggerNotDeclaredError } from '@mediforce/workflow-engine';
import type { StartRunInput, StartRunOutput } from '../../contract/runs';
import type { CallerScope } from '../../repositories/index';
import { ConflictError, ForbiddenError, NotFoundError, HandlerError } from '../../errors';
import { assertCallerMayRunWorkflow } from '../workflows/_access-gate';

// Engine's createInstance + startInstance emit instance.created /
// instance.started; handler does NOT double-emit.
export async function startRun(
  input: StartRunInput,
  scope: CallerScope,
): Promise<StartRunOutput> {
  const requestNamespace = input.namespace ?? '';
  // An unpinned start resolves through the one shared policy (ADR-0011), the
  // same one the cron heartbeat and spawn use: a manual firing and a cron firing
  // of the same workflow must land on the same version, or ADR-0012's single
  // `triggerInput` contract splits in two. `getLatestVersion` used here before
  // was archived-inclusive, so a workflow whose head is archived started on a
  // version nothing else would fire. An explicit `definitionVersion` still wins
  // outright — pinning an archived version is a deliberate act.
  let version = input.definitionVersion;
  if (version === undefined) {
    const resolution = await resolveRunnableVersion(
      scope.workflowDefinitions,
      requestNamespace,
      input.definitionName,
    );
    if (!resolution.ok) {
      throw new NotFoundError(
        `No runnable workflow definition found for '${input.definitionName}': ${resolution.reason}`,
      );
    }
    version = resolution.def.version;
  }

  const definition = await scope.workflowDefinitions.get(
    requestNamespace,
    input.definitionName,
    version,
  );
  if (!definition) {
    throw new NotFoundError(
      `Workflow definition '${input.definitionName}' v${version} not found`,
    );
  }

  if (!scope.caller.isSystemActor && !scope.caller.namespaces.has(definition.namespace)) {
    throw new ForbiddenError();
  }

  // ADR-0019 `run`: membership above says the caller may reach this workflow,
  // this says they may start it. After the 404 and the membership check so a
  // non-member still cannot tell "gated" from "does not exist", and before the
  // payload validation so a refusal reads as a refusal rather than as a
  // complaint about the fields. System actors bypass inside the gate, which is
  // what leaves cron and system-key webhook firings unaffected.
  await assertCallerMayRunWorkflow(scope, definition.namespace, definition.name);

  // Unconditional (ADR-0012): `triggerInput` is the workflow's *total* input
  // contract, so an empty contract means "this workflow takes no input" and a
  // caller passing fields anyway is rejected — the same rule the webhook and
  // cron paths now apply. The old `length > 0` guard made an empty contract mean
  // "anything goes", which is what let each trigger invent its own payload shape.
  const validation = validatePayload(input.payload ?? {}, definition.triggerInput ?? []);
  if (!validation.valid) {
    throw new HandlerError('validation', 'Invalid payload', validation.errors);
  }

  // A personal access token is its user acting (ADR-0032), so the run is
  // theirs whatever the client wrote — the CLI defaults `triggeredBy` to
  // 'mediforce-cli', which would otherwise hide who started it.
  // The engine's own `instance.created`/`instance.started` name the token too.
  const tokenId = scope.caller.kind === 'user' ? scope.caller.tokenId : undefined;
  const triggeredBy =
    scope.caller.kind === 'user' && tokenId !== undefined
      ? scope.caller.uid
      : input.triggeredBy;

  let result;
  try {
    result = await scope.system.manualTrigger.fireWorkflow({
      namespace: definition.namespace,
      definitionName: input.definitionName,
      definitionVersion: version,
      triggerName: input.triggerName,
      triggeredBy,
      payload: validation.payload,
      ...(tokenId === undefined ? {} : { tokenId }),
      ...(input.dryRun ? { dryRun: true } : {}),
    });
  } catch (err) {
    // The workflow has no enabled `manual` trigger row (ADR-0011). This is an
    // expected client-facing rejection, not a server fault — surface it as 409
    // rather than letting the plain Error fall through to a 500.
    if (err instanceof ManualTriggerNotDeclaredError) {
      throw new ConflictError(err.message);
    }
    throw err;
  }

  await scope.system.runKicker.kick(result.instanceId, {
    triggeredBy,
  });

  const created = await scope.runs.getById(result.instanceId);
  if (!created) {
    throw new HandlerError(
      'internal',
      `Run '${result.instanceId}' not readable after creation`,
    );
  }
  return { run: created };
}
