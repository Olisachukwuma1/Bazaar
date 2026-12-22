import { z } from 'zod';

import testnetDeployment from '../../../deployments/testnet.json';
import futurenetDeployment from '../../../deployments/futurenet.json';
import mainnetDeployment from '../../../deployments/mainnet.json';

/**
 * Build-time environment configuration.
 *
 * Parses and validates the VITE_* variables the app needs to talk to Soroban.
 * Used as the default contract config when no `stellar-contract-config` entry
 * exists in localStorage (see contexts/StellarContext.tsx).
 *
 * Network-derived defaults (contract id, wasm hash, deploy ledger) are read
 * from the committed deployment registry at `deployments/<network>.json`.
 * Explicit VITE_* env vars always take precedence over registry values.
 *
 * Validation is fail-fast: `loadEnvConfig()` throws an `EnvConfigError` with a
 * readable message listing every invalid/missing variable.
 */

/** Shape of a committed `deployments/<network>.json` registry entry. */
export interface DeploymentRegistryEntry {
  network: string;
  contractId: string;
  wasmHash: string;
  deployLedger: number;
}

/** Supported networks in the deployment registry. */
export type DeploymentNetwork = 'testnet' | 'futurenet' | 'mainnet';

/** Static map of network -> committed deployment registry entry. */
export const DEPLOYMENT_REGISTRY: Record<DeploymentNetwork, DeploymentRegistryEntry> = {
  testnet: testnetDeployment as DeploymentRegistryEntry,
  futurenet: futurenetDeployment as DeploymentRegistryEntry,
  mainnet: mainnetDeployment as DeploymentRegistryEntry,
};

/** Default network used when VITE_STELLAR_NETWORK is unset or unrecognized. */
export const DEFAULT_DEPLOYMENT_NETWORK: DeploymentNetwork = 'testnet';

/** Resolve the registry entry for a network name, falling back to the default. */
export function getDeploymentRegistryEntry(
  network: unknown = import.meta.env?.VITE_STELLAR_NETWORK,
): DeploymentRegistryEntry {
  const key = typeof network === 'string' ? network.trim().toLowerCase() : '';
  if (key === 'testnet' || key === 'futurenet' || key === 'mainnet') {
    return DEPLOYMENT_REGISTRY[key];
  }
  return DEPLOYMENT_REGISTRY[DEFAULT_DEPLOYMENT_NETWORK];
}

/** Treat unset / empty-string env values as absent so registry defaults apply. */
function withRegistryDefaults(raw: Record<string, unknown>): Record<string, unknown> {
  const entry = getDeploymentRegistryEntry(raw.VITE_STELLAR_NETWORK);
  const isEmpty = (value: unknown) =>
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

  return {
    ...raw,
    ...(isEmpty(raw.VITE_CONTRACT_ID) ? { VITE_CONTRACT_ID: entry.contractId } : {}),
  };
}

const contractId = z
  .string()
  .trim()
  .regex(/^C[A-Z2-7]{55}$/, 'must be a Soroban contract ID (C…, 56 chars, base32)');

const rpcUrl = z
  .string()
  .trim()
  .url('must be a valid URL')
  .refine((value) => /^https?:\/\//.test(value), 'must use http(s)');

const networkPassphrase = z.string().trim().min(1, 'must not be empty');

const httpUrl = z
  .string()
  .trim()
  .url('must be a valid URL')
  .refine((value) => /^https?:\/\//.test(value), 'must use http(s)');

/** Optional http(s) URL: empty string / undefined are allowed and normalized to undefined. */
const optionalHttpUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  httpUrl.optional(),
);

/** Optional email address: empty string / undefined are allowed and normalized to undefined. */
const optionalEmail = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().email('must be a valid email address').optional(),
);

/** Default ordered IPFS gateway list used when VITE_IPFS_GATEWAYS is unset. */
export const DEFAULT_IPFS_GATEWAYS = [
  'https://ipfs.io/ipfs/',
  'https://dweb.link/ipfs/',
  'https://cloudflare-ipfs.com/ipfs/',
] as const;

/** Default per-gateway request timeout (ms) used when VITE_IPFS_GATEWAY_TIMEOUT_MS is unset. */
export const DEFAULT_IPFS_GATEWAY_TIMEOUT_MS = 10_000;

