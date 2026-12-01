import { describe, it, expect, vi } from 'vitest';
import type { NotificationEvent, SendEmailFn } from '@mediforce/platform-core';
import { EmailNotificationService } from '../mailgun-notification-service';

function event(type: NotificationEvent['type']): NotificationEvent {
  return {
    type,
    processInstanceId: 'run-1',
    stepId: 'review',
    assignedRole: 'reviewer',
    entityId: 'task-1',
    namespace: 'acme',
    timestamp: '2026-12-01T10:00:00.000Z',
  };
}

describe('EmailNotificationService', () => {
  it('links a task_assigned email to the task page', async () => {
    const sendEmail = vi.fn<SendEmailFn>().mockResolvedValue({ messageId: 'msg-1' });
    const service = new EmailNotificationService(sendEmail, async () => 'https://mediforce.example');

    await service.send(event('task_assigned'), [{ channel: 'email', address: 'ada@example.com' }]);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0].text).toContain('Open the task: https://mediforce.example/acme/tasks/task-1');
  });

  it('adds no task link to an agent_escalation email', async () => {
    const sendEmail = vi.fn<SendEmailFn>().mockResolvedValue({ messageId: 'msg-1' });
    const service = new EmailNotificationService(sendEmail, async () => 'https://mediforce.example');

    await service.send(event('agent_escalation'), [{ channel: 'email', address: 'ada@example.com' }]);

    expect(sendEmail.mock.calls[0]?.[0].text).not.toContain('Open the task');
  });
});
