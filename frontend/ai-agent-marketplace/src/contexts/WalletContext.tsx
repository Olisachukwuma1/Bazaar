import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  StellarWalletsKit,
  WalletNetwork,
  FreighterModule,
  xBullModule,
  AlbedoModule,
  LobstrModule,
  allowAllModules,
} from '@creit.tech/stellar-wallets-kit';
import { Horizon } from '@stellar/stellar-sdk';
import { networkConfig } from '../config/network';

export type NetworkType = string;

// Circle USDC issuers — keep these as constants so they're easy to audit
const USDC_ISSUER_TESTNET = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const USDC_ISSUER_MAINNET = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

const getHorizonUrl = (network: string | null) =>
  network === 'PUBLIC'
    ? 'https://horizon.stellar.org'
    : 'https://horizon-testnet.stellar.org';

// ---------------------------------------------------------------------------
// Compliance: sanctions screening & region restrictions
// ---------------------------------------------------------------------------
// The blocklist is configurable at build time via environment variables so it
// can be updated without a code change:
//   VITE_BLOCKED_ADDRESSES  comma-separated Stellar public keys (G...)
//   VITE_BLOCKED_REGIONS    comma-separated ISO 3166-1 alpha-2 region codes
//                           (e.g. "KP,IR,SY")
// Addresses are compared case-insensitively; regions are upper-cased.
// ---------------------------------------------------------------------------

