import { assertCallerIsSystemActor } from '../../auth';
import type { CallerScope } from '../../repositories/index';
import type { GetConfigInput, GetConfigOutput, GetConfigByPrefixInput, GetConfigByPrefixOutput } from '../../contract/config';

/**
 * Platform settings are deployment-global and may hold secrets (e.g.
 * `alert.webhook.url`). Reads are operator-only — only system-actor callers
 * (CLI / agent runtime with an api key) may read them, mirroring the write
 * gate in `setConfig`; an authenticated end user must not exfiltrate them.
 */
export async function getConfig(input: GetConfigInput, scope: CallerScope): Promise<GetConfigOutput> {
  assertCallerIsSystemActor(scope.caller);
  const value = await scope.system.platformSettings.get(input.key);
  return { key: input.key, value };
}

export async function getConfigByPrefix(input: GetConfigByPrefixInput, scope: CallerScope): Promise<GetConfigByPrefixOutput> {
  assertCallerIsSystemActor(scope.caller);
  const settings = await scope.system.platformSettings.getByPrefix(input.prefix);
  return { settings };
}
