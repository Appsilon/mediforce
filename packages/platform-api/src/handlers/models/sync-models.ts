import type { ModelRegistryRepository } from '@mediforce/platform-core';
import { syncFromOpenRouter } from '@mediforce/platform-infra';
import type { SyncModelsOutput } from '../../contract/models';

export interface SyncModelsDeps {
  modelRegistryRepo: ModelRegistryRepository;
}

/**
 * @public-handler  Intentionally open to any authenticated caller. Rewrites the shared
 * model registry (incl. retiredAt / reinstatement) from the public OpenRouter catalogue —
 * the same result as the scheduled and on-stale sync.
 */
export async function syncModels(deps: SyncModelsDeps): Promise<SyncModelsOutput> {
  return await syncFromOpenRouter(deps.modelRegistryRepo);
}
