import { z } from 'zod';

export const ResourceShareKindSchema = z.enum(['skill', 'agent']);
export type ResourceShareKind = z.infer<typeof ResourceShareKindSchema>;

export const ResourceShareSchema = z.object({
  resourceKind: ResourceShareKindSchema,
  ownerNamespace: z.string().min(1),
  resourceId: z.string().min(1),
  targetNamespace: z.string().min(1),
  grantedBy: z.string().min(1),
  grantedAt: z.string(),
});
export type ResourceShare = z.infer<typeof ResourceShareSchema>;
