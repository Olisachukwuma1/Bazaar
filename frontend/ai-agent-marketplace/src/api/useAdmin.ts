import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

/**
 * Admin console data hooks.
 *
 * All reads/writes go through the connected wallet + on-chain contract calls.
 * No secrets (private keys, mnemonics, API tokens) are ever read from or
 * written to browser storage here.
 */

export type ContractConfig = {
  admin: string;
  feeBps: number;
  minStake: string;
  maxStake: string;
  pauseThreshold: number;
  treasury: string;
  [key: string]: unknown;
};

export type PauseState = {
  paused: boolean;
  pausedAt?: number;
  pausedBy?: string;
  reason?: string;
};

export type Verifier = {
  address: string;
  active: boolean;
  addedAt?: number;
  stake?: string;
};

export type Resolver = {
  address: string;
  active: boolean;
  addedAt?: number;
  endpoint?: string;
};

export type AdminError = {
  code?: string | number;
  message: string;
  raw?: unknown;
};

export const adminQueryKeys = {
  all: ['admin'] as const,
  address: () => [...adminQueryKeys.all, 'address'] as const,
  config: () => [...adminQueryKeys.all, 'config'] as const,
  pauseState: () => [...adminQueryKeys.all, 'pauseState'] as const,
  verifiers: () => [...adminQueryKeys.all, 'verifiers'] as const,
  resolvers: () => [...adminQueryKeys.all, 'resolvers'] as const,
};

/**
 * Minimal contract client shape. The concrete implementation is injected by
 * the app (e.g. a wallet-backed client). Keeping it structural avoids coupling
 * this hook module to a specific SDK.
 */
export type AdminContractClient = {
  getAdminAddress(): Promise<string>;
  getConfig(): Promise<ContractConfig>;
  getPauseState(): Promise<PauseState>;
  getVerifiers(): Promise<Verifier[]>;
  getResolvers(): Promise<Resolver[]>;
  pause(reason?: string): Promise<string>;
  unpause(): Promise<string>;
  updateConfig(patch: Partial<ContractConfig>): Promise<string>;
  addVerifier(address: string): Promise<string>;
  removeVerifier(address: string): Promise<string>;
  addResolver(address: string): Promise<string>;
  removeResolver(address: string): Promise<string>;
};

let contractClient: AdminContractClient | null = null;

/**
 * Register the wallet-backed contract client. Called once at app bootstrap.
 */
export function setAdminContractClient(client: AdminContractClient | null): void {
  contractClient = client;
}

function requireClient(): AdminContractClient {
  if (!contractClient) {
    throw new Error('Admin contract client is not initialized');
  }
  return contractClient;
}

/**
 * Normalize any thrown contract/wallet error into a display-friendly shape.
 */
export function toAdminError(error: unknown): AdminError {
  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown>;
    const message =
      typeof e.message === 'string' && e.message.length > 0
        ? e.message
        : typeof e.reason === 'string' && e.reason.length > 0
          ? e.reason
          : 'Contract call failed';
    const code =
      typeof e.code === 'string' || typeof e.code === 'number'
        ? (e.code as string | number)
        : undefined;
    return { code, message, raw: error };
  }
  if (typeof error === 'string') {
    return { message: error, raw: error };
  }
  return { message: 'Contract call failed', raw: error };
}

/**
 * Returns the on-chain admin address. Used to gate the admin route.
 */
export function useAdminAddress() {
  return useQuery<string, AdminError>({
    queryKey: adminQueryKeys.address(),
    queryFn: async () => {
      const client = requireClient();
      return client.getAdminAddress();
    },
    staleTime: 60_000,
    retry: 1,
  });
}

/**
 * Returns the current contract configuration.
 */
export function useContractConfig() {
  return useQuery<ContractConfig, AdminError>({
    queryKey: adminQueryKeys.config(),
    queryFn: async () => {
      const client = requireClient();
      return client.getConfig();
    },
    staleTime: 30_000,
    retry: 1,
  });
}

/**
 * Returns the current pause state.
 */
export function usePauseState() {
  return useQuery<PauseState, AdminError>({
    queryKey: adminQueryKeys.pauseState(),
    queryFn: async () => {
      const client = requireClient();
      return client.getPauseState();
    },
    staleTime: 15_000,
    retry: 1,
  });
}

/**
 * Returns the list of registered verifiers.
 */
export function useVerifiers() {
  return useQuery<Verifier[], AdminError>({
    queryKey: adminQueryKeys.verifiers(),
    queryFn: async () => {
      const client = requireClient();
      return client.getVerifiers();
    },
    staleTime: 30_000,
    retry: 1,
  });
}

/**
 * Returns the list of registered resolvers.
 */
export function useResolvers() {
  return useQuery<Resolver[], AdminError>({
    queryKey: adminQueryKeys.resolvers(),
    queryFn: async () => {
      const client = requireClient();
      return client.getResolvers();
    },
    staleTime: 30_000,
    retry: 1,
  });
}

/**
 * Pause the contract.
 */
export function usePauseContract() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, { reason?: string } | void>({
    mutationFn: async (vars) => {
      const client = requireClient();
      return client.pause(vars?.reason);
    },
    onError: (error) => {
      // Errors are surfaced to the caller for display; nothing persisted.
      return toAdminError(error);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.pauseState() }),
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.config() }),
      ]);
    },
  });
}

/**
 * Unpause the contract.
 */
export function useUnpauseContract() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, void>({
    mutationFn: async () => {
      const client = requireClient();
      return client.unpause();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.pauseState() }),
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.config() }),
      ]);
    },
  });
}

/**
 * Update contract configuration.
 */
export function useUpdateConfig() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, Partial<ContractConfig>>({
    mutationFn: async (patch) => {
      const client = requireClient();
      return client.updateConfig(patch);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.config() });
    },
  });
}

/**
 * Add a verifier.
 */
export function useAddVerifier() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, string>({
    mutationFn: async (address) => {
      const client = requireClient();
      return client.addVerifier(address);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.verifiers() });
    },
  });
}

/**
 * Remove a verifier.
 */
export function useRemoveVerifier() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, string>({
    mutationFn: async (address) => {
      const client = requireClient();
      return client.removeVerifier(address);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.verifiers() });
    },
  });
}

/**
 * Add a resolver.
 */
export function useAddResolver() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, string>({
    mutationFn: async (address) => {
      const client = requireClient();
      return client.addResolver(address);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.resolvers() });
    },
  });
}

/**
 * Remove a resolver.
 */
export function useRemoveResolver() {
  const queryClient = useQueryClient();
  return useMutation<string, AdminError, string>({
    mutationFn: async (address) => {
      const client = requireClient();
      return client.removeResolver(address);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.resolvers() });
    },
  });
}

/**
 * Convenience hook: returns whether the given connected address is the
 * on-chain admin. Used to gate the admin route.
 */
export function useIsAdmin(connectedAddress?: string | null) {
  const { data: adminAddress, isLoading, error } = useAdminAddress();
  const isAdmin = useCallback(() => {
    if (!connectedAddress || !adminAddress) return false;
    return connectedAddress.toLowerCase() === adminAddress.toLowerCase();
  }, [connectedAddress, adminAddress]);

  return {
    adminAddress,
    isLoading,
    error,
    isAdmin: isAdmin(),
  };
}

/**
 * Convenience hook: invalidates all admin queries (e.g. after a manual refresh).
 */
export function useInvalidateAdminQueries() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: adminQueryKeys.all });
  }, [queryClient]);
}