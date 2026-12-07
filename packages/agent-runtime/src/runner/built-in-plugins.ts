import { ClaudeCodeAgentPlugin } from '../plugins/claude-code-agent-plugin';
import { DatabricksJobPlugin } from '../plugins/databricks/databricks-job-plugin';
import { DatabricksSqlPlugin } from '../plugins/databricks/databricks-sql-plugin';
import { MockAgentPlugin } from '../plugins/mock-agent-plugin';
import { OpenCodeAgentPlugin } from '../plugins/opencode-agent-plugin';
import { ScriptContainerPlugin } from '../plugins/script-container-plugin';
import type { PluginRegistry } from './plugin-registry';

export interface BuiltInPluginOptions {
  /** Serve `claude-code-agent` steps with `MockAgentPlugin` (MOCK_AGENT=true). */
  mockAgent: boolean;
}

/** Registers every plugin the platform ships — the one place a new built-in
 *  plugin is added, so the handoff contract test picks it up. */
export function registerBuiltInPlugins(registry: PluginRegistry, options: BuiltInPluginOptions): void {
  registry.register(
    'claude-code-agent',
    () => (options.mockAgent === true ? new MockAgentPlugin() : new ClaudeCodeAgentPlugin()),
  );
  registry.register('opencode-agent', () => new OpenCodeAgentPlugin());
  registry.register('script-container', () => new ScriptContainerPlugin());
  registry.register('databricks-job', () => new DatabricksJobPlugin());
  registry.register('databricks-sql', () => new DatabricksSqlPlugin());
}
