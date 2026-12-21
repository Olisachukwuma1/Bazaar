/**
 * Network configuration (#288).
 *
 * Canonical presets for testnet, futurenet and mainnet. The build-time
 * `networkConfig` singleton is derived from VITE_STELLAR_NETWORK. At runtime
 * the user can switch presets via the Settings → Network tab; the chosen
 * config is persisted to localStorage under `stellar-network-preset` and
 * picked up by StellarProvider on mount.
 */
import { Networks } from '@stellar/stellar-sdk';

export type StellarNetwork = 'testnet' | 'futurenet' | 'mainnet';

export interface NetworkConfig {
  network: StellarNetwork;
  /** Human-readable display name, e.g. "Testnet". */
  label: string;
  rpcUrl: string;
  networkPassphrase: string;
  usdcContractId: string;
}

export interface NetworkPreset extends NetworkConfig {
  /** Whether to show the mainnet-switch warning dialog. */
  isMainnet: boolean;
}

export const NETWORK_PRESETS: Record<StellarNetwork, NetworkPreset> = {
  testnet: {
    network: 'testnet',
    label: 'Testnet',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    networkPassphrase: Networks.TESTNET,
    usdcContractId: 'CBIELSO6KZLFBUSGZ47QRYCYMHK4D2H5IMKBORJGUJVAVKZOQK4D7IAJ',
    isMainnet: false,
  },
  futurenet: {
    network: 'futurenet',
    label: 'Futurenet',
    rpcUrl: 'https://rpc-futurenet.stellar.org',
    networkPassphrase: Networks.FUTURENET,
    // USDC is not deployed on Futurenet; use a placeholder so the type is satisfied.
    // Transactions involving USDC will fail until a real contract ID is configured.
    usdcContractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    isMainnet: false,
  },
  mainnet: {
    network: 'mainnet',
    label: 'Mainnet',
    rpcUrl: 'https://soroban-mainnet.stellar.org',
    networkPassphrase: Networks.PUBLIC,
    usdcContractId: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
    isMainnet: true,
  },
};

// ---------------------------------------------------------------------------
// Runtime preset storage (localStorage)
// ---------------------------------------------------------------------------

const PRESET_KEY = 'stellar-network-preset';

/** Persist the user's chosen preset so StellarProvider picks it up on mount. */
export function saveNetworkPreset(network: StellarNetwork): void {
  localStorage.setItem(PRESET_KEY, network);
}

/** Read back the persisted preset, or null if none. */
export function loadNetworkPreset(): StellarNetwork | null {
  const raw = localStorage.getItem(PRESET_KEY);
  if (raw && raw in NETWORK_PRESETS) return raw as StellarNetwork;
  return null;
}

/** Clear the persisted preset (falls back to build-time default). */
export function clearNetworkPreset(): void {
  localStorage.removeItem(PRESET_KEY);
}

// ---------------------------------------------------------------------------
// Build-time singleton (unchanged API)
// ---------------------------------------------------------------------------

function assertMatch(label: string, expected: string, actual: string | undefined) {
  if (actual && actual !== expected) {
    throw new Error(
      `${label} (${actual}) does not match selected network (expected ${expected}). ` +
        'Clear overrides or fix VITE_STELLAR_NETWORK.',
    );
  }
}

/** Resolve network from VITE_STELLAR_NETWORK with optional explicit overrides. */
export function loadNetworkConfig(): NetworkConfig {
  const raw = (import.meta.env.VITE_STELLAR_NETWORK ?? 'testnet').toLowerCase();
  const network: StellarNetwork =
    raw === 'mainnet' ? 'mainnet' : raw === 'futurenet' ? 'futurenet' : 'testnet';
  const base = NETWORK_PRESETS[network];
  assertMatch('VITE_RPC_URL', base.rpcUrl, import.meta.env.VITE_RPC_URL);
  assertMatch('VITE_NETWORK_PASSPHRASE', base.networkPassphrase, import.meta.env.VITE_NETWORK_PASSPHRASE);
  assertMatch('VITE_USDC_CONTRACT_ID', base.usdcContractId, import.meta.env.VITE_USDC_CONTRACT_ID);
  return {
    network,
    label: base.label,
    rpcUrl: import.meta.env.VITE_RPC_URL ?? base.rpcUrl,
    networkPassphrase: import.meta.env.VITE_NETWORK_PASSPHRASE ?? base.networkPassphrase,
    usdcContractId: import.meta.env.VITE_USDC_CONTRACT_ID ?? base.usdcContractId,
  };
}

export const networkConfig = loadNetworkConfig();
