/**
 * Transaction History page (#285).
 *
 * Lists every contract invocation the connected wallet has submitted,
 * ordered newest-first. Each row shows the action label, status, timestamp,
 * and a link to stellar.expert.
 *
 * Data sources (in priority order):
 *   1. The local `useTxTracker` Zustand store (persisted to localStorage).
 *      This covers transactions submitted by this browser session.
 *   2. When a Horizon indexer URL is configured (VITE_HORIZON_URL), Horizon
 *      operation records are also fetched and merged so the user sees a fuller
 *      history even after clearing the store.
 *
 * Both sources work independently — the page is fully functional with or
 * without an indexer (acceptance criterion from #285).
 *
 * Pagination: the local store shows up to MAX_TRACKED (20) entries per page;
 * Horizon results are paginated via cursor-based infinite scroll.
 */
import React, { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useWallet } from '@/contexts/WalletContext';
import { useTxTracker, explorerTxUrl, type TrackedTx, type TxStatus } from '@/lib/txTracker';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  XCircle,
  Clock,
  History,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  downloadCsv,
  buildHistoryCsv,
  downloadReceipt,
  type ReceiptData,
} from '@/lib/exportUtils';

// ── Horizon indexer integration (optional) ────────────────────────────────────

interface HorizonOperation {
  id: string;
  type: string;
  created_at: string;
  transaction_hash: string;
  transaction_successful: boolean;
}

interface HorizonPage {
  _embedded: { records: HorizonOperation[] };
  _links: { next?: { href: string } };
}

const PAGE_SIZE = 20;
const HORIZON_URL =
  import.meta.env.VITE_HORIZON_URL ??
  'https://horizon-testnet.stellar.org';

