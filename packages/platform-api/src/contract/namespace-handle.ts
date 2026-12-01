import { z } from 'zod';

/** A workspace handle as a route or body field names it: lowercase letters, digits and hyphens. */
export const NamespaceHandleSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9-]+$/, 'namespaceHandle must be lowercase alphanumeric with hyphens only');
