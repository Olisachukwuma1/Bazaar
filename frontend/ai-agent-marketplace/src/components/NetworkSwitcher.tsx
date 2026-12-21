/**
 * NetworkSwitcher (#288)
 *
 * A settings panel that lets the user switch between network presets
 * (Testnet, Futurenet, Mainnet) or enter a fully custom RPC URL,
 * network passphrase and contract ID.
 *
 * Acceptance criteria:
 *   ✓ Presets populate RPC URL, passphrase and contract ID automatically
 *   ✓ Custom option remains available
 *   ✓ Warns when switching to Mainnet (irreversible-feeling action)
 */
import React, { useState } from 'react';
import { useStellar } from '@/contexts/StellarContext';
import { useWallet } from '@/contexts/WalletContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import {
  NETWORK_PRESETS,
  saveNetworkPreset,
  clearNetworkPreset,
  type StellarNetwork,
  type NetworkPreset,
} from '@/config/network';
import { clsx } from 'clsx';

type Mode = StellarNetwork | 'custom';

interface CustomValues {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
}

const PRESET_ORDER: StellarNetwork[] = ['testnet', 'futurenet', 'mainnet'];

const NETWORK_ICONS: Record<StellarNetwork, string> = {
  testnet: '🧪',
  futurenet: '🚀',
  mainnet: '🌐',
};

const NETWORK_DESCRIPTIONS: Record<StellarNetwork, string> = {
  testnet: 'Safe for development. Funds have no real value.',
  futurenet: 'Cutting-edge preview features. May be unstable.',
  mainnet: 'Production network. Real assets.',
};

