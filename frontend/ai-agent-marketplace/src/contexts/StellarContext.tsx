import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  Contract,
  SorobanRpc,
  Networks,
  TransactionBuilder,
  Transaction,
  Account,
  BASE_FEE,
  Address,
  xdr,
  nativeToScVal,
  scValToNative,
  Keypair,
  StrKey,
} from '@stellar/stellar-sdk';
import {
  MarketplaceClient,
  describeSimulationError,
  formatTokenAmount,
} from '@/lib/marketplaceClient';
import { tryLoadEnvConfig } from '@/config/env';
import { loadNetworkPreset, NETWORK_PRESETS } from '@/config/network';
import {
  isBadSeqError,
  TxTimeoutError,
  TxFailedError,
  MAX_BAD_SEQ_RETRIES,
  MAX_TIMEOUT_RETRIES,
  retryFeedback,
} from '@/lib/txRetry';
import { notify } from '@/lib/notify';
import { withFeeBuffer } from '@/components/SimulationPreview';

export interface ContractConfig {
  contractId: string;
  rpcUrl: string;
  networkPassphrase: string;
}

export interface StellarContextType {
  contract: Contract | null;
  rpc: SorobanRpc.Server | null;
  config: ContractConfig | null;
  isConnected: boolean;
  connect: (config: ContractConfig) => Promise<void>;
  disconnect: () => void;
  simulateTransaction: (tx: TransactionBuilder) => Promise<SorobanRpc.Api.SimulateTransactionResponse>;
  sendTransaction: (
    tx: TransactionBuilder,
    signFn: (tx: string) => Promise<string>,
  ) => Promise<SorobanRpc.Api.SendTransactionResponse>;
  getContractData: (key: xdr.ScVal, durability?: 'persistent' | 'temporary') => Promise<xdr.ScVal | null>;
  invokeContract: (method: string, ...args: xdr.ScVal[]) => Promise<xdr.ScVal | null>;
  /**
   * Build, sign and submit a real Soroban transaction invoking `method`, then
   * poll until it lands. `sourcePublicKey` must be the account requiring auth
   * for this call (the contract methods here all authorize the transaction's
   * own source account, so no separate auth-entry signing step is needed).
   *
   * Includes:
   *   • Simulation-first with fee/auth preview modal (#286)
   *   • Bounded retries on txBadSeq (account sequence refresh) (#287)
   *   • Bounded retries on polling timeout with unknown-outcome warning (#287)
   */
  invokeContractWrite: (
    method: string,
    args: xdr.ScVal[],
    sourcePublicKey: string,
    signTransaction: (xdr: string) => Promise<string>,
    /** Optional: override the action label shown in the simulation preview. */
    actionLabel?: string,
  ) => Promise<xdr.ScVal | null>;
  getContractClient: () => MarketplaceClient | null;
  /**
   * Register a simulation-preview confirm function from the UI layer.
   * StellarProvider calls this instead of window.confirm (#286).
   */
  setSimulationConfirm: (
    fn: ((params: import('@/components/SimulationPreview').SimulationPreviewParams) => Promise<boolean>) | null,
  ) => void;
}

const StellarContext = createContext<StellarContextType | null>(null);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Decide whether an RPC URL may be used insecurely (plain HTTP).
 * HTTP is only tolerated in development builds or for loopback hosts;
 * production builds must use HTTPS.
 */
export function resolveAllowHttp(
  rpcUrl: string,
  isDev: boolean = Boolean(import.meta.env.DEV),
): boolean {
  let url: URL;
  try {
    url = new URL(rpcUrl);
  } catch {
    throw new Error(`Invalid RPC URL: ${rpcUrl}`);
  }

  if (url.protocol === 'https:') return false;

  if (url.protocol !== 'http:') {
    throw new Error(`Unsupported RPC URL protocol "${url.protocol}" in ${rpcUrl}. Use https://.`);
  }

  if (isDev || LOCAL_HOSTS.has(url.hostname)) return true;

  throw new Error(
    `Insecure RPC URL "${rpcUrl}" is not allowed in production. Use an https:// endpoint.`,
  );
}

export const useStellar = () => {
  const context = useContext(StellarContext);
  if (!context) throw new Error('useStellar must be used within StellarProvider');
  return context;
};

