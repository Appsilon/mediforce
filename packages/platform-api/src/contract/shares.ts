import { z } from 'zod';
import { ResourceShareSchema } from '@mediforce/platform-core';

export const ShareSkillInputSchema = z.object({
  namespace: z.string().min(1),
  id: z.string().min(1),
  targetNamespace: z.string().min(1),
}).strict();
export const ShareSkillOutputSchema = z.object({ share: ResourceShareSchema });

export const UnshareSkillInputSchema = ShareSkillInputSchema;
export const UnshareSkillOutputSchema = z.object({ success: z.literal(true) });

export const ListSkillSharesInputSchema = z.object({
  namespace: z.string().min(1),
  id: z.string().min(1),
}).strict();
export const ListSkillSharesOutputSchema = z.object({ shares: z.array(ResourceShareSchema) });

export const ShareAgentInputSchema = z.object({
  id: z.string().min(1),
  targetNamespace: z.string().min(1),
}).strict();
export const ShareAgentOutputSchema = z.object({ share: ResourceShareSchema });

export const UnshareAgentInputSchema = ShareAgentInputSchema;
export const UnshareAgentOutputSchema = z.object({ success: z.literal(true) });

export const ListAgentSharesInputSchema = z.object({ id: z.string().min(1) }).strict();
export const ListAgentSharesOutputSchema = z.object({ shares: z.array(ResourceShareSchema) });

export type ShareSkillInput = z.infer<typeof ShareSkillInputSchema>;
export type ShareSkillOutput = z.infer<typeof ShareSkillOutputSchema>;
export type UnshareSkillInput = z.infer<typeof UnshareSkillInputSchema>;
export type UnshareSkillOutput = z.infer<typeof UnshareSkillOutputSchema>;
export type ListSkillSharesInput = z.infer<typeof ListSkillSharesInputSchema>;
export type ListSkillSharesOutput = z.infer<typeof ListSkillSharesOutputSchema>;
export type ShareAgentInput = z.infer<typeof ShareAgentInputSchema>;
export type ShareAgentOutput = z.infer<typeof ShareAgentOutputSchema>;
export type UnshareAgentInput = z.infer<typeof UnshareAgentInputSchema>;
export type UnshareAgentOutput = z.infer<typeof UnshareAgentOutputSchema>;
export type ListAgentSharesInput = z.infer<typeof ListAgentSharesInputSchema>;
export type ListAgentSharesOutput = z.infer<typeof ListAgentSharesOutputSchema>;
