import type { EvaluationSubject } from '@mediforce/platform-core';
import { callerHoldsRole, type CallerIdentity } from '../../../auth';
import type { CallerScope } from '../../../repositories/index';
import { ForbiddenError } from '../../../errors';

/**
 * An API key approving a code Evaluator's source or reviewing a judge's
 * verdict acts for the person it names (ADR-0023 D9, D15), so that person must
 * be one who could have done it themselves: a member of the subject's
 * workspace and, for a Step, a holder of the workflow's `edit` roles — the
 * same predicate a user caller is held to. A user caller is already gated by
 * `loadEvaluationSubject`.
 */
export async function assertNamedReviewerMayEdit(
  scope: CallerScope,
  subject: EvaluationSubject,
  uid: string,
): Promise<void> {
  if (scope.caller.kind === 'user') return;

  const { namespace } = subject;
  const member = await scope.workspaces.getMember(namespace, uid);
  if (member === null) {
    throw new ForbiddenError(`'${uid}' is not a member of workspace '${namespace}'`);
  }
  if (subject.kind === 'agent') return;

  const access = await scope.workflowDefinitions.getAccess(namespace, subject.workflowName);
  const person: CallerIdentity = {
    kind: 'user',
    uid,
    namespaces: new Set([namespace]),
    namespaceRoles: new Map([[namespace, member.role]]),
    namespaceProcessRoles: new Map(),
    isSystemActor: false,
  };
  const holdsEdit = await callerHoldsRole(person, namespace, subject.workflowName, access.edit, scope.system.userDirectory);
  if (holdsEdit === false) {
    throw new ForbiddenError(`'${uid}' does not hold a role that may change workflow '${subject.workflowName}'`);
  }
}
