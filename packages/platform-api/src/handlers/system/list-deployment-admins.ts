import type {
  ListDeploymentAdminsInput,
  ListDeploymentAdminsOutput,
} from '../../contract/deployment-admins';
import type { CallerScope } from '../../repositories/index';
import { readDeploymentAdmins } from './_deployment-admins';

/**
 * Who the deployment admins are (ADR-0036), to any signed-in caller: the
 * Infrastructure note and every deployment-admin refusal name them, so a
 * workspace admin who needs one knows whom to ask.
 */
export async function listDeploymentAdmins(
  _input: ListDeploymentAdminsInput,
  scope: CallerScope,
): Promise<ListDeploymentAdminsOutput> {
  return { admins: await readDeploymentAdmins(scope) };
}
