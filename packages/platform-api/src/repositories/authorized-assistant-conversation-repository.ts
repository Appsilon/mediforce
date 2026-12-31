import type {
  AssistantConversation,
  AssistantConversationLinks,
  AssistantConversationMessage,
  AssistantConversationRepository,
  AssistantConversationSummary,
  ListAssistantConversationsOptions,
  SaveAssistantConversationRecord,
} from '@mediforce/platform-core';
import { callerUserId, type CallerIdentity } from '../auth';
import { AuthorizedScope } from './authorized-repository';

/**
 * The caller's own saved assistant conversations. Every read and write is
 * keyed by the caller's uid, so another member's conversation is unreachable
 * even inside a shared workspace. An apiKey caller has no uid and owns none:
 * reads answer empty, the same answer a workspace outside the caller's
 * memberships gets.
 */
export class AuthorizedAssistantConversationRepository extends AuthorizedScope {
  constructor(
    caller: CallerIdentity,
    private readonly raw: AssistantConversationRepository,
  ) {
    super(caller);
  }

  private owner(namespace: string): string | null {
    const uid = callerUserId(this.caller);
    return uid !== null && this.canSeeNamespace(namespace) ? uid : null;
  }

  get = async (namespace: string, id: string): Promise<AssistantConversation | null> => {
    const uid = this.owner(namespace);
    return uid === null ? null : this.raw.get(namespace, uid, id);
  };

  list = async (
    namespace: string,
    options: ListAssistantConversationsOptions,
  ): Promise<{ items: AssistantConversationSummary[]; nextCursor?: string }> => {
    const uid = this.owner(namespace);
    return uid === null ? { items: [] } : this.raw.list(namespace, uid, options);
  };

  /** No-op for a caller with no uid — there is nobody to save it for. */
  save = async (record: Omit<SaveAssistantConversationRecord, 'uid'>): Promise<void> => {
    this.assertNamespaceWrite(record.namespace);
    const uid = this.owner(record.namespace);
    if (uid === null) return;
    await this.raw.save({ ...record, uid });
  };

  updateMessages = async (namespace: string, id: string, messages: readonly AssistantConversationMessage[], links?: AssistantConversationLinks): Promise<boolean> => {
    this.assertNamespaceWrite(namespace);
    const uid = this.owner(namespace);
    return uid === null ? false : this.raw.updateMessages(namespace, uid, id, messages, links);
  };

  fillLinks = async (namespace: string, id: string, links: AssistantConversationLinks): Promise<boolean> => {
    this.assertNamespaceWrite(namespace);
    const uid = this.owner(namespace);
    return uid === null ? false : this.raw.fillLinks(namespace, uid, id, links);
  };

  delete = async (namespace: string, id: string): Promise<boolean> => {
    const uid = this.owner(namespace);
    return uid === null ? false : this.raw.delete(namespace, uid, id);
  };
}
