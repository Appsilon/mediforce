import { z } from 'zod';

/**
 * Deployment admins (ADR-0036): the users who may act on what every workspace
 * shares — the Docker daemon, the email provider status. Granted and revoked
 * by the system API key only; listed to any signed-in user, so a refusal can
 * say whom to ask.
 */

export const DeploymentAdminSchema = z.object({
  displayName: z.string().nullable(),
  email: z.string().nullable(),
});

export const ListDeploymentAdminsInputSchema = z.object({});

export const ListDeploymentAdminsOutputSchema = z.object({
  admins: z.array(DeploymentAdminSchema),
});

export const SetDeploymentAdminInputSchema = z.object({
  email: z.string().trim().email(),
  deploymentAdmin: z.boolean(),
});

/** The body of a grant or revoke — which one is the HTTP method. */
export const DeploymentAdminEmailBodySchema = SetDeploymentAdminInputSchema.pick({ email: true });

export const SetDeploymentAdminOutputSchema = z.object({
  user: z.object({
    uid: z.string(),
    email: z.string(),
    deploymentAdmin: z.boolean(),
  }),
});

export type DeploymentAdmin = z.infer<typeof DeploymentAdminSchema>;
export type ListDeploymentAdminsInput = z.infer<typeof ListDeploymentAdminsInputSchema>;
export type ListDeploymentAdminsOutput = z.infer<typeof ListDeploymentAdminsOutputSchema>;
export type SetDeploymentAdminInput = z.infer<typeof SetDeploymentAdminInputSchema>;
export type DeploymentAdminEmailBody = z.infer<typeof DeploymentAdminEmailBodySchema>;
export type SetDeploymentAdminOutput = z.infer<typeof SetDeploymentAdminOutputSchema>;

export const GRANT_DEPLOYMENT_ADMIN_COMMAND = 'mediforce system deployment-admin grant <email>';

const DEPLOYMENT_ADMIN_REFUSAL_MARKER = ' needs a deployment admin: ';

/**
 * "`need` needs a deployment admin: <who>." — the one sentence every
 * deployment-admin refusal and UI note opens with, so the API's 403, the CLI
 * and the page that replaced a dead link all say the same thing.
 */
export function deploymentAdminNote(need: string, admins: readonly DeploymentAdmin[]): string {
  const named = admins.map((admin) => {
    if (admin.displayName !== null && admin.email !== null) return `${admin.displayName} (${admin.email})`;
    return admin.displayName ?? admin.email ?? 'an unnamed user';
  });
  const who = named.length > 0
    ? named.join(', ')
    : `none yet — whoever runs this deployment grants one with \`${GRANT_DEPLOYMENT_ADMIN_COMMAND}\``;
  return `${need}${DEPLOYMENT_ADMIN_REFUSAL_MARKER}${who}.`;
}

/** Whether an error message is a `deploymentAdminNote` refusal — it already says what to do. */
export function isDeploymentAdminRefusal(message: string): boolean {
  return message.includes(DEPLOYMENT_ADMIN_REFUSAL_MARKER);
}

/** What a workspace admin can still do about their own images without one. */
export const REMOVE_OWN_IMAGES_HINT =
  "To remove your workspace's own images, delete the catalog entry with images.";