export const NetworkSwitcher: React.FC = () => {
  const { config, connect, disconnect } = useStellar();
  const { setExpectedPassphrase } = useWallet();

  // Derive current mode from connected config.
  const currentMode: Mode = (() => {
    if (!config) return 'testnet';
    for (const [key, preset] of Object.entries(NETWORK_PRESETS)) {
      if (preset.networkPassphrase === config.networkPassphrase) {
        return key as StellarNetwork;
      }
    }
    return 'custom';
  })();

  const [selectedMode, setSelectedMode] = useState<Mode>(currentMode);
  const [custom, setCustom] = useState<CustomValues>({
    rpcUrl: currentMode === 'custom' ? config?.rpcUrl ?? '' : '',
    networkPassphrase: currentMode === 'custom' ? config?.networkPassphrase ?? '' : '',
    contractId: currentMode === 'custom' ? config?.contractId ?? '' : '',
  });
  const [mainnetWarningOpen, setMainnetWarningOpen] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<{ mode: Mode; preset?: NetworkPreset } | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const isDirty =
    selectedMode !== currentMode ||
    (selectedMode === 'custom' &&
      (custom.rpcUrl !== (config?.rpcUrl ?? '') ||
        custom.networkPassphrase !== (config?.networkPassphrase ?? '') ||
        custom.contractId !== (config?.contractId ?? '')));

  // Kick off the switch. For mainnet, show a warning first.
  const handleApply = () => {
    setSwitchError(null);
    if (selectedMode === 'mainnet' && currentMode !== 'mainnet') {
      setPendingSwitch({ mode: 'mainnet', preset: NETWORK_PRESETS.mainnet });
      setMainnetWarningOpen(true);
      return;
    }
    void doSwitch(selectedMode);
  };

  const doSwitch = async (mode: Mode) => {
    setIsSwitching(true);
    setSwitchError(null);
    try {
      disconnect();
      if (mode === 'custom') {
        clearNetworkPreset();
        await connect({
          contractId: custom.contractId,
          rpcUrl: custom.rpcUrl,
          networkPassphrase: custom.networkPassphrase,
        });
        setExpectedPassphrase(custom.networkPassphrase);
      } else {
        const preset = NETWORK_PRESETS[mode];
        saveNetworkPreset(mode);
        const contractId =
          import.meta.env.VITE_CONTRACT_ID ??
          preset.usdcContractId;
        await connect({
          contractId,
          rpcUrl: preset.rpcUrl,
          networkPassphrase: preset.networkPassphrase,
        });
        setExpectedPassphrase(preset.networkPassphrase);
      }
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Failed to switch network.');
    } finally {
      setIsSwitching(false);
    }
  };

  return (
    <>
      <div className="space-y-4">
        {/* Preset tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {PRESET_ORDER.map((net) => {
            const preset = NETWORK_PRESETS[net];
            const isActive = currentMode === net;
            const isSelected = selectedMode === net;
            return (
              <button
                key={net}
                type="button"
                onClick={() => setSelectedMode(net)}
                className={clsx(
                  'relative rounded-lg border-2 p-4 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  isSelected
                    ? 'border-primary bg-primary/5'
                    : 'border-muted hover:border-primary/40',
                )}
                aria-pressed={isSelected}
              >
                {isActive && (
                  <span className="absolute top-2 right-2">
                    <Badge variant="success" className="text-xs">Active</Badge>
                  </span>
                )}
                <span className="text-2xl block mb-2">{NETWORK_ICONS[net]}</span>
                <span className="font-semibold block">{preset.label}</span>
                <span className="text-xs text-muted-foreground block mt-1">
                  {NETWORK_DESCRIPTIONS[net]}
                </span>
                {net === 'mainnet' && (
                  <span className="inline-block mt-2 rounded px-1.5 py-0.5 text-xs font-semibold bg-red-600 text-white">
                    Real assets
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Custom option */}
        <button
          type="button"
          onClick={() => setSelectedMode('custom')}
          className={clsx(
            'w-full rounded-lg border-2 p-4 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            selectedMode === 'custom'
              ? 'border-primary bg-primary/5'
              : 'border-muted hover:border-primary/40',
          )}
          aria-pressed={selectedMode === 'custom'}
        >
          <span className="text-2xl block mb-1">⚙️</span>
          <span className="font-semibold block">Custom</span>
          <span className="text-xs text-muted-foreground block mt-1">
            Enter your own RPC URL, network passphrase and contract ID.
          </span>
        </button>

        {/* Custom fields */}
        {selectedMode === 'custom' && (
          <Card>
            <CardContent className="pt-4 space-y-3">
              <Input
                label="RPC URL"
                placeholder="https://soroban-testnet.stellar.org"
                value={custom.rpcUrl}
                onChange={(e) => setCustom((c) => ({ ...c, rpcUrl: e.target.value }))}
              />
              <Input
                label="Network Passphrase"
                placeholder="Test SDF Network ; September 2015"
                value={custom.networkPassphrase}
                onChange={(e) =>
                  setCustom((c) => ({ ...c, networkPassphrase: e.target.value }))
                }
              />
              <Input
                label="Marketplace Contract ID"
                placeholder="C…"
                value={custom.contractId}
                onChange={(e) => setCustom((c) => ({ ...c, contractId: e.target.value }))}
              />
            </CardContent>
          </Card>
        )}

        {/* Readonly values for preset modes */}
        {selectedMode !== 'custom' && (
          <div className="rounded-lg border bg-muted/30 p-4 space-y-1 text-sm">
            <Detail label="RPC URL" value={NETWORK_PRESETS[selectedMode].rpcUrl} />
            <Detail
              label="Network Passphrase"
              value={NETWORK_PRESETS[selectedMode].networkPassphrase}
              mono
            />
          </div>
        )}

        {switchError && (
          <p className="text-sm text-destructive rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2">
            {switchError}
          </p>
        )}

        <div className="flex gap-2">
          <Button
            onClick={handleApply}
            disabled={!isDirty || isSwitching}
            className="gap-2"
          >
            {isSwitching ? 'Switching…' : 'Apply'}
          </Button>
          {isDirty && (
            <Button
              variant="ghost"
              onClick={() => {
                setSelectedMode(currentMode);
                setSwitchError(null);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </div>

      {/* Mainnet warning modal */}
      <Modal
        isOpen={mainnetWarningOpen}
        onClose={() => {
          setMainnetWarningOpen(false);
          setPendingSwitch(null);
        }}
        title="⚠️ Switching to Mainnet"
        description="Mainnet transactions use real assets. Mistakes cannot be undone."
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-4 text-sm space-y-2">
            <p className="font-semibold text-red-600">Before you proceed:</p>
            <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
              <li>All transactions will move real USDC on the public Stellar network.</li>
              <li>Errors, failed transactions and fees are irreversible.</li>
              <li>Make sure your Freighter wallet is also set to Mainnet.</li>
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setMainnetWarningOpen(false);
                setPendingSwitch(null);
                setSelectedMode(currentMode);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setMainnetWarningOpen(false);
                if (pendingSwitch) void doSwitch(pendingSwitch.mode);
                setPendingSwitch(null);
              }}
            >
              Switch to Mainnet
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
};

function Detail({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-baseline gap-1">
      <span className="shrink-0 w-40 text-xs font-medium text-muted-foreground">{label}</span>
      <span
        className={clsx(
          'break-all text-xs',
          mono ? 'font-mono' : '',
        )}
      >
        {value}
      </span>
    </div>
  );
}
