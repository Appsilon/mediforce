// Fire-and-forget; idempotent at transport layer.
export interface RunKicker {
  kick(instanceId: string, opts?: { readonly triggeredBy?: string }): Promise<void>;
}

export interface KickRecord {
  readonly instanceId: string;
  readonly triggeredBy: string | undefined;
}

export interface NoopRunKicker extends RunKicker {
  readonly kicks: ReadonlyArray<KickRecord>;
}

export function noopRunKicker(): NoopRunKicker {
  const kicks: KickRecord[] = [];
  return {
    get kicks() {
      return kicks;
    },
    async kick(instanceId, opts) {
      kicks.push({ instanceId, triggeredBy: opts?.triggeredBy });
    },
  };
}

export interface HttpSelfFetchRunKickerConfig {
  readonly baseUrl: () => string;
  /** Where this process reaches itself when `baseUrl` only works from outside,
   *  as on Kubernetes behind an external load balancer. Defaults to
   *  `INTERNAL_APP_URL`; unset, empty or malformed falls back to `baseUrl`. */
  readonly internalUrl?: () => string | undefined;
  readonly apiKey: () => string;
  readonly fetch?: typeof fetch;
}

function selfOrigin(config: HttpSelfFetchRunKickerConfig): string {
  const internalUrl = config.internalUrl === undefined ? process.env.INTERNAL_APP_URL : config.internalUrl();
  if (internalUrl === undefined || URL.canParse(internalUrl) === false) return config.baseUrl();
  return new URL(internalUrl).origin;
}

// Getters so env reads happen at call time, not module-load time.
export function createHttpSelfFetchRunKicker(
  config: HttpSelfFetchRunKickerConfig,
): RunKicker {
  return {
    async kick(instanceId, opts) {
      const fetchImpl = config.fetch ?? globalThis.fetch;
      const url = `${selfOrigin(config)}/api/processes/${encodeURIComponent(instanceId)}/run`;
      try {
        await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': config.apiKey(),
          },
          body: JSON.stringify({ triggeredBy: opts?.triggeredBy ?? 'api-user' }),
        });
      } catch {
        // fire-and-forget
      }
    },
  };
}
