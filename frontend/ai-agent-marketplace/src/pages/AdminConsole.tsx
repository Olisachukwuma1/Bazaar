import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { toast } from 'react-hot-toast';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AdminConfig {
  admin: string;
  paused: boolean;
  feeBps: number;
  minStake: string;
  treasury: string;
  verifiers: string[];
  resolvers: string[];
}

interface PendingAction {
  title: string;
  description: string;
  summary: Array<{ label: string; value: string }>;
  execute: () => Promise<string>;
}

// ---------------------------------------------------------------------------
// Constants / helpers
// ---------------------------------------------------------------------------

const ADMIN_ADDRESS =
  (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_ADMIN_ADDRESS ?? '';

const PROGRAM_ID =
  (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_PROGRAM_ID ?? '';

function isValidPublicKey(value: string): boolean {
  try {
    // eslint-disable-next-line no-new
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}

function shortAddress(address: string): string {
  if (!address) return '—';
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AdminConsole() {
  const { publicKey, connected, signTransaction } = useWallet();

  const [config, setConfig] = useState<AdminConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastSignature, setLastSignature] = useState<string | null>(null);

  // Form state
  const [feeBps, setFeeBps] = useState('');
  const [minStake, setMinStake] = useState('');
  const [treasury, setTreasury] = useState('');
  const [verifierInput, setVerifierInput] = useState('');
  const [resolverInput, setResolverInput] = useState('');

  const walletAddress = publicKey?.toBase58() ?? '';

  const isAdmin = useMemo(() => {
    if (!connected || !walletAddress || !ADMIN_ADDRESS) return false;
    return walletAddress === ADMIN_ADDRESS;
  }, [connected, walletAddress]);

  // -------------------------------------------------------------------------
  // Load current config (read-only, no secrets)
  // -------------------------------------------------------------------------

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    setConfigError(null);
    try {
      // In production this would fetch the on-chain admin config account.
      // The fetch is read-only and never persists sensitive material.
      const response = await fetch('/api/admin/config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`Failed to load config (${response.status})`);
      }
      const data = (await response.json()) as AdminConfig;
      setConfig(data);
      setFeeBps(String(data.feeBps ?? ''));
      setMinStake(String(data.minStake ?? ''));
      setTreasury(data.treasury ?? '');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load admin config';
      setConfigError(message);
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void loadConfig();
    }
  }, [isAdmin, loadConfig]);

  // -------------------------------------------------------------------------
  // Transaction submission (wallet signing only)
  // -------------------------------------------------------------------------

  const submitTransaction = useCallback(
    async (build: () => Promise<Transaction>): Promise<string> => {
      if (!publicKey || !signTransaction) {
        throw new Error('Wallet not connected or cannot sign transactions');
      }
      const tx = await build();
      const { blockhash, lastValidBlockHeight } = await (
        await import('@solana/web3.js')
      )
        .Connection.prototype.getLatestBlockhash
        ? await getConnection().getLatestBlockhash()
        : { blockhash: '', lastValidBlockHeight: 0 };

      tx.recentBlockhash = blockhash;
      tx.feePayer = publicKey;

      const signed = await signTransaction(tx);
      const signature = await getConnection().sendRawTransaction(
        signed.serialize(),
        { skipPreflight: false },
      );

      await getConnection().confirmTransaction(
        { signature, blockhash, lastValidBlockHeight },
        'confirmed',
      );

      return signature;
    },
    [publicKey, signTransaction],
  );

  // -------------------------------------------------------------------------
  // Confirmation flow
  // -------------------------------------------------------------------------

  const requestAction = useCallback((action: PendingAction) => {
    setPendingAction(action);
  }, []);

  const cancelAction = useCallback(() => {
    if (submitting) return;
    setPendingAction(null);
  }, [submitting]);

  const confirmAction = useCallback(async () => {
    if (!pendingAction) return;
    setSubmitting(true);
    const toastId = toast.loading(`${pendingAction.title}…`);
    try {
      const signature = await pendingAction.execute();
      setLastSignature(signature);
      toast.success(`${pendingAction.title} confirmed`, { id: toastId });
      setPendingAction(null);
      await loadConfig();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Transaction failed';
      toast.error(message, { id: toastId });
    } finally {
      setSubmitting(false);
    }
  }, [pendingAction, loadConfig]);

  // -------------------------------------------------------------------------
  // Action builders
  // -------------------------------------------------------------------------

  const handleTogglePause = useCallback(() => {
    if (!config) return;
    const nextPaused = !config.paused;
    requestAction({
      title: nextPaused ? 'Pause marketplace' : 'Unpause marketplace',
      description: nextPaused
        ? 'Pausing halts new listings and settlements until unpaused.'
        : 'Unpausing re-enables listings and settlements.',
      summary: [
        { label: 'Current state', value: config.paused ? 'Paused' : 'Active' },
        { label: 'New state', value: nextPaused ? 'Paused' : 'Active' },
      ],
      execute: () =>
        submitTransaction(async () => {
          const tx = new Transaction().add(
            buildAdminInstruction('set_paused', { paused: nextPaused }),
          );
          return tx;
        }),
    });
  }, [config, requestAction, submitTransaction]);

  const handleUpdateConfig = useCallback(() => {
    const parsedFee = Number(feeBps);
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 10000) {
      toast.error('Fee must be a number between 0 and 10000 bps');
      return;
    }
    if (!minStake || Number.isNaN(Number(minStake)) || Number(minStake) < 0) {
      toast.error('Min stake must be a non-negative number');
      return;
    }
    if (!isValidPublicKey(treasury)) {
      toast.error('Treasury must be a valid public key');
      return;
    }

    requestAction({
      title: 'Update config',
      description: 'This updates the marketplace fee, minimum stake, and treasury.',
      summary: [
        { label: 'Fee (bps)', value: `${config?.feeBps ?? '—'} → ${parsedFee}` },
        {
          label: 'Min stake',
          value: `${config?.minStake ?? '—'} → ${minStake}`,
        },
        {
          label: 'Treasury',
          value: `${shortAddress(config?.treasury ?? '')} → ${shortAddress(
            treasury,
          )}`,
        },
      ],
      execute: () =>
        submitTransaction(async () => {
          const tx = new Transaction().add(
            buildAdminInstruction('update_config', {
              feeBps: parsedFee,
              minStake,
              treasury,
            }),
          );
          return tx;
        }),
    });
  }, [feeBps, minStake, treasury, config, requestAction, submitTransaction]);

  const handleAddVerifier = useCallback(() => {
    if (!isValidPublicKey(verifierInput)) {
      toast.error('Enter a valid verifier public key');
      return;
    }
    if (config?.verifiers.includes(verifierInput)) {
      toast.error('Verifier already registered');
      return;
    }
    requestAction({
      title: 'Add verifier',
      description: 'Grants verifier permissions to the specified address.',
      summary: [{ label: 'Verifier', value: verifierInput }],
      execute: () =>
        submitTransaction(async () => {
          const tx = new Transaction().add(
            buildAdminInstruction('add_verifier', {
              verifier: verifierInput,
            }),
          );
          return tx;
        }),
    });
  }, [verifierInput, config, requestAction, submitTransaction]);

  const handleRemoveVerifier = useCallback(
    (verifier: string) => {
      requestAction({
        title: 'Remove verifier',
        description: 'Revokes verifier permissions from the specified address.',
        summary: [{ label: 'Verifier', value: verifier }],
        execute: () =>
          submitTransaction(async () => {
            const tx = new Transaction().add(
              buildAdminInstruction('remove_verifier', { verifier }),
            );
            return tx;
          }),
      });
    },
    [requestAction, submitTransaction],
  );

  const handleAddResolver = useCallback(() => {
    if (!isValidPublicKey(resolverInput)) {
      toast.error('Enter a valid resolver public key');
      return;
    }
    if (config?.resolvers.includes(resolverInput)) {
      toast.error('Resolver already registered');
      return;
    }
    requestAction({
      title: 'Add resolver',
      description: 'Grants resolver permissions to the specified address.',
      summary: [{ label: 'Resolver', value: resolverInput }],
      execute: () =>
        submitTransaction(async () => {
          const tx = new Transaction().add(
            buildAdminInstruction('add_resolver', {
              resolver: resolverInput,
            }),
          );
          return tx;
        }),
    });
  }, [resolverInput, config, requestAction, submitTransaction]);

  const handleRemoveResolver = useCallback(
    (resolver: string) => {
      requestAction({
        title: 'Remove resolver',
        description: 'Revokes resolver permissions from the specified address.',
        summary: [{ label: 'Resolver', value: resolver }],
        execute: () =>
          submitTransaction(async () => {
            const tx = new Transaction().add(
              buildAdminInstruction('remove_resolver', { resolver }),
            );
            return tx;
          }),
      });
    },
    [requestAction, submitTransaction],
  );

  // -------------------------------------------------------------------------
  // Render: gate
  // -------------------------------------------------------------------------

  if (!connected) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Admin Console</h1>
        <p className="mt-2 text-gray-600">
          Connect your admin wallet to access the console.
        </p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Admin Console</h1>
        <p className="mt-2 text-gray-600">
          This wallet is not authorized to access the admin console.
        </p>
        <p className="mt-1 text-sm text-gray-400">
          Connected: {shortAddress(walletAddress)}
        </p>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Render: console
  // -------------------------------------------------------------------------

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Admin Console</h1>
          <p className="text-sm text-gray-500">
            Signed in as {shortAddress(walletAddress)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadConfig()}
          disabled={loadingConfig}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
        >
          {loadingConfig ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {configError && (
        <div className="mb-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {configError}
        </div>
      )}

      {lastSignature && (
        <div className="mb-6 rounded-md border border-green-200 bg-green-50 p-4 text-sm text-green-800">
          Last transaction: <span className="font-mono">{lastSignature}</span>
        </div>
      )}

      {/* Current state */}
      <section className="mb-8 rounded-lg border border-gray-200 p-5">
        <h2 className="mb-4 text-lg font-semibold">Current state</h2>
        {loadingConfig && !config ? (
          <p className="text-sm text-gray-500">Loading configuration…</p>
        ) : config ? (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Pause state
              </dt>
              <dd className="mt-1">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    config.paused
                      ? 'bg-red-100 text-red-800'
                      : 'bg-green-100 text-green-800'
                  }`}
                >
                  {config.paused ? 'Paused' : 'Active'}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Admin
              </dt>
              <dd className="mt-1 font-mono text-sm">
                {shortAddress(config.admin)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Fee (bps)
              </dt>
              <dd className="mt-1 text-sm">{config.feeBps}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Min stake
              </dt>
              <dd className="mt-1 text-sm">{config.minStake}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Treasury
              </dt>
              <dd className="mt-1 font-mono text-sm">
                {shortAddress(config.treasury)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Verifiers
              </dt>
              <dd className="mt-1 text-sm">{config.verifiers.length}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-500">
                Resolvers
              </dt>
              <dd className="mt-1 text-sm">{config.resolvers.length}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-gray-500">No configuration available.</p>
        )}
      </section>

      {/* Pause / unpause */}
      <section className="mb-8 rounded-lg border border-gray-200 p-5">
        <h2 className="mb-2 text-lg font-semibold">Pause control</h2>
        <p className="mb-4 text-sm text-gray-600">
          {config?.paused
            ? 'The marketplace is currently paused.'
            : 'The marketplace is currently active.'}
        </p>
        <button
          type="button"
          onClick={handleTogglePause}
          disabled={!config || submitting}
          className={`rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${
            config?.paused
              ? 'bg-green-600 hover:bg-green-700'
              : 'bg-red-600 hover:bg-red-700'
          }`}
        >
          {config?.paused ? 'Unpause marketplace' : 'Pause marketplace'}
        </button>
      </section>

      {/* Config update */}
      <section className="mb-8 rounded-lg border border-gray-200 p-5">
        <h2 className="mb-4 text-lg font-semibold">Update config</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-medium text-gray-700">
              Fee (bps)
            </span>
            <input
              type="number"
              min={0}
              max={10000}
              value={feeBps}
              onChange={(e) => setFeeBps(e.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">
              Min stake
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={minStake}
              onChange={(e) => setMinStake(e.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">
              Treasury
            </span>
            <input
              type="text"
              value={treasury}
              onChange={(e) => setTreasury(e.target.value)}
              placeholder="Public key"
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm"
            />
          </label>
        </div>
        <button
          type="button"
          onClick={handleUpdateConfig}
          disabled={submitting}
          className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Update config
        </button>
      </section>

      {/* Verifiers */}
      <section className="mb-8 rounded-lg border border-gray-200 p-5">
        <h2 className="mb-4 text-lg font-semibold">Verifiers</h2>
        <div className="mb-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={verifierInput}
            onChange={(e) => setVerifierInput(e.target.value)}
            placeholder="Verifier public key"
            className="flex-1 rounded-md border border-gray-300 px-3 py-2 font-mono text-sm"
          />
          <button
            type="button"
            onClick={handleAddVerifier}
            disabled={submitting}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Add verifier
          </button>
        </div>
        {config && config.verifiers.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {config.verifiers.map((verifier) => (
              <li
                key={verifier}
                className="flex items-center justify-between py-2"
              >
                <span className="font-mono text-sm">{verifier}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveVerifier(verifier)}
                  disabled={submitting}
                  className="rounded-md border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500">No verifiers registered.</p>
        )}
      </section>

      {/* Resolvers */}
      <section className="mb-8 rounded-lg border border-gray-200 p-5">
        <h2 className="mb-4 text-lg font-semibold">Resolvers</h2>
        <div className="mb-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={resolverInput}
            onChange={(e) => setResolverInput(e.target.value)}
            placeholder="Resolver public key"
            className="flex-1 rounded-md border border-gray-300 px-3 py-2 font-mono text-sm"
          />
          <button
            type="button"
            onClick={handleAddResolver}
            disabled={submitting}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Add resolver
          </button>
        </div>
        {config && config.resolvers.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {config.resolvers.map((resolver) => (
              <li
                key={resolver}
                className="flex items-center justify-between py-2"
              >
                <span className="font-mono text-sm">{resolver}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveResolver(resolver)}
                  disabled={submitting}
                  className="rounded-md border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500">No resolvers registered.</p>
        )}
      </section>

      {/* Confirmation modal */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
        >
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h3 id="confirm-title" className="text-lg font-semibold">
              {pendingAction.title}
            </h3>
            <p className="mt-2 text-sm text-gray-600">
              {pendingAction.description}
            </p>
            <dl className="mt-4 space-y-2 rounded-md bg-gray-50 p-3">
              {pendingAction.summary.map((row) => (
                <div key={row.label} className="flex justify-between gap-4">
                  <dt className="text-xs uppercase tracking-wide text-gray-500">
                    {row.label}
                  </dt>
                  <dd className="break-all text-right font-mono text-sm">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-gray-500">
              You will be asked to sign this transaction with your wallet.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={cancelAction}
                disabled={submitting}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmAction()}
                disabled={submitting}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? 'Signing…' : 'Confirm & sign'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// On-chain helpers
// ---------------------------------------------------------------------------

function getConnection() {
  // Lazily import to avoid a hard dependency at module load.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Connection } = require('@solana/web3.js') as typeof import('@solana/web3.js');
  const endpoint =
    (import.meta as unknown as { env?: Record<string, string> }).env
      ?.VITE_RPC_URL ?? 'https://api.mainnet-beta.solana.com';
  return new Connection(endpoint, 'confirmed');
}

function buildAdminInstruction(
  action: string,
  payload: Record<string, unknown>,
): TransactionInstruction {
  const programId = new PublicKey(PROGRAM_ID || '11111111111111111111111111111111');
  const data = Buffer.from(
    JSON.stringify({ action, ...payload }),
    'utf-8',
  );
  return new TransactionInstruction({
    programId,
    keys: [],
    data,
  });
}