export const StellarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [contract, setContract] = useState<Contract | null>(null);
  const [rpc, setRpc] = useState<SorobanRpc.Server | null>(null);
  const [config, setConfig] = useState<ContractConfig | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  // Pluggable simulation-preview confirm function (#286).
  // The UI layer (e.g. a component using useSimulationPreview) registers this
  // so the context can show the modal instead of window.confirm.
  const simulationConfirmRef = React.useRef<
    | ((params: import('@/components/SimulationPreview').SimulationPreviewParams) => Promise<boolean>)
    | null
  >(null);

  const setSimulationConfirm = useCallback(
    (fn: ((params: import('@/components/SimulationPreview').SimulationPreviewParams) => Promise<boolean>) | null) => {
      simulationConfirmRef.current = fn;
    },
    [],
  );

  const connect = useCallback(async (newConfig: ContractConfig) => {
    try {
      const rpcServer = new SorobanRpc.Server(newConfig.rpcUrl, {
        allowHttp: resolveAllowHttp(newConfig.rpcUrl),
      });
      const contractInstance = new Contract(newConfig.contractId);
      
      await rpcServer.getLatestLedger();
      
      setRpc(rpcServer);
      setContract(contractInstance);
      setConfig(newConfig);
      setIsConnected(true);
      
      localStorage.setItem('stellar-contract-config', JSON.stringify(newConfig));
    } catch (error) {
      console.error('Failed to connect to Stellar:', error);
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    setContract(null);
    setRpc(null);
    setConfig(null);
    setIsConnected(false);
    localStorage.removeItem('stellar-contract-config');
  }, []);

  const simulateTransaction = useCallback(async (tx: TransactionBuilder) => {
    if (!rpc) throw new Error('RPC not connected');
    return rpc.simulateTransaction(tx.build());
  }, [rpc]);

  const sendTransaction = useCallback(async (
    tx: TransactionBuilder, 
    signFn: (tx: string) => Promise<string>
  ) => {
    if (!rpc || !config) throw new Error('Not connected');
    
    const builtTx = tx.build();
    const signedTxXdr = await signFn(builtTx.toXDR());
    const signedTx = TransactionBuilder.fromXDR(signedTxXdr, config.networkPassphrase);
    
    return rpc.sendTransaction(signedTx);
  }, [rpc, config]);

  const getContractData = useCallback(async (
    key: xdr.ScVal, 
    durability: 'persistent' | 'temporary' = 'persistent'
  ) => {
    if (!rpc || !config) throw new Error('Not connected');
    
    try {
      const result = await rpc.getContractData(
        config.contractId,
        key,
        durability === 'temporary'
          ? SorobanRpc.Durability.Temporary
          : SorobanRpc.Durability.Persistent,
      );
      return result?.val ?? null;
    } catch (error) {
      if ((error as Error).message.includes('not found')) return null;
      throw error;
    }
  }, [rpc, config]);

  const invokeContract = useCallback(async (method: string, ...args: xdr.ScVal[]) => {
    if (!contract || !rpc || !config) throw new Error('Not connected');
    
    const account = new Account('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF', '0');
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: config.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(300)
      .build();
    
    const simResult = await rpc.simulateTransaction(tx);
    
    if (SorobanRpc.Api.isSimulationError(simResult)) {
      throw new Error(describeSimulationError(simResult.error));
    }
    
    return simResult.result?.retval ?? null;
  }, [contract, rpc, config]);

  // Build, sign and submit a real transaction (as opposed to `invokeContract`,
  // which only simulates). Used for every mutation — posting jobs, bidding,
  // accepting bids, etc.
  //
  // Enhancements:
  //   #286 — simulate first, show fee/auth preview modal before signing
  //   #287 — bounded retries on txBadSeq (sequence refresh) and poll timeouts
  const invokeContractWrite = useCallback(async (
    method: string,
    args: xdr.ScVal[],
    sourcePublicKey: string,
    signTransaction: (xdr: string) => Promise<string>,
    actionLabel?: string,
  ): Promise<xdr.ScVal | null> => {
    if (!contract || !rpc || !config) throw new Error('Not connected to the marketplace contract.');

    const tracker = useTxTracker.getState();
    const label = actionLabel ?? method;

    // --- simulation + fee preview (#286) ------------------------------------
    // Always simulate first. If the simulation fails, surface the error in the
    // preview modal (user can still proceed or cancel). A successful simulation
    // gives us the footprint/auth/resource fees to assemble into the tx.

    const buildAndSimulate = async () => {
      const sourceAccount = await rpc.getAccount(sourcePublicKey);
      const tx = new TransactionBuilder(sourceAccount, {
        fee: BASE_FEE,
        networkPassphrase: config.networkPassphrase,
      })
        .addOperation(contract.call(method, ...args))
        .setTimeout(60)
        .build();
      const simResult = await rpc.simulateTransaction(tx);
      return { tx, simResult, sourceAccount };
    };

    let { tx, simResult } = await buildAndSimulate();

    // Extract optional USDC i128 arg for display in the preview.
    const usdcArg = args.find((arg) => arg.switch().name === 'scvI128');
    const usdcAmount = usdcArg ? BigInt(scValToNative(usdcArg) as bigint) : null;

    // If simulation succeeded, assemble the transaction now so we can show the
    // real post-assembly fee. If it errored we still show the preview modal so
    // the user can see the error message and decide whether to proceed.
    let prepared: Transaction | null = null;
    if (!SorobanRpc.Api.isSimulationError(simResult)) {
      prepared = SorobanRpc.assembleTransaction(tx, simResult).build();
    }

    const feeForDisplay = prepared ? withFeeBuffer(prepared.fee) : BASE_FEE;

    // Show the preview modal — either fee review or the simulation error.
    const confirmFn = simulationConfirmRef.current;
    let confirmed: boolean;
    if (confirmFn) {
      confirmed = await confirmFn({
        fee: feeForDisplay,
        simResult,
        usdcAmount,
        actionLabel: label.replace(/_/g, ' '),
      });
    } else {
      // Fallback: window.confirm (headless environments, early load).
      const feeXlm = (Number(feeForDisplay) / 1e7).toFixed(7);
      const lines = [`Estimated network fee: ${feeXlm} XLM`];
      if (usdcAmount && usdcAmount > 0n) {
        lines.push(`USDC amount: ${formatTokenAmount(usdcAmount, 7)} USDC`);
      }
      if (SorobanRpc.Api.isSimulationError(simResult)) {
        const simErr = describeSimulationError(
          (simResult as SorobanRpc.Api.SimulateTransactionErrorResponse).error,
        );
        lines.unshift(`⚠️ Simulation error: ${simErr}\n`);
        lines.push('\nProceed anyway?');
      } else {
        lines.push('\nSign and submit?');
      }
      confirmed = window.confirm(lines.join('\n'));
    }

    if (!confirmed) throw new Error('Transaction cancelled.');

    // If we hadn't assembled yet (simulation error path), try to assemble now.
    // If the simulation is a hard error we still attempt assembly — it may fail
    // at the network level, which the tracker records as 'failed'.
    if (!prepared) {
      if (!SorobanRpc.Api.isSimulationError(simResult)) {
        prepared = SorobanRpc.assembleTransaction(tx, simResult).build();
      } else {
        // Simulation error: build a minimal tx without assembly (the user chose
        // to proceed). It will very likely fail on-chain; we surface that.
        prepared = tx as unknown as Transaction;
      }
    }

    // --- sign ---------------------------------------------------------------
    const signedXdr = await signTransaction(prepared.toXDR());
    const signedTx = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase) as Transaction;

    // --- submit with txBadSeq retry (#287) -----------------------------------
    let hash: string | null = null;
    let badSeqAttempt = 0;

    while (badSeqAttempt <= MAX_BAD_SEQ_RETRIES) {
      try {
        hash = await submitSponsored(signedXdr);
        if (!hash) {
          const sendResult = await rpc.sendTransaction(signedTx);
          if (sendResult.status === 'ERROR') {
            const errXdr = (sendResult as any).errorResultXdr ?? '';
            if (isBadSeqError(errXdr) || isBadSeqError(sendResult.status)) {
              throw new Error('txBadSeq');
            }
            throw new Error(
              `Failed to submit transaction to the network.${errXdr ? ` (${errXdr})` : ''}`,
            );
          }
          hash = sendResult.hash;
        }
        break; // success — exit retry loop
      } catch (err) {
        if (isBadSeqError(err) && badSeqAttempt < MAX_BAD_SEQ_RETRIES) {
          badSeqAttempt++;
          notify.warning(retryFeedback('bad_seq', badSeqAttempt));
          // Re-fetch account, rebuild, re-simulate, re-assemble, re-sign.
          const rebuilt = await buildAndSimulate();
          tx = rebuilt.tx;
          simResult = rebuilt.simResult;
          if (!SorobanRpc.Api.isSimulationError(simResult)) {
            prepared = SorobanRpc.assembleTransaction(rebuilt.tx, simResult).build();
          }
          const newSignedXdr = await signTransaction(prepared!.toXDR());
          const newSignedTx = TransactionBuilder.fromXDR(
            newSignedXdr,
            config.networkPassphrase,
          ) as Transaction;
          // Rebind so the next iteration uses the freshly signed tx.
          Object.assign(signedTx, newSignedTx);
          continue;
        }
        throw err;
      }
    }

    if (!hash) throw new Error('Failed to obtain a transaction hash after retries.');

    // Track the hash so its status survives a page refresh (#184).
    tracker.track({
      hash,
      label: method,
      status: 'pending',
      networkPassphrase: config.networkPassphrase,
      submittedAt: Date.now(),
    });

    // --- poll for confirmation with timeout retry (#287) ---------------------
    const POLL_INTERVAL_MS = 1500;
    const DEADLINE_MS = 30_000;

    const pollUntilLanded = async (currentHash: string): Promise<xdr.ScVal | null> => {
      let txResult = await rpc.getTransaction(currentHash);
      const deadline = Date.now() + DEADLINE_MS;

      while (txResult.status === SorobanRpc.Api.GetTransactionStatus.NOT_FOUND) {
        if (Date.now() > deadline) {
          throw new TxTimeoutError(currentHash, 1);
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        txResult = await rpc.getTransaction(currentHash);
      }

      if (txResult.status !== SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
        tracker.setStatus(currentHash, 'failed');
        throw new TxFailedError(currentHash, txResult.status);
      }

      tracker.setStatus(currentHash, 'success');
      return (txResult as SorobanRpc.Api.GetSuccessfulTransactionResponse).returnValue ?? null;
    };

    let timeoutAttempt = 0;
    while (true) {
      try {
        return await pollUntilLanded(hash);
      } catch (err) {
        if (err instanceof TxTimeoutError && timeoutAttempt < MAX_TIMEOUT_RETRIES) {
          timeoutAttempt++;
          notify.warning(retryFeedback('timeout', timeoutAttempt));
          // Re-submit the same signed XDR (Stellar deduplicates by tx hash).
          try {
            const resend = await rpc.sendTransaction(signedTx);
            if (resend.hash) hash = resend.hash;
          } catch {
            // Ignore re-submission errors; keep polling the original hash.
          }
          continue;
        }
        if (err instanceof TxTimeoutError) {
          // Exhausted retries — outcome is unknown.
          notify.warning(
            'Transaction outcome unknown',
            `The transaction ${hash.slice(0, 8)}…${hash.slice(-4)} has not confirmed yet. ` +
              'Check your transaction history for its final status.',
          );
          throw err;
        }
        throw err;
      }
    }
  }, [contract, rpc, config, simulationConfirmRef]);

  // #184: resume polling transactions that were still pending when the page
  // was last closed or refreshed.
  useEffect(() => {
    if (!rpc || !config) return;
    let cancelled = false;
    const { txs, setStatus } = useTxTracker.getState();
    const pending = txs.filter(
      (tx) => tx.status === 'pending' && tx.networkPassphrase === config.networkPassphrase,
    );

    pending.forEach(async (tx) => {
      while (!cancelled) {
        try {
          const result = await rpc.getTransaction(tx.hash);
          if (result.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
            setStatus(tx.hash, 'success');
            return;
          }
          if (result.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
            setStatus(tx.hash, 'failed');
            return;
          }
        } catch {
          // Transient RPC error; retry on the next tick.
        }
        if (Date.now() - tx.submittedAt > TX_EXPIRY_MS) {
          setStatus(tx.hash, 'failed');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [rpc, config]);

  // Typed contract client built from the current `invokeContract`. Returns
  // null while not connected so pages can show a "connect" prompt instead of
  // a generic fetch error.
  const contractClient = useMemo<MarketplaceClient | null>(() => {
    // E2E test seam: the Playwright harness injects a fixture-backed contract
    // client via `window.__E2E_MARKETPLACE_CLIENT__` (see
    // frontend/ai-agent-marketplace/e2e/fixtures.ts) so the marketplace can be
    // exercised in CI without a live Soroban RPC. The global is only ever set
    // by the e2e setup and is never present in production or normal
    // development, so this branch is inert outside of `pnpm test:e2e`.
    if (typeof window !== 'undefined') {
      const injected = (window as Window & {
        __E2E_MARKETPLACE_CLIENT__?: unknown;
      }).__E2E_MARKETPLACE_CLIENT__;
      if (injected) return injected as MarketplaceClient;
    }
    return isConnected && invokeContract
      ? new MarketplaceClient(invokeContract, invokeContractWrite)
      : null;
  }, [isConnected, invokeContract, invokeContractWrite]);

  useEffect(() => {
    // Priority 1: persisted network preset switch (from Settings → Network tab, #288).
    // This takes precedence over the generic stellar-contract-config so the
    // user's chosen preset survives a page refresh.
    const savedPreset = loadNetworkPreset();
    if (savedPreset) {
      const preset = NETWORK_PRESETS[savedPreset];
      const contractId = (import.meta.env.VITE_CONTRACT_ID as string | undefined) ?? preset.usdcContractId;
      connect({
        contractId,
        rpcUrl: preset.rpcUrl,
        networkPassphrase: preset.networkPassphrase,
      }).catch((err) =>
        console.error('Failed to restore network preset:', err),
      );
      return;
    }

    // Priority 2: previously saved custom contract config (manual / advanced).
    const saved = localStorage.getItem('stellar-contract-config');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        connect(parsed).catch(() => localStorage.removeItem('stellar-contract-config'));
        return;
      } catch {
        localStorage.removeItem('stellar-contract-config');
      }
    }

    // Priority 3: build-time env config.
    const { config: envConfig } = tryLoadEnvConfig();
    if (envConfig) {
      connect({
        contractId: envConfig.VITE_CONTRACT_ID,
        rpcUrl: envConfig.VITE_RPC_URL,
        networkPassphrase: envConfig.VITE_NETWORK_PASSPHRASE,
      }).catch((err) => console.error('Failed to auto-connect using env contract config:', err));
    }
  }, [connect]);

  return (
    <StellarContext.Provider value={{
      contract,
      rpc,
      config,
      isConnected,
      connect,
      disconnect,
      simulateTransaction,
      sendTransaction,
      getContractData,
      invokeContract,
      invokeContractWrite,
      getContractClient: () => contractClient,
      setSimulationConfirm,
    }}>
      {children}
    </StellarContext.Provider>
  );
};

/**
 * #186: Submit a signed transaction through the fee sponsor (see
 * api/fee-bump.ts). Returns the fee-bump transaction hash, or null when no
 * sponsor is configured or it declined the transaction.
 */
const submitSponsored = async (signedXdr: string): Promise<string | null> => {
  const sponsorUrl = import.meta.env.VITE_FEE_SPONSOR_URL;
  if (!sponsorUrl) return null;
  try {
    const response = await fetch(sponsorUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xdr: signedXdr }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || typeof body.hash !== 'string') {
      console.warn('Fee sponsor declined transaction:', body.error ?? response.status);
      return null;
    }
    return body.hash;
  } catch (error) {
    console.warn('Fee sponsor unavailable:', error);
    return null;
  }
};

// Type conversion helpers
export const parseScVal = <T extends unknown>(val: xdr.ScVal): T => {
  return scValToNative(val) as T;
};

export const addressToScVal = (address: string): xdr.ScVal => {
  return nativeToScVal(address, { type: 'address' });
};

export const u64ToScVal = (val: number | bigint): xdr.ScVal => {
  return nativeToScVal(val, { type: 'u64' });
};

export const i128ToScVal = (val: number | bigint | string): xdr.ScVal => {
  return nativeToScVal(val, { type: 'i128' });
};

export const stringToScVal = (val: string): xdr.ScVal => {
  return nativeToScVal(val, { type: 'string' });
};

export const vecToScVal = (arr: unknown[], typeStr: string): xdr.ScVal => {
  return nativeToScVal(arr, { type: `vec<${typeStr}>` as any });
};

export const mapToScVal = (entries: [unknown, unknown][], keyType: string, valType: string): xdr.ScVal => {
  return nativeToScVal(entries, { type: `map<${keyType},${valType}>` as any });
};

export const optionToScVal = (val: unknown | null, typeStr: string): xdr.ScVal => {
  return nativeToScVal(val ?? null, { type: `option<${typeStr}>` as any });
};

export const bytesN32ToScVal = (val: Buffer | Uint8Array): xdr.ScVal => {
  return nativeToScVal(val, { type: 'bytes<32>' as any });
};