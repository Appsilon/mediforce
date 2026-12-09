import { describe, it, expect } from 'vitest';
import { readReleaseInfo } from '../release-info';

describe('readReleaseInfo', () => {
  it('returns the release version and git SHA a production container runs with', () => {
    const info = readReleaseInfo({ MEDIFORCE_VERSION: '1.5.0', MEDIFORCE_GIT_SHA: 'cf77f66' });
    expect(info).toEqual({ version: '1.5.0', gitSha: 'cf77f66', gitBranch: null });
  });

  it('has no release version on staging, where it is empty, or on a server bootstrapped from main', () => {
    expect(readReleaseInfo({ MEDIFORCE_VERSION: '', MEDIFORCE_GIT_SHA: 'cf77f66' }).version).toBeNull();
    expect(readReleaseInfo({ MEDIFORCE_VERSION: 'latest' }).version).toBeNull();
  });


  it('carries the branch `pnpm dev` sets', () => {
    const info = readReleaseInfo({ MEDIFORCE_GIT_SHA: 'cf77f66', MEDIFORCE_GIT_BRANCH: 'main' });
    expect(info).toEqual({ version: null, gitSha: 'cf77f66', gitBranch: 'main' });
  });
});
