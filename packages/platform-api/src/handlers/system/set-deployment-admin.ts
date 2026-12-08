import { emitAudit } from '../../audit-helpers';
import { assertCallerIsSystemActor } from '../../auth';
import { NotFoundError, PreconditionFailedError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type {
  SetDeploymentAdminInput,
  SetDeploymentAdminOutput,
} from '../../contract/deployment-admins';

/**
 * Grant or revoke deployment admin (ADR-0036) by email. The system API key
 * only: the operator already holds it, and a user — even a deployment admin —
 * minting more would make the flag self-propagating. The email is resolved to
 * a uid here and the flag is stored on the uid, so signing up later with an
 * address grants nothing.
 */
export async function setDeploymentAdmin(
  input: SetDeploymentAdminInput,
  scope: CallerScope,
): Promise<SetDeploymentAdminOutput> {
  assertCallerIsSystemActor(
    scope.caller,
    'Only the system API key (PLATFORM_API_KEY) grants or revokes deployment admins.',
  );
  const directory = scope.system.userDirectory;
  if (directory === null || directory.resolveUser === undefined) {
    throw new PreconditionFailedError('No user directory is configured in this deployment');
  }
  const user = await directory.resolveUser(input.email);
  if (user === null) {
    throw new NotFoundError(`No user has signed up with ${input.email}`);
  }

  await scope.userProfiles.setDeploymentAdmin(user.uid, input.deploymentAdmin);

  const verb = input.deploymentAdmin ? 'granted' : 'revoked';
  await emitAudit(scope.system.audit, scope.caller, {
    action: `deployment_admin.${verb}`,
    namespace: '_system',
    description: `Deployment admin ${verb} for ${user.email}`,
    entityType: 'user',
    entityId: user.uid,
    basis: 'api-call',
    inputSnapshot: { email: input.email, deploymentAdmin: input.deploymentAdmin },
    outputSnapshot: { uid: user.uid, deploymentAdmin: input.deploymentAdmin },
  });

  return { user: { uid: user.uid, email: user.email, deploymentAdmin: input.deploymentAdmin } };
}