/** Default maximum deliverable upload size (bytes) used when VITE_IPFS_MAX_UPLOAD_BYTES is unset. */
export const DEFAULT_IPFS_MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Default allowed deliverable MIME types used when VITE_IPFS_ALLOWED_TYPES is unset. */
export const DEFAULT_IPFS_ALLOWED_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/zip',
  'text/plain',
  'text/markdown',
  'video/mp4',
] as const;

/** Optional comma-separated list of http(s) gateway base URLs. */
const optionalGatewayList = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  },
  z
    .string()
    .transform((value) => value.split(',').map((part) => part.trim()).filter(Boolean))
    .pipe(
      z
        .array(
          httpUrl.refine(
            (url) => /\/ipfs\/?$/.test(url) || /^https?:\/\/[^/]+$/.test(url),
            'must be a gateway base URL (e.g. https://ipfs.io/ipfs/)',
          ),
        )
        .min(1, 'must contain at least one gateway URL'),
    )
    .optional(),
);

/** Optional positive integer (ms) with empty string normalized to undefined. */
const optionalPositiveInt = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') return undefined;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : value;
    }
    return value;
  },
  z.number().int('must be an integer').positive('must be greater than 0').optional(),
);

/** Optional comma-separated list of MIME types (e.g. "image/png,application/pdf"). */
const optionalMimeList = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  },
  z
    .string()
    .transform((value) => value.split(',').map((part) => part.trim().toLowerCase()).filter(Boolean))
    .pipe(
      z
        .array(z.string().regex(/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/, 'must be a valid MIME type'))
        .min(1, 'must contain at least one MIME type'),
    )
    .optional(),
);

export const envSchema = z.object({
  VITE_CONTRACT_ID: contractId,
  VITE_RPC_URL: rpcUrl,
  VITE_NETWORK_PASSPHRASE: networkPassphrase,
  VITE_USDC_CONTRACT_ID: contractId,
  VITE_STELLAR_NETWORK: z.string().trim().optional(),
  VITE_REPORT_ABUSE_ENDPOINT: optionalHttpUrl,
  VITE_REPORT_ABUSE_EMAIL: optionalEmail,
  VITE_SITE_URL: optionalHttpUrl,
  VITE_IPFS_GATEWAYS: optionalGatewayList,
  VITE_IPFS_GATEWAY_TIMEOUT_MS: optionalPositiveInt,
  VITE_IPFS_MAX_UPLOAD_BYTES: optionalPositiveInt,
  VITE_IPFS_ALLOWED_TYPES: optionalMimeList,
});

export type EnvConfig = z.infer<typeof envSchema>;

