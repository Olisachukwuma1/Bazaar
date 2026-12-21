import { useEffect, useMemo, useState } from 'react';
import { useAccount, useReadContract, useSimulateContract, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { parseEther, zeroAddress, type Address, type Hash } from 'viem';

import { SKILLS } from '@/constants/skills';
import { AGENT_REGISTRY_ABI, AGENT_REGISTRY_ADDRESS } from '@/constants/agentRegistry';
import { SKILL_VERIFIER_ABI, SKILL_VERIFIER_ADDRESS } from '@/constants/skillVerifier';

interface Attestation {
  id: bigint;
  agent: Address;
  skill: string;
  evidenceURI: string;
  issuedAt: bigint;
  expiresAt: bigint;
  revoked: boolean;
  verifier: Address;
}

const ZERO_HASH = '0x0000000000000000000000000000000000000000000000000000000000000000' as Hash;

function toDate(ts: bigint): Date {
  return new Date(Number(ts) * 1000);
}

function isExpired(ts: bigint): boolean {
  return Number(ts) * 1000 < Date.now();
}

export default function VerifierConsole() {
  const { address, isConnected } = useAccount();

  const [agentAddress, setAgentAddress] = useState('');
  const [skill, setSkill] = useState<string>(SKILLS[0]?.id ?? '');
  const [evidenceURI, setEvidenceURI] = useState('');
  const [expiry, setExpiry] = useState('');
  const [pendingRevokeId, setPendingRevokeId] = useState<bigint | null>(null);

  // --- Verifier gate -------------------------------------------------------
  const {
    data: isVerifier,
    isLoading: isVerifierLoading,
    refetch: refetchVerifier,
  } = useReadContract({
    address: SKILL_VERIFIER_ADDRESS,
    abi: SKILL_VERIFIER_ABI,
    functionName: 'isVerifier',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address) },
  });

  // --- Revocation support --------------------------------------------------
  const { data: supportsRevocation } = useReadContract({
    address: SKILL_VERIFIER_ADDRESS,
    abi: SKILL_VERIFIER_ABI,
    functionName: 'supportsRevocation',
    query: { enabled: Boolean(address) },
  });

  const revocationSupported = Boolean(supportsRevocation);

  // --- Previously issued attestations -------------------------------------
  const {
    data: attestationIds,
    isLoading: attestationsLoading,
    refetch: refetchAttestations,
  } = useReadContract({
    address: SKILL_VERIFIER_ADDRESS,
    abi: SKILL_VERIFIER_ABI,
    functionName: 'getAttestationsByVerifier',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address) && Boolean(isVerifier) },
  });

  const ids = useMemo(() => (attestationIds as readonly bigint[] | undefined) ?? [], [attestationIds]);

  const { data: attestationsRaw, refetch: refetchAttestationDetails } = useReadContract({
    address: SKILL_VERIFIER_ADDRESS,
    abi: SKILL_VERIFIER_ABI,
    functionName: 'getAttestations',
    args: [ids],
    query: { enabled: ids.length > 0 },
  });

  const attestations = useMemo<Attestation[]>(() => {
    const raw = (attestationsRaw as readonly any[] | undefined) ?? [];
    return raw.map((a, i) => ({
      id: ids[i] ?? a.id ?? BigInt(i),
      agent: a.agent as Address,
      skill: a.skill as string,
      evidenceURI: a.evidenceURI as string,
      issuedAt: a.issuedAt as bigint,
      expiresAt: a.expiresAt as bigint,
      revoked: Boolean(a.revoked),
      verifier: a.verifier as Address,
    }));
  }, [attestationsRaw, ids]);

  // --- Attest simulation + write ------------------------------------------
  const expiryTimestamp = useMemo(() => {
    if (!expiry) return 0n;
    const ms = new Date(expiry).getTime();
    if (Number.isNaN(ms)) return 0n;
    return BigInt(Math.floor(ms / 1000));
  }, [expiry]);

  const canSubmit =
    Boolean(isVerifier) &&
    /^0x[a-fA-F0-9]{40}$/.test(agentAddress) &&
    Boolean(skill) &&
    evidenceURI.trim().length > 0 &&
    expiryTimestamp > BigInt(Math.floor(Date.now() / 1000));

  const {
    data: attestSimulation,
    error: attestSimulationError,
    isLoading: attestSimulating,
  } = useSimulateContract({
    address: SKILL_VERIFIER_ADDRESS,
    abi: SKILL_VERIFIER_ABI,
    functionName: 'attest',
    args: [agentAddress as Address, skill, evidenceURI.trim(), expiryTimestamp],
    query: { enabled: canSubmit },
  });

  const {
    writeContract: writeAttest,
    data: attestHash,
    isPending: attestPending,
    error: attestWriteError,
    reset: resetAttest,
  } = useWriteContract();

  const {
    isLoading: attestConfirming,
    isSuccess: attestConfirmed,
    error: attestReceiptError,
  } = useWaitForTransactionReceipt({ hash: attestHash });

  // --- Revoke simulation + write ------------------------------------------
  const {
    data: revokeSimulation,
    error: revokeSimulationError,
  } = useSimulateContract({
    address: SKILL_VERIFIER_ADDRESS,
    abi: SKILL_VERIFIER_ABI,
    functionName: 'revokeAttestation',
    args: pendingRevokeId !== null ? [pendingRevokeId] : undefined,
    query: { enabled: revocationSupported && pendingRevokeId !== null },
  });

  const {
    writeContract: writeRevoke,
    data: revokeHash,
    isPending: revokePending,
    error: revokeWriteError,
    reset: resetRevoke,
  } = useWriteContract();

  const {
    isLoading: revokeConfirming,
    isSuccess: revokeConfirmed,
    error: revokeReceiptError,
  } = useWaitForTransactionReceipt({ hash: revokeHash });

  // --- Feedback effects ----------------------------------------------------
  useEffect(() => {
    if (attestConfirmed) {
      toast.success('Attestation issued', {
        description: `Transaction ${attestHash?.slice(0, 10)}… confirmed.`,
      });
      setAgentAddress('');
      setEvidenceURI('');
      setExpiry('');
      resetAttest();
      refetchAttestations();
      refetchAttestationDetails();
    }
  }, [attestConfirmed, attestHash, resetAttest, refetchAttestations, refetchAttestationDetails]);

  useEffect(() => {
    if (attestWriteError) {
      toast.error('Failed to submit attestation', { description: attestWriteError.message });
    }
  }, [attestWriteError]);

  useEffect(() => {
    if (attestReceiptError) {
      toast.error('Attestation transaction failed', { description: attestReceiptError.message });
    }
  }, [attestReceiptError]);

  useEffect(() => {
    if (revokeConfirmed) {
      toast.success('Attestation revoked', {
        description: `Transaction ${revokeHash?.slice(0, 10)}… confirmed.`,
      });
      setPendingRevokeId(null);
      resetRevoke();
      refetchAttestations();
      refetchAttestationDetails();
    }
  }, [revokeConfirmed, revokeHash, resetRevoke, refetchAttestations, refetchAttestationDetails]);

  useEffect(() => {
    if (revokeWriteError) {
      toast.error('Failed to revoke attestation', { description: revokeWriteError.message });
    }
  }, [revokeWriteError]);

  useEffect(() => {
    if (revokeReceiptError) {
      toast.error('Revocation transaction failed', { description: revokeReceiptError.message });
    }
  }, [revokeReceiptError]);

  // --- Render: not connected ----------------------------------------------
  if (!isConnected || !address) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-gray-900">Verifier Console</h1>
        <p className="mt-2 text-gray-600">Connect your wallet to access the verifier console.</p>
      </div>
    );
  }

  // --- Render: loading verifier status ------------------------------------
  if (isVerifierLoading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-gray-900">Verifier Console</h1>
        <p className="mt-2 text-gray-600">Checking verifier registration…</p>
      </div>
    );
  }

  // --- Render: access denied ----------------------------------------------
  if (!isVerifier) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-gray-900">Access Denied</h1>
        <p className="mt-2 text-gray-600">
          The connected address <span className="font-mono">{address}</span> is not a registered
          verifier. Only registered verifiers can attest skills.
        </p>
        <button
          type="button"
          onClick={() => refetchVerifier()}
          className="mt-6 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Re-check registration
        </button>
      </div>
    );
  }

  const attestBusy = attestPending || attestConfirming;
  const revokeBusy = revokePending || revokeConfirming;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold text-gray-900">Verifier Console</h1>
        <p className="mt-1 text-sm text-gray-600">
          Attest agent skills with verifiable evidence. Connected as{' '}
          <span className="font-mono">{address}</span>.
        </p>
      </header>

      {/* Attestation form */}
      <section className="mb-10 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-medium text-gray-900">Issue Attestation</h2>

        <form
          className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!attestSimulation?.request) {
              toast.error('Attestation cannot be submitted', {
                description: attestSimulationError?.message ?? 'Simulation failed.',
              });
              return;
            }
            writeAttest(attestSimulation.request);
          }}
        >
          <div className="md:col-span-2">
            <label htmlFor="agent" className="block text-sm font-medium text-gray-700">
              Agent address
            </label>
            <input
              id="agent"
              type="text"
              value={agentAddress}
              onChange={(e) => setAgentAddress(e.target.value.trim())}
              placeholder="0x…"
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              required
            />
          </div>

          <div>
            <label htmlFor="skill" className="block text-sm font-medium text-gray-700">
              Skill
            </label>
            <select
              id="skill"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              required
            >
              {SKILLS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="expiry" className="block text-sm font-medium text-gray-700">
              Expiry
            </label>
            <input
              id="expiry"
              type="datetime-local"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              required
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="evidence" className="block text-sm font-medium text-gray-700">
              Evidence URI
            </label>
            <input
              id="evidence"
              type="url"
              value={evidenceURI}
              onChange={(e) => setEvidenceURI(e.target.value)}
              placeholder="ipfs://… or https://…"
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              required
            />
          </div>

          {attestSimulationError && (
            <p className="md:col-span-2 text-sm text-red-600">
              Simulation failed: {attestSimulationError.message}
            </p>
          )}

          <div className="md:col-span-2 flex items-center justify-end gap-3">
            {attestSimulating && (
              <span className="text-sm text-gray-500">Simulating…</span>
            )}
            <button
              type="submit"
              disabled={!canSubmit || !attestSimulation?.request || attestBusy}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {attestBusy ? 'Submitting…' : 'Issue Attestation'}
            </button>
          </div>
        </form>
      </section>

      {/* Previously issued attestations */}
      <section className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium text-gray-900">Previously Issued Attestations</h2>
          <button
            type="button"
            onClick={() => {
              refetchAttestations();
              refetchAttestationDetails();
            }}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-700"
          >
            Refresh
          </button>
        </div>

        {attestationsLoading ? (
          <p className="mt-4 text-sm text-gray-500">Loading attestations…</p>
        ) : attestations.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">No attestations issued yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="py-2 pr-4">ID</th>
                  <th className="py-2 pr-4">Agent</th>
                  <th className="py-2 pr-4">Skill</th>
                  <th className="py-2 pr-4">Evidence</th>
                  <th className="py-2 pr-4">Issued</th>
                  <th className="py-2 pr-4">Expiry</th>
                  <th className="py-2 pr-4">Status</th>
                  {revocationSupported && <th className="py-2">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {attestations.map((a) => {
                  const expired = isExpired(a.expiresAt);
                  const status = a.revoked ? 'Revoked' : expired ? 'Expired' : 'Active';
                  const statusClass = a.revoked
                    ? 'bg-red-100 text-red-700'
                    : expired
                      ? 'bg-gray-100 text-gray-700'
                      : 'bg-green-100 text-green-700';

                  return (
                    <tr key={a.id.toString()}>
                      <td className="py-2 pr-4 font-mono">{a.id.toString()}</td>
                      <td className="py-2 pr-4 font-mono">
                        {a.agent.slice(0, 6)}…{a.agent.slice(-4)}
                      </td>
                      <td className="py-2 pr-4">{a.skill}</td>
                      <td className="max-w-[16rem] truncate py-2 pr-4">
                        <a
                          href={a.evidenceURI}
                          target="_blank"
                          rel="noreferrer"
                          className="text-indigo-600 hover:underline"
                        >
                          {a.evidenceURI}
                        </a>
                      </td>
                      <td className="py-2 pr-4">{format(toDate(a.issuedAt), 'yyyy-MM-dd HH:mm')}</td>
                      <td className="py-2 pr-4">{format(toDate(a.expiresAt), 'yyyy-MM-dd HH:mm')}</td>
                      <td className="py-2 pr-4">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusClass}`}>
                          {status}
                        </span>
                      </td>
                      {revocationSupported && (
                        <td className="py-2">
                          {!a.revoked && !expired ? (
                            pendingRevokeId === a.id ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={revokeBusy || !revokeSimulation?.request}
                                  onClick={() => {
                                    if (!revokeSimulation?.request) {
                                      toast.error('Revocation cannot be submitted', {
                                        description:
                                          revokeSimulationError?.message ?? 'Simulation failed.',
                                      });
                                      return;
                                    }
                                    writeRevoke(revokeSimulation.request);
                                  }}
                                  className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  {revokeBusy ? 'Revoking…' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  disabled={revokeBusy}
                                  onClick={() => setPendingRevokeId(null)}
                                  className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingRevokeId(a.id)}
                                className="rounded-md border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                Revoke
                              </button>
                            )
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}