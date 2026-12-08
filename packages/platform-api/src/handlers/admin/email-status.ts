import type { GetEmailStatusInput, GetEmailStatusOutput } from '../../contract/email-status';
import type { CallerScope } from '../../repositories/caller-scope';
import { assertDeploymentAdmin } from '../system/_deployment-admins';

export async function getEmailStatus(
  _input: GetEmailStatusInput,
  scope: CallerScope,
): Promise<GetEmailStatusOutput> {
  await assertDeploymentAdmin(scope, 'Email status');
  const info = scope.system.emailProviderInfo;
  return {
    provider: info?.provider ?? null,
    configured: info?.configured ?? false,
    from: info?.from ?? null,
  };
}
