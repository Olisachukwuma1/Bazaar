/**
 * Retry helpers for Soroban transaction submission (#287).
 *
 * Two classes of transient failure require distinct recovery strategies:
 *
 *   txBadSeq  — the account's sequence number on-chain no longer matches the
 *               one baked into the transaction (a concurrent tx consumed it).
 *               Recovery: re-fetch the account, rebuild, re-sign, re-submit.
 *
 *   Timeout   — the RPC acknowledged submission but the tx never landed within
 *               the polling deadline. Outcome is unknown (may still land).
 *               Recovery: re-submit the same signed XDR (Stellar deduplicates
 *               identical txs by hash) and resume polling.
 *
 * Both are bounded to MAX_RETRIES attempts so they cannot loop forever.
 */

/** Maximum number of rebuild-and-resubmit attempts for txBadSeq. */
export const MAX_BAD_SEQ_RETRIES = 3;

/** Maximum number of re-submit attempts when polling times out. */
export const MAX_TIMEOUT_RETRIES = 2;

/** Error thrown after the polling deadline passes without confirmation. */
export class TxTimeoutError extends Error {
  constructor(
    public readonly hash: string,
    public readonly attempt: number,
  ) {
    super(
      `Transaction ${hash.slice(0, 8)}…${hash.slice(-4)} did not confirm within the ` +
        `expected time (attempt ${attempt}). It may still land — check the explorer for ` +
        `its current status.`,
    );
    this.name = 'TxTimeoutError';
  }
}

/** Error thrown when the RPC returns a hard failure code (e.g. txFailed). */
export class TxFailedError extends Error {
  constructor(
    public readonly hash: string,
    public readonly resultStatus: string,
  ) {
    super(`Transaction ${hash.slice(0, 8)}…${hash.slice(-4)} failed on-chain (${resultStatus}).`);
    this.name = 'TxFailedError';
  }
}

/**
 * Returns true when a Soroban `sendTransaction` error response indicates a
 * bad-sequence-number rejection (txBadSeq).
 *
 * The error is surfaced either as a human-readable string in the error result
 * XDR decode or as a plain message from the RPC JSON-RPC layer.
 */
export function isBadSeqError(errorOrMessage: unknown): boolean {
  const text =
    typeof errorOrMessage === 'string'
      ? errorOrMessage
      : errorOrMessage instanceof Error
        ? errorOrMessage.message
        : typeof errorOrMessage === 'object' &&
            errorOrMessage !== null &&
            'message' in errorOrMessage
          ? String((errorOrMessage as { message: unknown }).message)
          : '';

  // Stellar error codes that indicate a sequence problem:
  //   txBadSeq           – sequence number does not match source account
  return /txBadSeq|bad_seq|bad sequence|sequence.*mismatch/i.test(text);
}

/**
 * Returns true when a send/poll error indicates the tx was submitted but
 * the outcome is UNKNOWN (timeout, not a hard failure).
 */
export function isTimeoutError(err: unknown): err is TxTimeoutError {
  return err instanceof TxTimeoutError;
}

/** Human-readable feedback message for a retry attempt. */
export function retryFeedback(type: 'bad_seq' | 'timeout', attempt: number): string {
  if (type === 'bad_seq') {
    return `Sequence number conflict — refreshing account and rebuilding transaction (attempt ${attempt})…`;
  }
  return `Transaction not yet confirmed — retrying submission (attempt ${attempt})…`;
}
