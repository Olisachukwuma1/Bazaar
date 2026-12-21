import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from './Modal';
import { notify } from '../utils/notify';

export type ReportEntityType = 'job' | 'agent';

export interface ReportAbuseProps {
  /** Type of entity being reported. */
  entityType: ReportEntityType;
  /** Identifier of the entity being reported (job id, agent id, etc.). */
  entityId: string;
  /** Optional label shown in the modal header, e.g. the job/agent title. */
  entityLabel?: string;
  /** Optional wallet address of the reporter. Only sent when the user opts in. */
  reporterAddress?: string;
  /** Optional custom button label. */
  buttonLabel?: string;
  /** Optional extra class names for the trigger button. */
  className?: string;
}

interface ReportReason {
  value: string;
  label: string;
}

const REPORT_REASONS: ReportReason[] = [
  { value: 'scam_fraud', label: 'Scam or fraud' },
  { value: 'illegal_content', label: 'Illegal content' },
  { value: 'spam', label: 'Spam' },
  { value: 'impersonation', label: 'Impersonation' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'other', label: 'Other' },
];

const RATE_LIMIT_STORAGE_KEY = 'report_abuse_timestamps_v1';
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // one report per entity per hour
const MAX_DETAILS_LENGTH = 1000;

type RateLimitMap = Record<string, number>;

function readRateLimitMap(): RateLimitMap {
  try {
    const raw = window.localStorage.getItem(RATE_LIMIT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as RateLimitMap;
    }
    return {};
  } catch {
    return {};
  }
}

function writeRateLimitMap(map: RateLimitMap): void {
  try {
    window.localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage failures (private mode, quota, etc.)
  }
}

