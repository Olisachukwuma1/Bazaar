import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { toast } from 'sonner';
import { ipfsToHttp } from '../lib/ipfs';
import { useProgram } from '../hooks/useProgram';
import { useTransactionStatus } from '../hooks/useTransactionStatus';
import { SimulationPreview } from '../components/SimulationPreview';
import { TransactionStatus } from '../components/TransactionStatus';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorState } from '../components/ErrorState';
import { EmptyState } from '../components/EmptyState';

interface EvidenceEntry {
  uri: string;
  description: string;
  submitter: string;
  timestamp: number;
}

interface DisputeData {
  jobId: string;
  raisedBy: string;
  raisedAt: number;
  evidence: EvidenceEntry[];
  resolved: boolean;
  resolvedAt?: number;
  outcome?: string;
  fee?: number;
  status: string;
}

type TimelineState = 'raised' | 'evidence' | 'resolved';

interface TimelineEvent {
  state: TimelineState;
  label: string;
  timestamp?: number;
  detail?: string;
}

const DISPUTE_STATUS_MAP: Record<string, string> = {
  raised: 'Raised',
  evidence: 'Evidence Submitted',
  resolved: 'Resolved',
};

function formatTimestamp(ts?: number): string {
  if (!ts) return '—';
  const date = new Date(ts * 1000);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString();
}

