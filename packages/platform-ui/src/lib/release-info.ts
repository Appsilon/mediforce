// The version, SHA and branch the sidebar footer shows. Read on the server at
// request time from the container environment, never inlined into a client
// bundle: CI images carry `__NEXT_PUBLIC_*__` placeholders the entrypoint
// replaces at start, after the static chunks were content-hashed, so an
// inlined value keeps the previous release's chunk URL and stays cached. The
// names carry no NEXT_PUBLIC_ prefix so Next can never inline them.
export interface ReleaseInfo {
  version: string | null;
  gitSha: string | null;
  gitBranch: string | null;
}

function present(value: string | undefined): string | null {
  if (value === undefined || value === '') return null;
  return value;
}

// MEDIFORCE_VERSION via docker-compose.prod.yml: a release on production,
// `latest` on a server bootstrapped from main, empty on staging.
export function readReleaseInfo(env: Record<string, string | undefined>): ReleaseInfo {
  const version = present(env.MEDIFORCE_VERSION);
  return {
    version: version === 'latest' ? null : version,
    gitSha: present(env.MEDIFORCE_GIT_SHA),
    gitBranch: present(env.MEDIFORCE_GIT_BRANCH),
  };
}
