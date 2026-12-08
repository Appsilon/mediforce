import type { NextRequest } from 'next/server';
import { createRouteAdapter } from '@/lib/route-adapter';
import { listDeploymentAdmins, setDeploymentAdmin } from '@mediforce/platform-api/handlers';
import {
  ListDeploymentAdminsInputSchema,
  SetDeploymentAdminInputSchema,
} from '@mediforce/platform-api/contract';

/**
 * /api/system/deployment-admins (ADR-0036)
 *
 * GET — the deployment admins' names and emails, to any signed-in caller.
 * POST / DELETE `{ email }` — grant / revoke; the system API key only.
 */
export const GET = createRouteAdapter(ListDeploymentAdminsInputSchema, () => ({}), listDeploymentAdmins);

function emailBody(deploymentAdmin: boolean) {
  return async (req: NextRequest) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return { email: body.email, deploymentAdmin };
  };
}

export const POST = createRouteAdapter(SetDeploymentAdminInputSchema, emailBody(true), setDeploymentAdmin);
export const DELETE = createRouteAdapter(SetDeploymentAdminInputSchema, emailBody(false), setDeploymentAdmin);
