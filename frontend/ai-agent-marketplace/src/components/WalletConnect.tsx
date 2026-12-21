import React, { useCallback, useEffect, useState } from 'react';
import { Button } from './ui/Button';
import { Wallet, X, AlertCircle, Loader2 } from 'lucide-react';
import { useWallet, type WalletProviderInfo } from '../context/WalletContext';

interface WalletConnectProps {
  onConnect: () => void;
  /**
   * When `prominent` is true the button uses the primary filled style so it
   * stands out as the main CTA in the nav bar when no wallet is connected.
   * Defaults to false (outline style) for in-page usage.
   */
  prominent?: boolean;
}

const WALLET_ICONS: Record<string, string> = {
  xbull: '🐂',
  albedo: '🪐',
  lobstr: '🦞',
  freighter: '🚀',
};

const getWalletIcon = (wallet: WalletProviderInfo): string => {
  if (wallet.icon) return wallet.icon;
  return WALLET_ICONS[wallet.id.toLowerCase()] ?? '👛';
};

const getErrorMessage = (error: unknown): string => {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Something went wrong while connecting.';

  const message = raw.toLowerCase();

  if (
    message.includes('not installed') ||
    message.includes('not available') ||
    message.includes('unavailable') ||
    message.includes('not detected')
  ) {
    return 'This wallet is not installed or not available in this browser. Please install the extension or open the wallet app and try again.';
  }

  if (
    message.includes('reject') ||
    message.includes('denied') ||
    message.includes('declined') ||
    message.includes('cancel')
  ) {
    return 'Connection request was rejected. Please approve the request in your wallet and try again.';
  }

  if (message.includes('timeout') || message.includes('timed out')) {
    return 'The wallet did not respond in time. Please try again.';
  }

  return raw || 'Unable to connect to the selected wallet. Please try again.';
};

export const WalletConnect: React.FC<WalletConnectProps> = ({
  onConnect,
  prominent = false,
}) => {
  const {
    availableWallets,
    selectedWalletId,
    selectWallet,
    connect,
    isConnecting,
  } = useWallet();

  const [isOpen, setIsOpen] = useState(false);
  const [pendingWalletId, setPendingWalletId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const closeModal = useCallback(() => {
    if (isConnecting) return;
    setIsOpen(false);
    setPendingWalletId(null);
    setError(null);
  }, [isConnecting]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeModal]);

  const handleOpen = () => {
    setError(null);
    setPendingWalletId(null);
    setIsOpen(true);
  };

  const handleSelect = async (wallet: WalletProviderInfo) => {
    setError(null);
    setPendingWalletId(wallet.id);

    try {
      // Remember the choice via the context's persisted selection.
      selectWallet(wallet.id);
      await connect(wallet.id);
      setIsOpen(false);
      setPendingWalletId(null);
      onConnect();
    } catch (err) {
      setError(getErrorMessage(err));
      setPendingWalletId(null);
    }
  };

  const wallets = availableWallets ?? [];

  return (
    <>
      <Button
        onClick={handleOpen}
        variant={prominent ? 'default' : 'outline'}
        className={
          prominent
            ? 'font-semibold shadow-md gap-2 bg-primary text-primary-foreground hover:bg-primary/90'
            : 'font-semibold gap-2'
        }
      >
        <Wallet className="h-4 w-4" aria-hidden="true" />
        Connect Wallet
      </Button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wallet-picker-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-background p-6 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2
                  id="wallet-picker-title"
                  className="text-lg font-semibold text-foreground"
                >
                  Connect a wallet
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose a Stellar wallet to connect to the marketplace.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={isConnecting}
                aria-label="Close wallet picker"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            {wallets.length === 0 ? (
              <p className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
                No wallets are available. Please install a Stellar wallet
                extension (xBull, Albedo, Lobstr, or Freighter) and try again.
              </p>
            ) : (
              <ul className="space-y-2">
                {wallets.map((wallet) => {
                  const isAvailable = wallet.isAvailable !== false;
                  const isPending = pendingWalletId === wallet.id;
                  const isSelected = selectedWalletId === wallet.id;
                  const disabled = !isAvailable || isConnecting;

                  return (
                    <li key={wallet.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(wallet)}
                        disabled={disabled}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors ${
                          isSelected
                            ? 'border-primary bg-primary/5'
                            : 'border-border hover:bg-muted/60'
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        <span className="flex items-center gap-3">
                          <span
                            className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-lg"
                            aria-hidden="true"
                          >
                            {getWalletIcon(wallet)}
                          </span>
                          <span className="flex flex-col">
                            <span className="font-medium text-foreground">
                              {wallet.name}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {isAvailable
                                ? isSelected
                                  ? 'Last used'
                                  : 'Available'
                                : 'Not installed'}
                            </span>
                          </span>
                        </span>

                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          {isPending && (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          )}
                          {!isAvailable && (
                            <span className="rounded-full bg-muted px-2 py-0.5">
                              Unavailable
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="mt-4 text-xs text-muted-foreground">
              Your wallet choice is remembered for next time.
            </p>
          </div>
        </div>
      )}
    </>
  );
};