import type { NotificationService, NotificationEvent, NotificationTarget, SendEmailFn } from '@mediforce/platform-core';

export class EmailNotificationService implements NotificationService {
  /** `appUrl` resolves the deployment's base URL (no trailing slash) per send; a task email links to the task page under it. */
  constructor(
    private readonly sendEmail: SendEmailFn,
    private readonly appUrl: () => Promise<string>,
  ) {}

  async send(event: NotificationEvent, targets: NotificationTarget[]): Promise<void> {
    const emailTargets = targets.filter((t) => t.channel === 'email');
    if (emailTargets.length === 0) return;

    const text = this.buildBody(event, await this.appUrl());
    await Promise.allSettled(
      emailTargets.map((t) =>
        this.sendEmail({
          to: [t.address],
          subject: this.buildSubject(event),
          text,
        }),
      ),
    );
  }

  private buildSubject(event: NotificationEvent): string {
    switch (event.type) {
      case 'task_assigned':
        return `[Mediforce] Task assigned — step '${event.stepId}'`;
      case 'agent_escalation':
        return `[Mediforce] Agent escalation requires attention — step '${event.stepId}'`;
    }
  }

  private buildBody(event: NotificationEvent, appUrl: string): string {
    const lines = [
      `Event: ${event.type}`,
      `Process: ${event.processInstanceId}`,
      `Step: ${event.stepId}`,
      `Role: ${event.assignedRole}`,
      `Entity ID: ${event.entityId}`,
      `Timestamp: ${event.timestamp}`,
    ];
    if (event.type === 'task_assigned') {
      lines.push('', `Open the task: ${appUrl}/${encodeURIComponent(event.namespace)}/tasks/${encodeURIComponent(event.entityId)}`);
    }
    return lines.join('\n');
  }
}
