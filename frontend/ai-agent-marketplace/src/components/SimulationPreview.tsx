/**
 * SimulationPreview (#286)
 *
 * Shows estimated fees and auth entries from a Soroban simulation result
 * before the user is prompted to sign. The user can confirm or cancel.
 *
 * Usage:
 *   const { confirm, SimulationPreviewModal } = useSimulationPreview();
 *   // …after assembling the tx:
 *   const confirmed = await confirm({ fee: prepared.fee, simResult });
 *   if (!confirmed) throw new Error('Transaction cancelled.');
 */
import React, { useCallback, useRef, useState } from 'react';
import { SorobanRpc } from '@stellar/stellar-sdk';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { formatTokenAmount, describeSimulationError } from '@/lib/marketplaceClient';

// ── fee/resource buffer config ────────────────────────────────────────────────
// Add a configurable buffer (default 10 %) on top of the simulated resource
// fee. Set VITE_FEE_BUFFER_PERCENT in your .env to override.
const FEE_BUFFER_PERCENT =
  Number(import.meta.env.VITE_FEE_BUFFER_PERCENT ?? 10) / 100;

export function withFeeBuffer(fee: string | number): string {
  const raw = Number(fee);
  return String(Math.ceil(raw * (1 + FEE_BUFFER_PERCENT)));
}

// ── types ─────────────────────────────────────────────────────────────────────

export interface SimulationPreviewParams {
  /** The assembled transaction's fee field (stroops). */
  fee: string;
  /** The full simulation result from rpc.simulateTransaction(). */
  simResult: SorobanRpc.Api.SimulateTransactionResponse;
  /** Optional USDC amount (raw i128 / bigint) for display. */
  usdcAmount?: bigint | null;
  /** Label for the action being performed, e.g. "Place Bid". */
  actionLabel?: string;
}

interface PreviewState {
  open: boolean;
  params: SimulationPreviewParams | null;
}

// ── hook ──────────────────────────────────────────────────────────────────────

/**
 * Returns a `confirm()` async function that shows the preview modal, plus the
 * `SimulationPreviewModal` element that must be rendered in the component tree.
 */
export function useSimulationPreview() {
  const [state, setState] = useState<PreviewState>({ open: false, params: null });
  // Store the pending resolve in a ref so the handleDecision callback never
  // captures a stale closure over `state`.
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const confirm = useCallback((params: SimulationPreviewParams): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
      setState({ open: true, params });
    });
  }, []);

  const handleDecision = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setState({ open: false, params: null });
  }, []);

  const modal = (
    <SimulationPreviewModal
      open={state.open}
      params={state.params}
      onConfirm={() => handleDecision(true)}
      onCancel={() => handleDecision(false)}
    />
  );

  return { confirm, SimulationPreviewModal: modal };
}

// ── component ─────────────────────────────────────────────────────────────────

interface SimulationPreviewModalProps {
  open: boolean;
  params: SimulationPreviewParams | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const SimulationPreviewModal: React.FC<SimulationPreviewModalProps> = ({
  open,
  params,
  onConfirm,
  onCancel,
}) => {
  if (!params) return null;

  const { fee, simResult, usdcAmount, actionLabel = 'Transaction' } = params;

  // Surface simulation errors before showing the fee.
  const isError = SorobanRpc.Api.isSimulationError(simResult);
  const errorMessage = isError
    ? describeSimulationError(
        (simResult as SorobanRpc.Api.SimulateTransactionErrorResponse).error,
      )
    : null;

  // Auth entries required by the simulation.
  const authCount =
    !isError && 'auth' in simResult && Array.isArray((simResult as any).auth)
      ? (simResult as any).auth.length
      : 0;

  const minResourceFee =
    !isError && 'minResourceFee' in simResult
      ? String(
          (simResult as SorobanRpc.Api.SimulateTransactionSuccessResponse).minResourceFee,
        )
      : null;

  const feeWithBuffer = withFeeBuffer(fee);
  const feeXlm = (Number(feeWithBuffer) / 1e7).toFixed(7);

  const title = isError ? 'Simulation Failed' : `Review ${actionLabel}`;
  const description = isError
    ? 'The simulation returned an error. No funds will move unless you proceed anyway.'
    : 'Review the estimated fees and authorization before signing.';

  return (
    <Modal isOpen={open} onClose={onCancel} title={title} description={description}>
      <div className="space-y-4">
        {isError ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4">
            <p className="text-sm font-semibold text-destructive mb-1">Simulation error</p>
            <p className="text-sm text-destructive/80">{errorMessage}</p>
          </div>
        ) : (
          <>
            {/* Fee breakdown */}
            <div className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Estimated network fee</span>
                <span className="font-mono font-semibold">{feeXlm} XLM</span>
              </div>
              {minResourceFee && (
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Min resource fee (simulated)</span>
                  <span className="font-mono">
                    {(Number(minResourceFee) / 1e7).toFixed(7)} XLM
                  </span>
                </div>
              )}
              {FEE_BUFFER_PERCENT > 0 && (
                <p className="text-xs text-muted-foreground border-t pt-2">
                  Includes a {Math.round(FEE_BUFFER_PERCENT * 100)}% buffer above the
                  simulated resource fee.
                </p>
              )}
              {usdcAmount != null && usdcAmount > 0n && (
                <div className="flex items-center justify-between border-t pt-2">
                  <span className="text-muted-foreground">USDC amount</span>
                  <span className="font-mono font-semibold">
                    {formatTokenAmount(usdcAmount, 7)} USDC
                  </span>
                </div>
              )}
            </div>

            {/* Auth entries notice */}
            {authCount > 0 && (
              <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                ℹ️ This transaction requires{' '}
                <strong>
                  {authCount} authorization {authCount === 1 ? 'entry' : 'entries'}
                </strong>{' '}
                — your wallet will prompt you to sign {authCount === 1 ? 'it' : 'them'}.
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Your wallet may show a slightly different final fee — this estimate is based
              on the network state at simulation time.
            </p>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {isError ? (
            <Button
              variant="destructive"
              onClick={onConfirm}
              aria-label="Proceed with transaction despite simulation error"
            >
              Proceed Anyway
            </Button>
          ) : (
            <Button onClick={onConfirm}>Sign &amp; Submit</Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
