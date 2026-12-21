import React, { useState } from 'react';
import { useWallet } from '../contexts/WalletContext';
import { useProfile } from '../hooks/useProfile';
import { Button } from './ui/Button';
import { Link } from 'react-router-dom';
import { Networks } from '@stellar/stellar-sdk';
import { getSep24InteractiveUrl, isFiatRampEnabled, type Sep24Kind } from '../lib/sep24';
import { notify } from '../lib/notify';
import { Identicon } from './Identicon';
import { useRoles } from '../hooks/useRoles';

export const UserMenu: React.FC = () => {
  const { publicKey, disconnect, network, signTransaction } = useWallet();
  const { profile } = useProfile(publicKey);
  const { isAdmin, isResolver, isVerifier } = useRoles(publicKey);
  const [isOpen, setIsOpen] = useState(false);

  const shortAddr = publicKey
    ? `${publicKey.substring(0, 6)}...${publicKey.substring(publicKey.length - 4)}`
    : '';

  /**
   * Display the saved display name when available; fall back to the
   * truncated public key so the button always has a meaningful label.
   */
  const displayLabel = profile.displayName.trim() || shortAddr;

  /** Open the anchor's SEP-24 interactive deposit / withdraw flow in a popup. */
  const startFiatRamp = async (kind: Sep24Kind) => {
    if (!publicKey) return;
    // Open the popup synchronously so it isn't blocked, then point it at the anchor.
    const popup = window.open('', 'sep24', 'width=500,height=800');
    try {
      const passphrase = network === 'PUBLIC' ? Networks.PUBLIC : Networks.TESTNET;
      const url = await getSep24InteractiveUrl(kind, publicKey, passphrase, signTransaction);
      if (popup) popup.location.href = url;
      else window.open(url, '_blank');
    } catch (err) {
      popup?.close();
      console.error(`SEP-24 ${kind} failed:`, err);
      notify.error(err instanceof Error ? err.message : `Failed to start ${kind}.`);
    }
  };

  return (
    <div className="relative">
      <Button
        variant="outline"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center space-x-2 border-primary/40 bg-card/60"
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        {publicKey && <Identicon address={publicKey} size={20} className="rounded-full" />}
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
        <span className="max-w-[140px] truncate">{displayLabel}</span>
      </Button>

      {isOpen && (
        <div
          className="absolute right-0 mt-2 w-48 rounded-xl border bg-card p-2 shadow-xl z-50"
          role="menu"
          onClick={() => setIsOpen(false)}
        >
          {/* Show full address as context when a display name is set */}
          {publicKey && (
            <div className="flex items-center space-x-2 px-3 py-2">
              <Identicon address={publicKey} size={28} className="rounded-full" />
              <div className="min-w-0">
                {profile.displayName.trim() && (
                  <p className="text-xs text-muted-foreground font-mono truncate">{shortAddr}</p>
                )}
              </div>
            </div>
          )}
          <Link
            to="/dashboard"
            role="menuitem"
            className="block px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
          >
            📊 Dashboard
          </Link>
          <Link
            to="/settings"
            role="menuitem"
            className="block px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
          >
            ⚙️ Settings
          </Link>
          {isResolver && (
            <Link
              to="/resolver"
              role="menuitem"
              className="block px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
            >
              ⚖️ Resolver Dashboard
            </Link>
          )}
          {isVerifier && (
            <Link
              to="/verifier"
              role="menuitem"
              className="block px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
            >
              🛡️ Verifier Console
            </Link>
          )}
          {isAdmin && (
            <Link
              to="/admin"
              role="menuitem"
              className="block px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
            >
              🔧 Admin Console
            </Link>
          )}
          {isFiatRampEnabled && (
            <>
              <button
                role="menuitem"
                onClick={() => startFiatRamp('deposit')}
                className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
              >
                💵 Deposit USDC
              </button>
              <button
                role="menuitem"
                onClick={() => startFiatRamp('withdraw')}
                className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors"
              >
                🏦 Withdraw USDC
              </button>
            </>
          )}
          <hr className="my-1 border-border" />
          <button
            role="menuitem"
            onClick={disconnect}
            className="w-full text-left px-3 py-2 text-sm rounded-lg text-rose-400 hover:bg-rose-950/30 transition-colors"
          >
            🚪 Disconnect
          </button>
        </div>
      )}
    </div>
  );
};
