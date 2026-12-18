import type {
  AssistantConversation,
  AssistantConversationMessage,
  AssistantConversationSummary,
  AssistantKind,
} from '../schemas/assistant-conversation';

export interface SaveAssistantConversationRecord {
  readonly id: string;
  readonly namespace: string;
  readonly uid: string;
  readonly kind: AssistantKind;
  readonly title: string;
  readonly workflowName: string | null;
  readonly stepId: string | null;
  readonly agentId: string | null;
  readonly messages: readonly AssistantConversationMessage[];
}

export interface ListAssistantConversationsOptions {
  readonly kind?: AssistantKind;
  readonly workflowName?: string;
  readonly stepId?: string;
  readonly agentId?: string;
  readonly limit: number;
  readonly cursor?: string;
}

/**
 * One person's saved assistant conversations in one workspace
 * (`assistant_conversations`). Every method is keyed by `(namespace, uid)`, so
 * an id from another user or another workspace finds nothing.
 */
export interface AssistantConversationRepository {
  get(namespace: string, uid: string, id: string): Promise<AssistantConversation | null>;
  /** Newest-updated first; `nextCursor` when more remain. */
  list(
    namespace: string,
    uid: string,
    options: ListAssistantConversationsOptions,
  ): Promise<{ items: AssistantConversationSummary[]; nextCursor?: string }>;
  /** Insert a new row; rejects when the id is taken. */
  save(record: SaveAssistantConversationRecord): Promise<void>;
  /**
   * Replace the messages of the caller's own row; never inserts, so a row
   * deleted mid-turn stays deleted. `agentId` fills a missing agent link and
   * never replaces one. `false` when no such row is the caller's.
   */
  updateMessages(
    namespace: string,
    uid: string,
    id: string,
    messages: readonly AssistantConversationMessage[],
    agentId?: string,
  ): Promise<boolean>;
  /** `false` when no such row is the caller's. */
  delete(namespace: string, uid: string, id: string): Promise<boolean>;
}
