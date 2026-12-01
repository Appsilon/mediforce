import { timingSafeEqual } from 'node:crypto';
import { signWebhookBody } from '../services/webhook-events';

/**
 * A receiver's check of `Mediforce-Signature` (ADR-0033 §7), in the documented
 * algorithm: recompute the HMAC over `"<t>.<raw body>"`, compare in constant
 * time, and refuse a timestamp more than `toleranceSeconds` from now (a
 * replayed request). The platform never verifies its own signatures; tests
 * use this to check what a receiver would.
 */
export function verifyWebhookSignature(input: {
  secret: string;
  header: string;
  body: string;
  now: Date;
  toleranceSeconds?: number;
}): boolean {
  const parts = new Map(
    input.header.split(',').map((part) => {
      const separator = part.indexOf('=');
      return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()] as const;
    }),
  );
  const timestamp = Number(parts.get('t'));
  const signature = parts.get('v1');
  if (Number.isInteger(timestamp) === false || signature === undefined) return false;
  const tolerance = input.toleranceSeconds ?? 300;
  if (Math.abs(input.now.getTime() / 1000 - timestamp) > tolerance) return false;
  const expected = Buffer.from(signWebhookBody(input.secret, timestamp, input.body).split('v1=')[1] ?? '', 'hex');
  const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
