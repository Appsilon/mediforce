import { McpClientManager } from '@mediforce/mcp-client';
import { assertNamespaceAccess } from '../../auth';
import { ValidationError } from '../../errors';
import { publicOnlyFetch, resolvesToPublicAddresses } from '../../services/public-only-fetch';
import type { CallerScope } from '../../repositories/index';
import type {
  DiscoverMcpToolsInputApi,
  DiscoverMcpToolsOutput,
} from '../../contract/mcp-tools';

const PROBE_SERVER_NAME = 'probe';
const PROBE_PREFIX = `${PROBE_SERVER_NAME}__`;

async function assertPublicHttpTarget(rawUrl: string): Promise<void> {
  const url = new URL(rawUrl);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError('Tool discovery only supports http(s) URLs');
  }
  if ((await resolvesToPublicAddresses(rawUrl)) === false) {
    throw new ValidationError('Tool discovery is limited to publicly reachable servers');
  }
}

export async function discoverMcpTools(
  input: DiscoverMcpToolsInputApi,
  scope: CallerScope,
): Promise<DiscoverMcpToolsOutput> {
  assertNamespaceAccess(scope.caller, input.namespace);
  await assertPublicHttpTarget(input.url);
  const manager = new McpClientManager(
    [{ name: PROBE_SERVER_NAME, args: [], url: input.url }],
    { fetch: publicOnlyFetch },
  );
  try {
    const definitions = await manager.connect();
    return {
      tools: definitions.map((definition) => ({
        name: definition.function.name.startsWith(PROBE_PREFIX)
          ? definition.function.name.slice(PROBE_PREFIX.length)
          : definition.function.name,
        ...(definition.function.description !== ''
          ? { description: definition.function.description }
          : {}),
      })),
    };
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : 'Failed to list MCP tools';
    throw new ValidationError(`Could not list tools: ${reason}`);
  } finally {
    await manager.disconnect();
  }
}
