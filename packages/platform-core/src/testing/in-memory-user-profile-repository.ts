import type { UserProfile, UserProfileRepository } from '../interfaces/user-profile-repository';

const EMPTY_PROFILE: UserProfile = { mustChangePassword: false, deploymentAdmin: false };

export class InMemoryUserProfileRepository implements UserProfileRepository {
  private readonly profiles = new Map<string, UserProfile>();

  async getProfile(uid: string): Promise<UserProfile | null> {
    return this.profiles.get(uid) ?? null;
  }

  async setMustChangePassword(uid: string, value: boolean): Promise<void> {
    const current = this.profiles.get(uid) ?? EMPTY_PROFILE;
    this.profiles.set(uid, { ...current, mustChangePassword: value });
  }

  async setDeploymentAdmin(uid: string, value: boolean): Promise<void> {
    const current = this.profiles.get(uid) ?? EMPTY_PROFILE;
    this.profiles.set(uid, { ...current, deploymentAdmin: value });
  }

  async listDeploymentAdminUids(): Promise<string[]> {
    return [...this.profiles.entries()]
      .filter(([, profile]) => profile.deploymentAdmin === true)
      .map(([uid]) => uid)
      .sort();
  }
}
