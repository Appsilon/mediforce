/**
 * Per-user, Mediforce-side profile fields (`user_profiles`).
 *
 * Distinct from `UserDirectoryService`, which surfaces identity metadata from
 * `auth_users` (email, lastSignInTime). `UserProfileRepository` owns the
 * mutable application-level fields written by the Mediforce app itself — `mustChangePassword` and `deploymentAdmin` today;
 * future profile fields (preferences, default workspace, etc.) hang here too.
 */
export interface UserProfile {
  readonly mustChangePassword: boolean;
  /**
   * Deployment admin (ADR-0036): may act on what every workspace shares — the
   * Docker daemon and the email provider status. Keyed on the uid, never on an
   * email, so signing up with an address cannot claim it.
   */
  readonly deploymentAdmin: boolean;
}

export interface UserProfileRepository {
  /**
   * Return the user's profile, or `null` when no `users/{uid}` doc exists yet.
   * Callers MUST default missing fields explicitly — this repository does not
   * synthesize a default profile for an absent doc.
   */
  getProfile(uid: string): Promise<UserProfile | null>;

  /**
   * Set `users/{uid}.mustChangePassword` via merge-write. Creates the doc if
   * it does not exist.
   */
  setMustChangePassword(uid: string, value: boolean): Promise<void>;

  /** Set the deployment-admin flag. Creates the profile row if it does not exist. */
  setDeploymentAdmin(uid: string, value: boolean): Promise<void>;

  /**
   * Every uid flagged deployment admin. A handful by design — the operators of
   * one deployment — so it is not paginated.
   */
  listDeploymentAdminUids(): Promise<string[]>;
}