function shortenAddress(address: string): string {
  if (!address) return '';
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export default function Dispute() {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();
  const { publicKey } = useWallet();
  const { program, loading: programLoading, error: programError } = useProgram();
  const { status: txStatus, signature, reset: resetTx } = useTransactionStatus();

  const [dispute, setDispute] = useState<DisputeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const [evidenceUri, setEvidenceUri] = useState('');
  const [evidenceDescription, setEvidenceDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const supportsSubmitEvidence = useMemo(() => {
    if (!program) return false;
    const methods = (program as unknown as { methods?: Record<string, unknown> }).methods;
    return Boolean(methods && typeof methods.submitEvidence === 'function');
  }, [program]);

  const fetchDispute = useCallback(async () => {
    if (!program || !jobId) return;
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const jobPubkey = new PublicKey(jobId);
      const account = await (program.account as unknown as {
        dispute?: { fetchNullable: (key: PublicKey) => Promise<unknown> };
      }).dispute?.fetchNullable(jobPubkey);

      if (!account) {
        setNotFound(true);
        setDispute(null);
        return;
      }

      const raw = account as Record<string, unknown>;
      const evidenceRaw = (raw.evidence as Array<Record<string, unknown>> | undefined) ?? [];
      const evidence: EvidenceEntry[] = evidenceRaw.map((e) => ({
        uri: String(e.uri ?? ''),
        description: String(e.description ?? ''),
        submitter: String(e.submitter ?? ''),
        timestamp: Number(e.timestamp ?? 0),
      }));

      const resolved = Boolean(raw.resolved);
      const outcomeRaw = raw.outcome ?? raw.resolution;
      let outcome: string | undefined;
      if (outcomeRaw !== undefined && outcomeRaw !== null) {
        if (typeof outcomeRaw === 'string') {
          outcome = outcomeRaw;
        } else if (typeof outcomeRaw === 'object') {
          outcome = Object.keys(outcomeRaw as Record<string, unknown>)[0];
        }
      }

      const feeRaw = raw.fee ?? raw.disputeFee;
      const fee = feeRaw !== undefined && feeRaw !== null ? Number(feeRaw) : undefined;

      const raisedAt = Number(raw.raisedAt ?? raw.createdAt ?? 0);
      const resolvedAt = raw.resolvedAt !== undefined ? Number(raw.resolvedAt) : undefined;

      let status = 'raised';
      if (resolved) status = 'resolved';
      else if (evidence.length > 0) status = 'evidence';

      setDispute({
        jobId,
        raisedBy: String(raw.raisedBy ?? raw.initiator ?? ''),
        raisedAt,
        evidence,
        resolved,
        resolvedAt,
        outcome,
        fee,
        status,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load dispute';
      if (message.toLowerCase().includes('could not find') || message.toLowerCase().includes('account does not exist')) {
        setNotFound(true);
        setDispute(null);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  }, [program, jobId]);

  useEffect(() => {
    if (programLoading) return;
    if (programError) {
      setError(programError);
      setLoading(false);
      return;
    }
    if (!jobId) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    void fetchDispute();
  }, [programLoading, programError, jobId, fetchDispute]);

  useEffect(() => {
    if (txStatus === 'confirmed') {
      toast.success('Evidence submitted successfully');
      setEvidenceUri('');
      setEvidenceDescription('');
      setPreviewOpen(false);
      resetTx();
      void fetchDispute();
    } else if (txStatus === 'failed') {
      toast.error('Evidence submission failed');
      resetTx();
    }
  }, [txStatus, resetTx, fetchDispute]);

  const timeline: TimelineEvent[] = useMemo(() => {
    if (!dispute) return [];
    const events: TimelineEvent[] = [
      {
        state: 'raised',
        label: 'Dispute Raised',
        timestamp: dispute.raisedAt,
        detail: dispute.raisedBy ? `Raised by ${shortenAddress(dispute.raisedBy)}` : undefined,
      },
    ];

    const latestEvidence = dispute.evidence.length
      ? dispute.evidence.reduce((a, b) => (b.timestamp > a.timestamp ? b : a))
      : undefined;

    events.push({
      state: 'evidence',
      label: 'Evidence Submitted',
      timestamp: latestEvidence?.timestamp,
      detail: dispute.evidence.length
        ? `${dispute.evidence.length} evidence ${dispute.evidence.length === 1 ? 'entry' : 'entries'}`
        : 'Awaiting evidence',
    });

    events.push({
      state: 'resolved',
      label: 'Resolved',
      timestamp: dispute.resolvedAt,
      detail: dispute.resolved ? dispute.outcome ?? 'Resolved' : 'Pending resolution',
    });

    return events;
  }, [dispute]);

  const validateForm = (): boolean => {
    setFormError(null);
    const uri = evidenceUri.trim();
    const description = evidenceDescription.trim();

    if (!uri) {
      setFormError('Evidence URI is required.');
      return false;
    }
    if (!/^(ipfs:\/\/|https?:\/\/)/i.test(uri)) {
      setFormError('Evidence URI must start with ipfs://, http:// or https://.');
      return false;
    }
    if (description.length < 3) {
      setFormError('Description must be at least 3 characters.');
      return false;
    }
    if (description.length > 500) {
      setFormError('Description must be 500 characters or fewer.');
      return false;
    }
    return true;
  };

  const handlePreview = () => {
    if (!validateForm()) return;
    setPreviewOpen(true);
  };

  const handleSubmit = async () => {
    if (!program || !publicKey || !jobId) return;
    if (!validateForm()) return;

    setSubmitting(true);
    try {
      const jobPubkey = new PublicKey(jobId);
      const methods = (program as unknown as {
        methods: {
          submitEvidence: (uri: string, description: string) => {
            accounts: (acc: Record<string, PublicKey>) => { rpc: () => Promise<string> };
          };
        };
      }).methods;

      const tx = await methods
        .submitEvidence(evidenceUri.trim(), evidenceDescription.trim())
        .accounts({
          job: jobPubkey,
          submitter: publicKey,
        })
        .rpc();

      if (tx) {
        toast.success('Evidence submission sent');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Submission failed';
      toast.error(message);
      setSubmitting(false);
    }
  };

  if (programLoading || loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <LoadingSpinner label="Loading dispute…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <ErrorState message={error} onRetry={() => void fetchDispute()} />
      </div>
    );
  }

  if (notFound || !dispute) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <EmptyState
          title="Dispute not found"
          description={`No dispute exists for job ${jobId ?? ''}.`}
          actionLabel="Back to jobs"
          onAction={() => navigate('/jobs')}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Dispute</h1>
        <p className="mt-1 text-sm text-gray-500">
          Job <span className="font-mono">{shortenAddress(dispute.jobId)}</span>
        </p>
        <span className="mt-2 inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
          {DISPUTE_STATUS_MAP[dispute.status] ?? dispute.status}
        </span>
      </header>

      <section className="mb-10" aria-labelledby="timeline-heading">
        <h2 id="timeline-heading" className="mb-4 text-lg font-semibold text-gray-900">
          Timeline
        </h2>
        <ol className="relative border-l border-gray-200 pl-6">
          {timeline.map((event) => {
            const reached =
              event.state === 'raised' ||
              (event.state === 'evidence' && dispute.evidence.length > 0) ||
              (event.state === 'resolved' && dispute.resolved);
            return (
              <li key={event.state} className="mb-8 last:mb-0">
                <span
                  className={`absolute -left-[9px] flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                    reached
                      ? 'border-emerald-500 bg-emerald-500'
                      : 'border-gray-300 bg-white'
                  }`}
                  aria-hidden="true"
                />
                <div className="flex flex-col">
                  <span
                    className={`text-sm font-semibold ${
                      reached ? 'text-gray-900' : 'text-gray-400'
                    }`}
                  >
                    {event.label}
                  </span>
                  <span className="text-xs text-gray-500">
                    {event.timestamp ? formatTimestamp(event.timestamp) : 'Pending'}
                  </span>
                  {event.detail && (
                    <span className="mt-1 text-xs text-gray-600">{event.detail}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {dispute.resolved && (
        <section className="mb-10 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <h2 className="mb-2 text-lg font-semibold text-emerald-900">Resolution</h2>
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-emerald-700">Outcome</dt>
              <dd className="font-medium text-emerald-900">
                {dispute.outcome ?? 'Resolved'}
              </dd>
            </div>
            <div>
              <dt className="text-emerald-700">Fee</dt>
              <dd className="font-medium text-emerald-900">
                {dispute.fee !== undefined ? `${dispute.fee}` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-emerald-700">Resolved at</dt>
              <dd className="font-medium text-emerald-900">
                {formatTimestamp(dispute.resolvedAt)}
              </dd>
            </div>
          </dl>
        </section>
      )}

      <section className="mb-10" aria-labelledby="evidence-heading">
        <h2 id="evidence-heading" className="mb-4 text-lg font-semibold text-gray-900">
          Evidence
        </h2>
        {dispute.evidence.length === 0 ? (
          <p className="text-sm text-gray-500">No evidence has been submitted yet.</p>
        ) : (
          <ul className="space-y-3">
            {dispute.evidence.map((entry, idx) => {
              const href = ipfsToHttp(entry.uri);
              return (
                <li
                  key={`${entry.uri}-${idx}`}
                  className="rounded-lg border border-gray-200 p-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900">
                        {entry.description || 'No description'}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        {shortenAddress(entry.submitter)} · {formatTimestamp(entry.timestamp)}
                      </p>
                    </div>
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-sm font-medium text-indigo-600 hover:text-indigo-500"
                    >
                      View on IPFS
                    </a>
                  </div>
                  <p className="mt-2 truncate font-mono text-xs text-gray-400">{entry.uri}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {supportsSubmitEvidence && !dispute.resolved && (
        <section className="mb-10" aria-labelledby="submit-heading">
          <h2 id="submit-heading" className="mb-4 text-lg font-semibold text-gray-900">
            Submit Evidence
          </h2>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              handlePreview();
            }}
          >
            <div>
              <label htmlFor="evidence-uri" className="block text-sm font-medium text-gray-700">
                Evidence URI
              </label>
              <input
                id="evidence-uri"
                type="text"
                value={evidenceUri}
                onChange={(e) => setEvidenceUri(e.target.value)}
                placeholder="ipfs://…"
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                disabled={submitting}
              />
            </div>
            <div>
              <label
                htmlFor="evidence-description"
                className="block text-sm font-medium text-gray-700"
              >
                Description
              </label>
              <textarea
                id="evidence-description"
                value={evidenceDescription}
                onChange={(e) => setEvidenceDescription(e.target.value)}
                rows={3}
                placeholder="Describe the evidence…"
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                disabled={submitting}
              />
            </div>
            {formError && <p className="text-sm text-red-600">{formError}</p>}
            <button
              type="submit"
              disabled={submitting || !publicKey}
              className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Submitting…' : 'Preview & Submit'}
            </button>
            {!publicKey && (
              <p className="text-xs text-gray-500">Connect your wallet to submit evidence.</p>
            )}
          </form>

          {previewOpen && (
            <SimulationPreview
              open={previewOpen}
              onClose={() => setPreviewOpen(false)}
              onConfirm={() => void handleSubmit()}
              title="Submit Evidence"
              description={`URI: ${evidenceUri}\nDescription: ${evidenceDescription}`}
              loading={submitting}
            />
          )}

          {signature && <TransactionStatus signature={signature} status={txStatus} />}
        </section>
      )}
    </div>
  );
}