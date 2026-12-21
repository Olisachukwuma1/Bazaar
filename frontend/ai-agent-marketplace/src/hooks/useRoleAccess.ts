import { useMemo } from 'react';
import { useAccount } from 'wagmi';
import { useAdminAddress } from './useAdmin';
import { useResolverStatus } from './useResolver';
import { useVerifierStatus } from './useVerifier';

export interface RoleAccess {
  /** Connected wallet address, if any. */
  address: `0x${string}` | undefined;
  /** True while any role lookup is still in flight. */
  isLoading: boolean;
  /** True if any role lookup failed. */
  isError: boolean;
  /** Combined error message, if any. */
  error: Error | null;
  /** True when the connected wallet is the on-chain admin address. */
  isAdmin: boolean;
  /** True when the connected wallet is a registered resolver. */
  isResolver: boolean;
  /** True when the connected wallet is a registered verifier. */
  isVerifier: boolean;
  /** True when a wallet is connected and at least one role lookup succeeded. */
  isConnected: boolean;
  /** True when the wallet is connected but holds no recognized role. */
  hasNoRole: boolean;
  /** Re-run all role lookups. */
  refetch: () => void;
}

/**
 * Derives role flags (admin / resolver / verifier) for the connected wallet
 * from on-chain state. Nothing is persisted to localStorage — roles are always
 * re-derived from chain data so stale or tampered client state cannot grant
 * access to protected routes.
 *
 * Consumers should render a spinner while `isLoading` is true and an
 * access-denied screen when the required flag is false, rather than flashing
 * protected content.
 */
export function useRoleAccess(): RoleAccess {
  const { address, isConnected } = useAccount();

  const adminQuery = useAdminAddress();
  const resolverQuery = useResolverStatus(address);
  const verifierQuery = useVerifierStatus(address);

  const isLoading =
    Boolean(address) &&
    (adminQuery.isLoading || resolverQuery.isLoading || verifierQuery.isLoading);

  const isError =
    Boolean(address) &&
    (adminQuery.isError || resolverQuery.isError || verifierQuery.isError);

  const error =
    (adminQuery.error as Error | null) ??
    (resolverQuery.error as Error | null) ??
    (verifierQuery.error as Error | null) ??
    null;

  const isAdmin = useMemo(() => {
    if (!address || !adminQuery.data) return false;
    return address.toLowerCase() === adminQuery.data.toLowerCase();
  }, [address, adminQuery.data]);

  const isResolver = Boolean(address) && Boolean(resolverQuery.data);
  const isVerifier = Boolean(address) && Boolean(verifierQuery.data);

  const refetch = () => {
    adminQuery.refetch();
    resolverQuery.refetch();
    verifierQuery.refetch();
  };

  return {
    address,
    isLoading,
    isError,
    error,
    isAdmin,
    isResolver,
    isVerifier,
    isConnected: Boolean(isConnected && address),
    hasNoRole:
      Boolean(address) &&
      !isLoading &&
      !isError &&
      !isAdmin &&
      !isResolver &&
      !isVerifier,
    refetch,
  };
}

export default useRoleAccess;