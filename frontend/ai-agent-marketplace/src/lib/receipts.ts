export interface ReceiptJob {
  id: string;
  title?: string;
  description?: string;
  status?: string;
  createdAt?: string | number | Date;
  completedAt?: string | number | Date;
  amount?: string | number;
  currency?: string;
  fee?: string | number;
  agent?: string;
  client?: string;
  txHash?: string;
  paymentTxHash?: string;
  [key: string]: unknown;
}

export interface ReceiptPayment {
  id?: string;
  jobId?: string;
  amount?: string | number;
  fee?: string | number;
  currency?: string;
  status?: string;
  txHash?: string;
  createdAt?: string | number | Date;
  completedAt?: string | number | Date;
  [key: string]: unknown;
}

export interface Receipt {
  jobId: string;
  title: string;
  status: string;
  client: string;
  agent: string;
  currency: string;
  amount: number;
  fee: number;
  total: number;
  txHashes: string[];
  createdAtISO: string;
  createdAtLocal: string;
  completedAtISO: string;
  completedAtLocal: string;
  generatedAtISO: string;
  generatedAtLocal: string;
}

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
}

const DEFAULT_CURRENCY = 'USD';

function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9eE+\-.]/g, '').trim();
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && /^\d+$/.test(trimmed)) {
      const ms = numeric < 1e12 ? numeric * 1000 : numeric;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function toISOString(value: unknown): string {
  const date = toDate(value);
  return date ? date.toISOString() : '';
}

export function toLocalString(value: unknown): string {
  const date = toDate(value);
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offsetHours = pad(Math.floor(absOffset / 60));
  const offsetMins = pad(absOffset % 60);
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds} ${sign}${offsetHours}:${offsetMins}`;
}

function collectTxHashes(
  job?: ReceiptJob | null,
  payments?: ReceiptPayment[] | null,
): string[] {
  const hashes: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) {
      const v = value.trim();
      if (!hashes.includes(v)) hashes.push(v);
    }
  };

  if (job) {
    push(job.txHash);
    push(job.paymentTxHash);
    if (Array.isArray(job.txHashes)) {
      (job.txHashes as unknown[]).forEach(push);
    }
  }

  if (Array.isArray(payments)) {
    for (const payment of payments) {
      if (!payment) continue;
      push(payment.txHash);
      if (Array.isArray(payment.txHashes)) {
        (payment.txHashes as unknown[]).forEach(push);
      }
    }
  }

  return hashes;
}

export function buildReceipt(
  job: ReceiptJob,
  payments?: ReceiptPayment[] | null,
): Receipt {
  const relatedPayments = Array.isArray(payments)
    ? payments.filter(
        (p) => !p.jobId || !job.id || String(p.jobId) === String(job.id),
      )
    : [];

  let amount = toNumber(job.amount);
  let fee = toNumber(job.fee);

  if (relatedPayments.length > 0) {
    const paymentAmount = relatedPayments.reduce(
      (sum, p) => sum + toNumber(p.amount),
      0,
    );
    const paymentFee = relatedPayments.reduce(
      (sum, p) => sum + toNumber(p.fee),
      0,
    );
    if (amount === 0 && paymentAmount !== 0) amount = paymentAmount;
    if (fee === 0 && paymentFee !== 0) fee = paymentFee;
  }

  const currency =
    (typeof job.currency === 'string' && job.currency) ||
    (relatedPayments.find(
      (p) => typeof p.currency === 'string' && p.currency,
    )?.currency as string | undefined) ||
    DEFAULT_CURRENCY;

  const completedSource =
    job.completedAt ??
    relatedPayments
      .map((p) => p.completedAt ?? p.createdAt)
      .filter((v) => v !== undefined && v !== null)
      .sort((a, b) => {
        const da = toDate(a)?.getTime() ?? 0;
        const db = toDate(b)?.getTime() ?? 0;
        return db - da;
      })[0];

  const now = new Date();

  return {
    jobId: String(job.id ?? ''),
    title: String(job.title ?? job.description ?? ''),
    status: String(job.status ?? ''),
    client: String(job.client ?? ''),
    agent: String(job.agent ?? ''),
    currency,
    amount,
    fee,
    total: amount + fee,
    txHashes: collectTxHashes(job, relatedPayments),
    createdAtISO: toISOString(job.createdAt),
    createdAtLocal: toLocalString(job.createdAt),
    completedAtISO: toISOString(completedSource),
    completedAtLocal: toLocalString(completedSource),
    generatedAtISO: now.toISOString(),
    generatedAtLocal: toLocalString(now),
  };
}

export function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str: string;
  if (value instanceof Date) {
    str = value.toISOString();
  } else if (typeof value === 'object') {
    try {
      str = JSON.stringify(value);
    } catch {
      str = String(value);
    }
  } else {
    str = String(value);
  }

  // Guard against CSV formula injection.
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv<T>(
  rows: T[],
  columns: CsvColumn<T>[],
  options: { includeHeader?: boolean } = {},
): string {
  const includeHeader = options.includeHeader !== false;
  const lines: string[] = [];

  if (includeHeader) {
    lines.push(columns.map((c) => escapeCsvValue(c.header)).join(','));
  }

  for (const row of rows) {
    lines.push(
      columns
        .map((c) => {
          try {
            return escapeCsvValue(c.value(row));
          } catch {
            return '';
          }
        })
        .join(','),
    );
  }

  return lines.join('\r\n');
}

export interface HistoryEntry {
  jobId: string;
  title: string;
  status: string;
  client: string;
  agent: string;
  currency: string;
  amount: number;
  fee: number;
  total: number;
  txHashes: string[];
  createdAtISO: string;
  createdAtLocal: string;
  completedAtISO: string;
  completedAtLocal: string;
}

export const HISTORY_CSV_COLUMNS: CsvColumn<HistoryEntry>[] = [
  { header: 'Job ID', value: (r) => r.jobId },
  { header: 'Title', value: (r) => r.title },
  { header: 'Status', value: (r) => r.status },
  { header: 'Client', value: (r) => r.client },
  { header: 'Agent', value: (r) => r.agent },
  { header: 'Currency', value: (r) => r.currency },
  { header: 'Amount', value: (r) => r.amount },
  { header: 'Fee', value: (r) => r.fee },
  { header: 'Total', value: (r) => r.total },
  { header: 'Tx Hashes', value: (r) => r.txHashes.join(' ') },
  { header: 'Created At (ISO)', value: (r) => r.createdAtISO },
  { header: 'Created At (Local)', value: (r) => r.createdAtLocal },
  { header: 'Completed At (ISO)', value: (r) => r.completedAtISO },
  { header: 'Completed At (Local)', value: (r) => r.completedAtLocal },
];

export function buildHistoryEntries(
  jobs: ReceiptJob[],
  payments?: ReceiptPayment[] | null,
): HistoryEntry[] {
  const completed = (jobs || []).filter((job) => {
    if (!job) return false;
    const status = String(job.status ?? '').toLowerCase();
    if (status === 'completed' || status === 'complete' || status === 'done') {
      return true;
    }
    return Boolean(job.completedAt);
  });

  return completed.map((job) => {
    const receipt = buildReceipt(job, payments);
    return {
      jobId: receipt.jobId,
      title: receipt.title,
      status: receipt.status,
      client: receipt.client,
      agent: receipt.agent,
      currency: receipt.currency,
      amount: receipt.amount,
      fee: receipt.fee,
      total: receipt.total,
      txHashes: receipt.txHashes,
      createdAtISO: receipt.createdAtISO,
      createdAtLocal: receipt.createdAtLocal,
      completedAtISO: receipt.completedAtISO,
      completedAtLocal: receipt.completedAtLocal,
    };
  });
}

export function exportHistoryToCsv(
  jobs: ReceiptJob[],
  payments?: ReceiptPayment[] | null,
): string {
  const entries = buildHistoryEntries(jobs, payments);
  return toCsv(entries, HISTORY_CSV_COLUMNS);
}

export function downloadCsv(
  filename: string,
  csv: string,
  options: { bom?: boolean } = {},
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const bom = options.bom !== false ? '\uFEFF' : '';
  const blob = new Blob([bom + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadHistoryCsv(
  jobs: ReceiptJob[],
  payments?: ReceiptPayment[] | null,
  filename?: string,
): void {
  const csv = exportHistoryToCsv(jobs, payments);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadCsv(filename ?? `job-history-${stamp}.csv`, csv);
}

export function formatReceiptText(receipt: Receipt): string {
  const lines = [
    `Receipt for Job ${receipt.jobId}`,
    receipt.title ? `Title: ${receipt.title}` : '',
    `Status: ${receipt.status}`,
    receipt.client ? `Client: ${receipt.client}` : '',
    receipt.agent ? `Agent: ${receipt.agent}` : '',
    `Amount: ${receipt.amount} ${receipt.currency}`,
    `Fee: ${receipt.fee} ${receipt.currency}`,
    `Total: ${receipt.total} ${receipt.currency}`,
    receipt.txHashes.length
      ? `Tx Hashes: ${receipt.txHashes.join(', ')}`
      : 'Tx Hashes: (none)',
    receipt.createdAtISO
      ? `Created: ${receipt.createdAtISO} (${receipt.createdAtLocal})`
      : '',
    receipt.completedAtISO
      ? `Completed: ${receipt.completedAtISO} (${receipt.completedAtLocal})`
      : '',
    `Generated: ${receipt.generatedAtISO} (${receipt.generatedAtLocal})`,
  ];
  return lines.filter(Boolean).join('\n');
}