export class EnvConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((issue) => `  • ${issue}`).join('\n')}\n` +
        'Fix the VITE_* variables in your .env file (see .env.example) and reload.',
    );
    this.name = 'EnvConfigError';
    this.issues = issues;
  }
}

/** Parse a raw env bag (defaults to `import.meta.env`). Throws `EnvConfigError`. */
export function parseEnvConfig(raw: Record<string, unknown> = import.meta.env): EnvConfig {
  const result = envSchema.safeParse(withRegistryDefaults(raw));
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const key = issue.path.join('.') || '(root)';
      return `${key}: ${issue.message}`;
    });
    throw new EnvConfigError(issues);
  }
  return result.data;
}

let cached: EnvConfig | null = null;

/** Lazily parsed, cached env config. Throws `EnvConfigError` when invalid. */
export function loadEnvConfig(): EnvConfig {
  if (!cached) cached = parseEnvConfig();
  return cached;
}

/**
 * Deployment registry entry for the active network (from VITE_STELLAR_NETWORK,
 * falling back to the default network). Never throws.
 */
export function getDeploymentConfig(
  raw: Record<string, unknown> = import.meta.env,
): DeploymentRegistryEntry {
  return getDeploymentRegistryEntry(raw.VITE_STELLAR_NETWORK);
}

/** Non-throwing variant for UI code that renders an error screen. */
export function tryLoadEnvConfig(): { config: EnvConfig | null; error: EnvConfigError | null } {
  try {
    return { config: loadEnvConfig(), error: null };
  } catch (error) {
    return {
      config: null,
      error:
        error instanceof EnvConfigError
          ? error
          : new EnvConfigError([error instanceof Error ? error.message : String(error)]),
    };
  }
}

export interface ReportAbuseConfig {
  /** HTTP(S) endpoint that accepts abuse reports, if configured. */
  endpoint?: string;
  /** Email address used for `mailto:` abuse reports, if configured. */
  email?: string;
  /** Ready-to-use `mailto:` target derived from `email`, if configured. */
  mailto?: string;
}

/**
 * Report-abuse delivery configuration.
 *
 * Reads the optional VITE_REPORT_ABUSE_* variables without throwing so that
 * existing builds (which do not define them) keep working. Never includes any
 * wallet or account data.
 */
export function getReportAbuseConfig(raw: Record<string, unknown> = import.meta.env): ReportAbuseConfig {
  const result = envSchema.pick({
    VITE_REPORT_ABUSE_ENDPOINT: true,
    VITE_REPORT_ABUSE_EMAIL: true,
  }).safeParse(raw);

  if (!result.success) return {};

  const endpoint = result.data.VITE_REPORT_ABUSE_ENDPOINT;
  const email = result.data.VITE_REPORT_ABUSE_EMAIL;

  return {
    ...(endpoint ? { endpoint } : {}),
    ...(email ? { email, mailto: `mailto:${email}` } : {}),
  };
}

/**
 * Site URL used to build absolute share/OG links.
 *
 * Falls back to the current origin when VITE_SITE_URL is unset or invalid,
 * and to an empty string in non-browser environments.
 */
export function getSiteUrl(raw: Record<string, unknown> = import.meta.env): string {
  const result = envSchema.pick({ VITE_SITE_URL: true }).safeParse(raw);
  if (result.success && result.data.VITE_SITE_URL) {
    return result.data.VITE_SITE_URL.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export interface IpfsConfig {
  /** Ordered list of gateway base URLs (each ending with `/ipfs/`). */
  gateways: string[];
  /** Per-gateway request timeout in milliseconds. */
  gatewayTimeoutMs: number;
  /** Maximum deliverable upload size in bytes. */
  maxUploadBytes: number;
  /** Allowed deliverable MIME types (lowercased). */
  allowedTypes: string[];
}

/**
 * IPFS gateway and deliverable-upload configuration.
 *
 * Reads the optional VITE_IPFS_* variables without throwing so that existing
 * builds (which do not define them) keep working. Invalid values fall back to
 * the documented defaults.
 */
export function getIpfsConfig(raw: Record<string, unknown> = import.meta.env): IpfsConfig {
  const result = envSchema
    .pick({
      VITE_IPFS_GATEWAYS: true,
      VITE_IPFS_GATEWAY_TIMEOUT_MS: true,
      VITE_IPFS_MAX_UPLOAD_BYTES: true,
      VITE_IPFS_ALLOWED_TYPES: true,
    })
    .safeParse(raw);

  const data = result.success ? result.data : {};

  const gateways = (data.VITE_IPFS_GATEWAYS ?? [...DEFAULT_IPFS_GATEWAYS]).map((url) =>
    url.endsWith('/') ? url : `${url}/`,
  );

  return {
    gateways,
    gatewayTimeoutMs: data.VITE_IPFS_GATEWAY_TIMEOUT_MS ?? DEFAULT_IPFS_GATEWAY_TIMEOUT_MS,
    maxUploadBytes: data.VITE_IPFS_MAX_UPLOAD_BYTES ?? DEFAULT_IPFS_MAX_UPLOAD_BYTES,
    allowedTypes: data.VITE_IPFS_ALLOWED_TYPES ?? [...DEFAULT_IPFS_ALLOWED_TYPES],
  };
}

/** Ordered IPFS gateway list, falling back to defaults when unset/invalid. */
export function getIpfsGateways(raw: Record<string, unknown> = import.meta.env): string[] {
  return getIpfsConfig(raw).gateways;
}

/** Per-gateway IPFS request timeout in milliseconds. */
export function getIpfsGatewayTimeoutMs(raw: Record<string, unknown> = import.meta.env): number {
  return getIpfsConfig(raw).gatewayTimeoutMs;
}

/** Deliverable upload limits (size in bytes and allowed MIME types). */
export function getUploadLimits(
  raw: Record<string, unknown> = import.meta.env,
): { maxUploadBytes: number; allowedTypes: string[] } {
  const { maxUploadBytes, allowedTypes } = getIpfsConfig(raw);
  return { maxUploadBytes, allowedTypes };
}