async function fetchHorizonPage(
  publicKey: string,
  cursor?: string,
): Promise<{ records: HorizonOperation[]; nextCursor: string | null }> {
  const url = new URL(`${HORIZON_URL}/accounts/${publicKey}/operations`);
  url.searchParams.set('limit', String(PAGE_SIZE));
  url.searchParams.set('order', 'desc');
  if (cursor) url.searchParams.set('cursor', cursor);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Horizon returned ${res.status}`);
  const data: HorizonPage = await res.json();

  const records = data._embedded?.records ?? [];
  const nextHref = data._links?.next?.href;
  const nextCursor =
    nextHref
      ? (new URL(nextHref).searchParams.get('cursor') ?? null)
      : null;

  return { records, nextCursor };
}

// ── helpers ───────────────────────────────────────────────────────────────────

function formatDate(ts: number): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(ts));
}

function formatIso(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** ISO-8601 timestamp for the given epoch millis. */
function toIsoString(ts: number): string {
  return new Date(ts).toISOString();
}

/** ISO-8601 timestamp for the given ISO string. */
function normalizeIso(iso: string): string {
  return new Date(iso).toISOString();
}

const STATUS_LABEL: Record<TxStatus, string> = {
  pending: 'Pending',
  success: 'Confirmed',
  failed: 'Failed',
};

const StatusBadge: React.FC<{ status: TxStatus }> = ({ status }) => {
  const variants: Record<TxStatus, string> = {
    pending: 'bg-yellow-500/10 text-yellow-600',
    success: 'bg-green-500/10 text-green-600',
    failed: 'bg-destructive/10 text-destructive',
  };
  const icons: Record<TxStatus, React.ReactNode> = {
    pending: <Loader2 className="h-3 w-3 animate-spin" />,
    success: <CheckCircle2 className="h-3 w-3" />,
    failed: <XCircle className="h-3 w-3" />,
  };
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        variants[status],
      )}
    >
      {icons[status]}
      {STATUS_LABEL[status]}
    </span>
  );
};

// ── local store row ───────────────────────────────────────────────────────────

const LocalTxRow: React.FC<{
  tx: TrackedTx;
  onDismiss: () => void;
  onDownloadReceipt: () => void;
}> = ({ tx, onDismiss, onDownloadReceipt }) => (
  <li className="flex flex-col sm:flex-row sm:items-center gap-2 px-4 py-3 text-sm hover:bg-muted/30 transition-colors">
    <div className="flex-1 min-w-0">
      <p className="font-medium capitalize truncate">{tx.label.replace(/_/g, ' ')}</p>
      <div className="flex items-center gap-2 mt-0.5">
        <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
        <span className="text-xs text-muted-foreground" title={toIsoString(tx.submittedAt)}>
          {formatDate(tx.submittedAt)}
        </span>
        <span className="text-xs text-muted-foreground/70 hidden sm:inline">
          ({toIsoString(tx.submittedAt)})
        </span>
      </div>
    </div>
    <div className="flex items-center gap-3 shrink-0">
      <StatusBadge status={tx.status} />
      <a
        href={explorerTxUrl(tx.hash, tx.networkPassphrase)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
        aria-label={`View transaction ${tx.hash.slice(0, 8)} on explorer`}
      >
        {tx.hash.slice(0, 8)}…{tx.hash.slice(-4)}
        <ExternalLink className="h-3 w-3" />
      </a>
      {tx.status === 'success' && (
        <button
          onClick={onDownloadReceipt}
          className="text-xs text-muted-foreground hover:text-primary"
          aria-label="Download receipt"
          title="Download receipt"
        >
          Receipt
        </button>
      )}
      {tx.status !== 'pending' && (
        <button
          onClick={onDismiss}
          className="text-xs text-muted-foreground hover:text-destructive"
          aria-label="Remove from history"
        >
          ✕
        </button>
      )}
    </div>
  </li>
);

// ── Horizon row ───────────────────────────────────────────────────────────────

const HorizonRow: React.FC<{ op: HorizonOperation; networkPassphrase: string }> = ({
  op,
  networkPassphrase,
}) => (
  <li className="flex flex-col sm:flex-row sm:items-center gap-2 px-4 py-3 text-sm hover:bg-muted/30 transition-colors">
    <div className="flex-1 min-w-0">
      <p className="font-medium capitalize truncate">{op.type.replace(/_/g, ' ')}</p>
      <div className="flex items-center gap-2 mt-0.5">
        <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
        <span className="text-xs text-muted-foreground" title={normalizeIso(op.created_at)}>
          {formatIso(op.created_at)}
        </span>
        <span className="text-xs text-muted-foreground/70 hidden sm:inline">
          ({normalizeIso(op.created_at)})
        </span>
      </div>
    </div>
    <div className="flex items-center gap-3 shrink-0">
      <StatusBadge status={op.transaction_successful ? 'success' : 'failed'} />
      <a
        href={explorerTxUrl(op.transaction_hash, networkPassphrase)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
        aria-label={`View transaction ${op.transaction_hash.slice(0, 8)} on explorer`}
      >
        {op.transaction_hash.slice(0, 8)}…{op.transaction_hash.slice(-4)}
        <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  </li>
);

// ── page component ────────────────────────────────────────────────────────────

export const TransactionHistory: React.FC = () => {
  const { publicKey, isConnected } = useWallet();
  const { txs, dismiss } = useTxTracker();

  // Pagination for the local store (simple slice-based).
  const [localPage, setLocalPage] = useState(1);
  const localTotalPages = Math.max(1, Math.ceil(txs.length / PAGE_SIZE));
  const localPageTxs = txs.slice((localPage - 1) * PAGE_SIZE, localPage * PAGE_SIZE);

  // Horizon indexer query (infinite scroll / cursor pagination).
  const horizonQuery = useInfiniteQuery({
    queryKey: ['horizon-operations', publicKey],
    queryFn: async ({ pageParam }) => {
      if (!publicKey) return { records: [], nextCursor: null };
      return fetchHorizonPage(publicKey, pageParam as string | undefined);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    initialPageParam: undefined as string | undefined,
    enabled: Boolean(publicKey),
    staleTime: 1000 * 60 * 2,
  });

  // Determine whether we're using the indexer (at least one successful page).
  const hasHorizonData =
    (horizonQuery.data?.pages?.[0]?.records?.length ?? 0) > 0;

  const networkPassphrase =
    txs[0]?.networkPassphrase ?? 'Test SDF Network ; September 2015';

  const horizonRecords = useMemo(
    () => horizonQuery.data?.pages.flatMap((page) => page.records) ?? [],
    [horizonQuery.data],
  );

  const handleExportCsv = () => {
    const rows = [
      ...txs.map((tx) => ({
        source: 'local' as const,
        action: tx.label.replace(/_/g, ' '),
        status: tx.status,
        timestampIso: toIsoString(tx.submittedAt),
        timestampLocal: formatDate(tx.submittedAt),
        txHash: tx.hash,
        explorerUrl: explorerTxUrl(tx.hash, tx.networkPassphrase),
      })),
      ...horizonRecords.map((op) => ({
        source: 'horizon' as const,
        action: op.type.replace(/_/g, ' '),
        status: op.transaction_successful ? 'success' : 'failed',
        timestampIso: normalizeIso(op.created_at),
        timestampLocal: formatIso(op.created_at),
        txHash: op.transaction_hash,
        explorerUrl: explorerTxUrl(op.transaction_hash, networkPassphrase),
      })),
    ];
    const csv = buildHistoryCsv(rows);
    downloadCsv(csv, `transaction-history-${publicKey.slice(0, 8)}.csv`);
  };

  const handleDownloadReceipt = (tx: TrackedTx) => {
    const receipt: ReceiptData = {
      jobId: tx.hash,
      action: tx.label.replace(/_/g, ' '),
      status: tx.status,
      timestampIso: toIsoString(tx.submittedAt),
      timestampLocal: formatDate(tx.submittedAt),
      txHash: tx.hash,
      explorerUrl: explorerTxUrl(tx.hash, tx.networkPassphrase),
      networkPassphrase: tx.networkPassphrase,
      walletAddress: publicKey,
    };
    downloadReceipt(receipt, `receipt-${tx.hash.slice(0, 8)}.txt`);
  };

  if (!isConnected || !publicKey) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="max-w-sm w-full mx-4">
          <CardContent className="p-8 text-center">
            <History className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h2 className="text-xl font-bold mb-2">Wallet not connected</h2>
            <p className="text-muted-foreground">
              Connect your wallet to view your transaction history.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between">
            <h1 className="flex items-center gap-2 text-xl font-bold">
              <History className="h-5 w-5" />
              Transaction History
            </h1>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={txs.length === 0 && horizonRecords.length === 0}
                className="gap-2"
              >
                Export CSV
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => horizonQuery.refetch()}
                disabled={horizonQuery.isFetching}
                className="gap-2"
              >
                <RefreshCw
                  className={clsx('h-4 w-4', horizonQuery.isFetching && 'animate-spin')}
                />
                Refresh
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* ── Local store section ─────────────────────────────────────────── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">This browser's transactions</CardTitle>
            <CardDescription>
              Transactions submitted from this browser session, persisted locally.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {txs.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                No transactions yet. Submit a transaction to see it here.
              </p>
            ) : (
              <>
                <ul className="divide-y" aria-label="Local transaction history">
                  {localPageTxs.map((tx) => (
                    <LocalTxRow
                      key={tx.hash}
                      tx={tx}
                      onDismiss={() => dismiss(tx.hash)}
                      onDownloadReceipt={() => handleDownloadReceipt(tx)}
                    />
                  ))}
                </ul>
                {/* Pagination controls */}
                {localTotalPages > 1 && (
                  <div className="flex items-center justify-between px-4 py-3 border-t text-sm">
                    <span className="text-muted-foreground">
                      Page {localPage} of {localTotalPages}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={localPage === 1}
                        onClick={() => setLocalPage((p) => p - 1)}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={localPage === localTotalPages}
                        onClick={() => setLocalPage((p) => p + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* ── Horizon indexer section ─────────────────────────────────────── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">On-chain history</CardTitle>
            <CardDescription>
              All operations for your address fetched from{' '}
              <a
                href={HORIZON_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                Horizon
              </a>
              .{' '}
              {!hasHorizonData && !horizonQuery.isFetching
                ? 'No on-chain operations found.'
                : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {horizonQuery.isLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : horizonQuery.isError ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                Could not load Horizon data — the indexer may be unavailable. Local
                transactions above are always available.
              </p>
            ) : (
              <>
                <ul className="divide-y" aria-label="On-chain transaction history">
                  {horizonRecords.map((op) => (
                    <HorizonRow
                      key={op.id}
                      op={op}
                      networkPassphrase={networkPassphrase}
                    />
                  ))}
                </ul>
                {!hasHorizonData && (
                  <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                    No operations found for this address.
                  </p>
                )}
                {/* Infinite scroll load-more */}
                {horizonQuery.hasNextPage && (
                  <div className="flex justify-center px-4 py-4 border-t">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => horizonQuery.fetchNextPage()}
                      disabled={horizonQuery.isFetchingNextPage}
                      className="gap-2"
                    >
                      {horizonQuery.isFetchingNextPage ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : null}
                      Load more
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
};