const parseList = (raw: string | undefined | null): string[] =>
  (raw ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

const BLOCKED_ADDRESSES: string[] = parseList(
  import.meta.env?.VITE_BLOCKED_ADDRESSES,
).map((address) => address.toUpperCase());

const BLOCKED_REGIONS: string[] = parseList(
  import.meta.env?.VITE_BLOCKED_REGIONS,
).map((region) => region.toUpperCase());

/** Returns true when the given Stellar address is on the compliance blocklist. */
export const isAddressBlocked = (address: string | null | undefined): boolean => {
  if (!address) return false;
  return BLOCKED_ADDRESSES.includes(address.trim().toUpperCase());
};

/** Returns true when the given region code is restricted. */
export const isRegionBlocked = (region: string | null | undefined): boolean => {
  if (!region) return false;
  return BLOCKED_REGIONS.includes(region.trim().toUpperCase());
};

/** The configured blocklists, exposed for UI display / debugging. */
export const getComplianceLists = () => ({
  blockedAddresses: [...BLOCKED_ADDRESSES],
  blockedRegions: [...BLOCKED_REGIONS],
});

/** #157: Block signing when the wallet passphrase disagrees with the app build. */
export class WalletNetworkMismatchError extends Error {
  constructor(public readonly expected: string, public readonly actual: string) {
    super(`Switch your wallet to ${expected.includes('Public') ? 'Mainnet' : 'Testnet'} (app expects this network).`);
    this.name = 'WalletNetworkMismatchError';
  }
}

/** Friendly name for a Stellar network passphrase; falls back to the raw value. */
export const networkLabelForPassphrase = (passphrase: string): string => {
  if (passphrase.includes('Public Global')) return 'Mainnet';
  if (passphrase.includes('Test SDF')) return 'Testnet';
  return passphrase;
};

/** Describes a wallet whose network differs from the one this build targets. */
export interface NetworkMismatch {
  expected: string;
  actual: string;
  expectedLabel: string;
  actualLabel: string;
}

// ---------------------------------------------------------------------------
// Stellar Wallets Kit setup (Freighter, xBull, Albedo, Lobstr)
// ---------------------------------------------------------------------------
// All wallet interactions go through the kit so every provider's signing path
// is exercised uniformly. The kit is configured with the app's network
// passphrase; individual modules handle their own network switching.

const WALLET_PROVIDER_STORAGE_KEY = 'wallet-provider';

export interface WalletOption {
  id: string;
  name: string;
  icon: string;
  isAvailable: boolean;
}

const WALLET_MODULES = [
  { id: 'freighter', name: 'Freighter', icon: '/wallets/freighter.svg', module: new FreighterModule() },
  { id: 'xbull', name: 'xBull', icon: '/wallets/xbull.svg', module: new xBullModule() },
  { id: 'albedo', name: 'Albedo', icon: '/wallets/albedo.svg', module: new AlbedoModule() },
  { id: 'lobstr', name: 'Lobstr', icon: '/wallets/lobstr.svg', module: new LobstrModule() },
] as const;

const kit = new StellarWalletsKit({
  network: networkConfig.networkPassphrase as WalletNetwork,
  modules: allowAllModules(),
});

const getWalletOptionList = (): WalletOption[] =>
  WALLET_MODULES.map(({ id, name, icon, module }) => ({
    id,
    name,
    icon,
    isAvailable: typeof module.isAvailable === 'function' ? Boolean(module.isAvailable()) : true,
  }));

const getStoredWalletId = (): string | null => {
  try {
    return localStorage.getItem(WALLET_PROVIDER_STORAGE_KEY);
  } catch {
    return null;
  }
};

const storeWalletId = (id: string | null) => {
  try {
    if (id) localStorage.setItem(WALLET_PROVIDER_STORAGE_KEY, id);
    else localStorage.removeItem(WALLET_PROVIDER_STORAGE_KEY);
  } catch {
    // Storage unavailable (private mode); selection simply won't persist.
  }
};

const setKitWallet = (id: string) => {
  kit.setWallet(id);
};

const getKitAddress = async (): Promise<string | null> => {
  try {
    const { address } = await kit.getAddress();
    return address || null;
  } catch {
    return null;
  }
};

export async function assertWalletNetworkMatchesApp(expectedPassphrase?: string): Promise<void> {
  const expected = expectedPassphrase ?? networkConfig.networkPassphrase;
  try {
    const { networkPassphrase } = await kit.getNetwork();
    if (networkPassphrase && networkPassphrase !== expected) {
      throw new WalletNetworkMismatchError(expected, networkPassphrase);
    }
  } catch (err) {
    if (err instanceof WalletNetworkMismatchError) throw err;
    // Some providers don't expose network details; skip the check.
  }
}

// ---------------------------------------------------------------------------
// Terms of Service / Privacy Policy acceptance
// ---------------------------------------------------------------------------
// Bump TERMS_VERSION whenever the terms change so users are asked to accept
// them again on their next wallet connect. Acceptance is recorded per address
// in localStorage under `terms-accepted:<publicKey>`.
// ---------------------------------------------------------------------------

export const TERMS_VERSION = '2026-11-19';

const termsKey = (publicKey: string) => `terms-accepted:${publicKey}`;

const hasAcceptedTerms = (publicKey: string): boolean => {
  try {
    const saved = JSON.parse(localStorage.getItem(termsKey(publicKey)) ?? 'null');
    return saved?.version === TERMS_VERSION;
  } catch {
    return false;
  }
};

const recordTermsAcceptance = (publicKey: string) => {
  localStorage.setItem(
    termsKey(publicKey),
    JSON.stringify({ version: TERMS_VERSION, acceptedAt: new Date().toISOString() }),
  );
};

interface Balances {
  /** Native XLM balance as a decimal string, e.g. "9.9999900" */
  xlmBalance: string;
  /** USDC balance as a decimal string, or "0" when no trustline exists */
  usdcBalance: string;
}

/**
 * Fetch both the native XLM balance and the Circle USDC trustline balance
 * for a given account.  Returns "0" for whichever asset is absent rather
 * than throwing, so callers never need to guard against undefined.
 */
const fetchBalances = async (
  publicKey: string,
  network: string | null,
): Promise<Balances> => {
  try {
    const server = new Horizon.Server(getHorizonUrl(network));
    const account = await server.loadAccount(publicKey);

    const native = account.balances.find((b) => b.asset_type === 'native');
    const xlmBalance = native?.balance ?? '0';

    const usdcIssuer =
      network === 'PUBLIC' ? USDC_ISSUER_MAINNET : USDC_ISSUER_TESTNET;

    const usdc = account.balances.find(
      (b) =>
        b.asset_type === 'credit_alphanum4' &&
        b.asset_code === 'USDC' &&
        b.asset_issuer === usdcIssuer,
    );
    const usdcBalance = usdc?.balance ?? '0';

    return { xlmBalance, usdcBalance };
  } catch {
    return { xlmBalance: '0', usdcBalance: '0' };
  }
};

interface WalletState {
  publicKey: string | null;
  network: string | null;
  isConnected: boolean;
  isConnecting: boolean;
  /** Native XLM balance */
  xlmBalance: string;
  /** Circle USDC balance (zero when no trustline exists) */
  usdcBalance: string;
  isLoading: boolean;
  availableNetworks: string[];
  /** True when the connected wallet address is on the compliance blocklist */
  isBlocked: boolean;
  /** Human-readable reason when the wallet is blocked, otherwise null */
  blockedReason: string | null;
}

interface WalletContextType extends WalletState {
  connect: (network?: string) => Promise<void>;
  disconnect: () => void;
  signTransaction: (xdr: string, opts?: any) => Promise<string>;
  signAuthEntry: (xdr: string, address: string, networkPassphrase: string) => Promise<string>;
  switchNetwork: (network: string) => Promise<void>;
  refreshBalance: () => Promise<void>;
  isFreighterInstalled: boolean;
  /** All supported wallet providers and their availability */
  availableWallets: WalletOption[];
  /** Currently selected wallet provider id, or null when none chosen */
  selectedWalletId: string | null;
  /** Select a wallet provider (persisted across sessions) */
  selectWallet: (id: string) => void;
  /**
   * Non-null while the connected Freighter network differs from the runtime
   * expected passphrase (updated when the user switches network presets).
   * Mutations must be disabled while set.
   */
  networkMismatch: NetworkMismatch | null;
  /** Compliance helpers usable before posting or bidding */
  isAddressBlocked: (address: string | null | undefined) => boolean;
  isRegionBlocked: (region: string | null | undefined) => boolean;
  /**
   * Update the expected network passphrase used for mismatch detection (#288).
   * StellarProvider calls this after a successful preset switch so the banner
   * and signTransaction guard reflect the new network immediately.
   */
  setExpectedPassphrase: (passphrase: string) => void;
}

const WalletContext = createContext<WalletContextType | null>(null);

export const useWallet = () => {
  const context = useContext(WalletContext);
  if (!context) throw new Error('useWallet must be used within WalletProvider');
  return context;
};

const INITIAL_STATE: WalletState = {
  publicKey: null,
  network: 'TESTNET',
  isConnected: false,
  isConnecting: false,
  xlmBalance: '0',
  usdcBalance: '0',
  isLoading: false,
  availableNetworks: ['TESTNET', 'PUBLIC'],
  isBlocked: false,
  blockedReason: null,
};

/** How often to check whether the user switched accounts in the extension. */
const WALLET_POLL_INTERVAL_MS = 3000;

export const WalletProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<WalletState>(INITIAL_STATE);
  const queryClient = useQueryClient();
  const [availableWallets, setAvailableWallets] = useState<WalletOption[]>(() =>
    getWalletOptionList(),
  );
  const [selectedWalletId, setSelectedWalletId] = useState<string | null>(() =>
    getStoredWalletId(),
  );
  const [isFreighterInstalled, setIsFreighterInstalled] = useState(false);

  // Runtime expected passphrase — starts as the build-time value and is
  // updated via setExpectedPassphrase when the user switches network presets.
  const [expectedPassphrase, setExpectedPassphrase] = useState(
    networkConfig.networkPassphrase,
  );

  const selectWallet = useCallback((id: string) => {
    setSelectedWalletId(id);
    storeWalletId(id);
    try {
      setKitWallet(id);
    } catch (err) {
      console.warn('Failed to select wallet provider:', err);
    }
  }, []);

  const checkConnection = useCallback(async () => {
    try {
      const wallets = getWalletOptionList();
      setAvailableWallets(wallets);
      setIsFreighterInstalled(
        Boolean(wallets.find((w) => w.id === 'freighter')?.isAvailable),
      );

      const storedId = getStoredWalletId();
      if (!storedId) return;
      const option = wallets.find((w) => w.id === storedId);
      if (!option?.isAvailable) return;

      setKitWallet(storedId);
      const publicKey = await getKitAddress();
      if (publicKey) {
        const blocked = isAddressBlocked(publicKey);
        setState((prev) => ({
          ...prev,
          publicKey,
          isConnected: true,
          isBlocked: blocked,
          blockedReason: blocked
            ? 'This wallet address is restricted by compliance policy.'
            : null,
        }));
      }
    } catch (err) {
      console.warn('Wallet connection check error:', err);
    }
  }, []);

  useEffect(() => {
    checkConnection();
  }, [checkConnection]);

  /** Drop every cached query scoped to a previous account's public key. */
  const clearUserScopedQueries = useCallback(
    (publicKey: string) => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey.includes(publicKey),
      });
    },
    [queryClient],
  );

  // Watch for account switches in the Freighter extension (it has no reliable
  // push event across API versions, so poll while connected and re-check when
  // the tab regains focus). Cleaned up on unmount / disconnect.
  const currentKey = state.publicKey;
  const currentNetwork = state.network;
  const isConnectedNow = state.isConnected;
  const lastKeyRef = useRef<string | null>(null);
  lastKeyRef.current = currentKey;

  useEffect(() => {
    if (!isConnectedNow) return;
    let cancelled = false;
    let inFlight = false;

    const check = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await getKitAddress();
        const prev = lastKeyRef.current;
        if (cancelled || !next || !prev || next === prev) return;

        clearUserScopedQueries(prev);
        lastKeyRef.current = next;

        if (!hasAcceptedTerms(next)) {
          // New account hasn't accepted the terms: require an explicit reconnect.
          setState(INITIAL_STATE);
          return;
        }
        const blocked = isAddressBlocked(next);
        setState((p) => ({
          ...p,
          publicKey: next,
          xlmBalance: '0',
          usdcBalance: '0',
          isBlocked: blocked,
          blockedReason: blocked
            ? 'This wallet address is restricted by compliance policy.'
            : null,
        }));
        const balances = await fetchBalances(next, currentNetwork);
        if (!cancelled && lastKeyRef.current === next) {
          setState((p) => ({ ...p, ...balances }));
        }
      } catch {
        // Wallet locked or unavailable; try again on the next tick.
      } finally {
        inFlight = false;
      }
    };

    const id = window.setInterval(check, WALLET_POLL_INTERVAL_MS);
    window.addEventListener('focus', check);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener('focus', check);
    };
  }, [isConnectedNow, currentNetwork, clearUserScopedQueries]);

  // Track which network Freighter is on so a mismatch with the app build is
  // shown up front instead of surfacing as an opaque signing failure. Freighter
  // has no reliable push event, so poll while connected and on window focus.
  const [walletPassphrase, setWalletPassphrase] = useState<string | null>(null);

  useEffect(() => {
    if (!isConnectedNow) {
      setWalletPassphrase(null);
      return;
    }
    let cancelled = false;

    const check = async () => {
      try {
        const details = await kit.getNetwork();
        if (!cancelled) setWalletPassphrase(details?.networkPassphrase || null);
      } catch {
        // Wallet locked or unavailable; keep the last known value and retry.
      }
    };

    check();
    const id = window.setInterval(check, WALLET_POLL_INTERVAL_MS);
    window.addEventListener('focus', check);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener('focus', check);
    };
  }, [isConnectedNow]);

  const networkMismatch: NetworkMismatch | null =
    isConnectedNow && walletPassphrase && walletPassphrase !== expectedPassphrase
      ? {
          expected: expectedPassphrase,
          actual: walletPassphrase,
          expectedLabel: networkLabelForPassphrase(expectedPassphrase),
          actualLabel: networkLabelForPassphrase(walletPassphrase),
        }
      : null;

  const connect = async (network?: string) => {
    setState((prev) => ({ ...prev, isConnecting: true }));
    try {
      if (network) {
        setState((prev) => ({ ...prev, network }));
      }
      if (selectedWalletId) {
        setKitWallet(selectedWalletId);
      }
      const publicKey = await getKitAddress();
      if (!publicKey) {
        setState((prev) => ({ ...prev, isConnecting: false }));
        return;
      }
      if (!hasAcceptedTerms(publicKey)) {
        const accepted = window.confirm(
          'By connecting your wallet you agree to the AgentMarket Terms of Service ' +
          '(including the fee schedule) and Privacy Policy, available at /terms and /privacy.\n\n' +
          'Platform fee: 1% of the accepted bid. Dispute fee: 2% of escrow. ' +
          'Stellar network fees apply to every transaction.\n\nDo you accept?',
        );
        if (!accepted) {
          setState((prev) => ({ ...prev, isConnecting: false }));
          return;
        }
        recordTermsAcceptance(publicKey);
      }
      const { xlmBalance, usdcBalance } = await fetchBalances(publicKey, state.network);
      const blocked = isAddressBlocked(publicKey);
      setState((prev) => ({
        ...prev,
        publicKey,
        xlmBalance,
        usdcBalance,
        isConnected: true,
        isConnecting: false,
        isBlocked: blocked,
        blockedReason: blocked
          ? 'This wallet address is restricted by compliance policy.'
          : null,
      }));
    } catch (err) {
      console.error('Failed to connect wallet:', err);
      setState((prev) => ({ ...prev, isConnecting: false }));
    }
  };

  const disconnect = () => {
    try {
      kit.disconnect();
    } catch {
      // Provider may not support programmatic disconnect; ignore.
    }
    setState(INITIAL_STATE);
  };

  const signTransaction = async (xdr: string, opts?: any): Promise<string> => {
    await assertWalletNetworkMatchesApp(expectedPassphrase);
    const result = await kit.signTransaction(xdr, {
      networkPassphrase: expectedPassphrase,
      address: state.publicKey ?? undefined,
      ...opts,
    });
    return result.signedTxXdr;
  };

  const signAuthEntry = async (
    xdr: string,
    address: string,
    networkPassphrase: string,
  ): Promise<string> => {
    const result = await kit.signAuthEntry(xdr, {
      address,
      networkPassphrase,
    });
    return result.signedAuthEntry;
  };

  const switchNetwork = async (net: string) => {
    setState((prev) => ({ ...prev, network: net }));
  };

  const refreshBalance = async () => {
    if (!state.publicKey) return;
    setState((prev) => ({ ...prev, isLoading: true }));
    const { xlmBalance, usdcBalance } = await fetchBalances(
      state.publicKey,
      state.network,
    );
    setState((prev) => ({ ...prev, xlmBalance, usdcBalance, isLoading: false }));
  };

  return (
    <WalletContext.Provider
      value={{
        ...state,
        connect,
        disconnect,
        signTransaction,
        signAuthEntry,
        switchNetwork,
        refreshBalance,
        isFreighterInstalled,
        availableWallets,
        selectedWalletId,
        selectWallet,
        networkMismatch,
        isAddressBlocked,
        isRegionBlocked,
        setExpectedPassphrase,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
};
