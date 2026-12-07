import { asc, eq, sql } from 'drizzle-orm';
import type { UserProfile, UserProfileRepository } from '@mediforce/platform-core';
import type { Database } from '../client';
import { userProfiles } from '../schema/user-profile';

/**
 * Postgres-backed UserProfileRepository (ADR-0001 final cutover, #534).
 * Replaces the Firestore `users/{uid}` doc — the last live Firestore data.
 *
 * Minimal surface: `mustChangePassword` and `deploymentAdmin` (ADR-0036). Both
 * setters upsert, so a fresh invite or grant creates the row and a repeat
 * updates it in place.
 */
export class PostgresUserProfileRepository implements UserProfileRepository {
  constructor(private readonly db: Database) {}

  async getProfile(uid: string): Promise<UserProfile | null> {
    const rows = await this.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.uid, uid))
      .limit(1);
    const row = rows[0];
    return row
      ? { mustChangePassword: row.mustChangePassword, deploymentAdmin: row.deploymentAdmin }
      : null;
  }

  async setMustChangePassword(uid: string, value: boolean): Promise<void> {
    await this.db
      .insert(userProfiles)
      .values({ uid, mustChangePassword: value })
      .onConflictDoUpdate({
        target: userProfiles.uid,
        set: { mustChangePassword: value, updatedAt: sql`now()` },
      });
  }

  async setDeploymentAdmin(uid: string, value: boolean): Promise<void> {
    await this.db
      .insert(userProfiles)
      .values({ uid, deploymentAdmin: value })
      .onConflictDoUpdate({
        target: userProfiles.uid,
        set: { deploymentAdmin: value, updatedAt: sql`now()` },
      });
  }

  async listDeploymentAdminUids(): Promise<string[]> {
    const rows = await this.db
      .select({ uid: userProfiles.uid })
      .from(userProfiles)
      .where(eq(userProfiles.deploymentAdmin, true))
      .orderBy(asc(userProfiles.uid));
    return rows.map((row) => row.uid);
  }
}
