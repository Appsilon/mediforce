import {
  deploymentAdminNote,
  type DeploymentAdmin,
} from '../../contract/deployment-admins';
import { assertCallerIsDeploymentAdmin, callerIsDeploymentAdmin } from '../../auth';
import type { CallerScope } from '../../repositories/index';

/** The deployment admins as a person reads them: name and email, no uid. */
export async function readDeploymentAdmins(scope: CallerScope): Promise<DeploymentAdmin[]> {
  const uids = await scope.userProfiles.listDeploymentAdminUids();
  const directory = scope.system.userDirectory;
  return Promise.all(
    uids.map(async (uid) => {
      const metadata = directory === null
        ? null
        : await directory.getUserMetadata(uid).catch(() => null);
      return { displayName: metadata?.displayName ?? null, email: metadata?.email ?? null };
    }),
  );
}

/**
 * The deployment-admin gate (ADR-0036) with a refusal worth reading: it names
 * who the deployment admins are — or how the first one is granted — and,
 * when given, what the caller can do without one. The list is read only on
 * the path that refuses.
 */
export async function assertDeploymentAdmin(
  scope: CallerScope,
  need: string,
  workaround?: string,
): Promise<void> {
  if (callerIsDeploymentAdmin(scope.caller)) return;
  const note = deploymentAdminNote(need, await readDeploymentAdmins(scope));
  assertCallerIsDeploymentAdmin(scope.caller, workaround === undefined ? note : `${note} ${workaround}`);
}