function rateLimitKey(entityType: ReportEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

function getRemainingCooldownMs(key: string): number {
  const map = readRateLimitMap();
  const last = map[key];
  if (typeof last !== 'number') return 0;
  const elapsed = Date.now() - last;
  if (elapsed >= RATE_LIMIT_WINDOW_MS) return 0;
  return RATE_LIMIT_WINDOW_MS - elapsed;
}

function formatCooldown(ms: number): string {
  const totalMinutes = Math.ceil(ms / 60000);
  if (totalMinutes <= 1) return 'about a minute';
  if (totalMinutes < 60) return `${totalMinutes} minutes`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (minutes === 0) return `${hours} hour${hours > 1 ? 's' : ''}`;
  return `${hours}h ${minutes}m`;
}

const ReportAbuse: React.FC<ReportAbuseProps> = ({
  entityType,
  entityId,
  entityLabel,
  reporterAddress,
  buttonLabel = 'Report',
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [details, setDetails] = useState<string>('');
  const [includeAddress, setIncludeAddress] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldownMs, setCooldownMs] = useState<number>(0);

  const endpoint = useMemo(() => {
    const raw = import.meta.env?.VITE_REPORT_ABUSE_ENDPOINT;
    return typeof raw === 'string' ? raw.trim() : '';
  }, []);

  const key = useMemo(
    () => rateLimitKey(entityType, entityId),
    [entityType, entityId]
  );

  const refreshCooldown = useCallback(() => {
    setCooldownMs(getRemainingCooldownMs(key));
  }, [key]);

  useEffect(() => {
    refreshCooldown();
  }, [refreshCooldown]);

  useEffect(() => {
    if (!isOpen) return;
    refreshCooldown();
  }, [isOpen, refreshCooldown]);

  useEffect(() => {
    if (cooldownMs <= 0) return;
    const timer = window.setInterval(() => {
      refreshCooldown();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [cooldownMs, refreshCooldown]);

  const isRateLimited = cooldownMs > 0;

  const resetForm = useCallback(() => {
    setReason('');
    setDetails('');
    setIncludeAddress(false);
    setError(null);
  }, []);

  const handleOpen = useCallback(() => {
    refreshCooldown();
    setError(null);
    setIsOpen(true);
  }, [refreshCooldown]);

  const handleClose = useCallback(() => {
    if (isSubmitting) return;
    setIsOpen(false);
    resetForm();
  }, [isSubmitting, resetForm]);

  const buildPayload = useCallback(() => {
    const payload: Record<string, unknown> = {
      entityType,
      entityId,
      reason,
      details: details.trim() || undefined,
      reportedAt: new Date().toISOString(),
    };
    if (includeAddress && reporterAddress) {
      payload.reporterAddress = reporterAddress;
    }
    return payload;
  }, [entityType, entityId, reason, details, includeAddress, reporterAddress]);

  const recordSubmission = useCallback(() => {
    const map = readRateLimitMap();
    map[key] = Date.now();
    writeRateLimitMap(map);
    refreshCooldown();
  }, [key, refreshCooldown]);

  const handleSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (isSubmitting) return;

      if (isRateLimited) {
        const message = `You have already reported this ${entityType}. Please try again in ${formatCooldown(
          cooldownMs
        )}.`;
        setError(message);
        notify.error(message);
        return;
      }

      if (!reason) {
        const message = 'Please select a reason for your report.';
        setError(message);
        return;
      }

      if (details.length > MAX_DETAILS_LENGTH) {
        const message = `Details must be ${MAX_DETAILS_LENGTH} characters or fewer.`;
        setError(message);
        return;
      }

      setIsSubmitting(true);
      setError(null);

      try {
        if (endpoint) {
          const payload = buildPayload();
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

          if (!response.ok) {
            throw new Error(`Request failed with status ${response.status}`);
          }

          recordSubmission();
          notify.success('Thank you. Your report has been submitted.');
          setIsOpen(false);
          resetForm();
        } else {
          // Fallback: open a mailto link with the report details.
          const reasonLabel =
            REPORT_REASONS.find((r) => r.value === reason)?.label ?? reason;
          const subject = `Report abuse: ${entityType} ${entityId}`;
          const bodyLines = [
            `Entity type: ${entityType}`,
            `Entity ID: ${entityId}`,
            entityLabel ? `Entity: ${entityLabel}` : null,
            `Reason: ${reasonLabel}`,
            details.trim() ? `Details: ${details.trim()}` : null,
            includeAddress && reporterAddress
              ? `Reporter address: ${reporterAddress}`
              : null,
          ].filter(Boolean);

          const mailto = `mailto:support@example.com?subject=${encodeURIComponent(
            subject
          )}&body=${encodeURIComponent(bodyLines.join('\n'))}`;

          window.location.href = mailto;

          recordSubmission();
          notify.success('Your email client has been opened to send the report.');
          setIsOpen(false);
          resetForm();
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? `Failed to submit report: ${err.message}`
            : 'Failed to submit report. Please try again.';
        setError(message);
        notify.error(message);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      isSubmitting,
      isRateLimited,
      cooldownMs,
      entityType,
      reason,
      details,
      endpoint,
      buildPayload,
      recordSubmission,
      resetForm,
      entityId,
      entityLabel,
      includeAddress,
      reporterAddress,
    ]
  );

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={
          className ??
          'inline-flex items-center gap-1 rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-400 disabled:cursor-not-allowed disabled:opacity-50'
        }
        aria-label={`Report this ${entityType}`}
      >
        {buttonLabel}
      </button>

      <Modal isOpen={isOpen} onClose={handleClose} title={`Report ${entityType}`}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {entityLabel && (
            <p className="text-sm text-gray-600">
              Reporting: <span className="font-medium">{entityLabel}</span>
            </p>
          )}

          {isRateLimited && (
            <div
              role="alert"
              className="rounded-md border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-800"
            >
              You have already reported this {entityType}. Please try again in{' '}
              {formatCooldown(cooldownMs)}.
            </div>
          )}

          <fieldset disabled={isSubmitting || isRateLimited}>
            <legend className="mb-2 text-sm font-medium text-gray-700">
              Reason for report
            </legend>
            <div className="space-y-2">
              {REPORT_REASONS.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-center gap-2 text-sm text-gray-800"
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={option.value}
                    checked={reason === option.value}
                    onChange={(e) => setReason(e.target.value)}
                    className="h-4 w-4 text-red-600 focus:ring-red-500"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="report-details"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              Additional details (optional)
            </label>
            <textarea
              id="report-details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={MAX_DETAILS_LENGTH}
              rows={4}
              disabled={isSubmitting || isRateLimited}
              placeholder="Provide any additional context that may help us investigate."
              className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 disabled:bg-gray-100"
            />
            <p className="mt-1 text-right text-xs text-gray-500">
              {details.length}/{MAX_DETAILS_LENGTH}
            </p>
          </div>

          {reporterAddress && (
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={includeAddress}
                onChange={(e) => setIncludeAddress(e.target.checked)}
                disabled={isSubmitting || isRateLimited}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
              />
              <span>
                Include my wallet address so the team can follow up. By default
                your wallet address is not sent.
              </span>
            </label>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isRateLimited || !reason}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? 'Submitting…' : 'Submit report'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
};

export default ReportAbuse;