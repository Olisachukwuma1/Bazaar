import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccount, usePublicClient, useWalletClient } from 'wagmi';
import { type Address, type Hash, parseAbi } from 'viem';

export type DisputeStatus = 'open' | 'resolved' | 'cancelled';

export interface ResolverDispute {
  jobId: string;
  disputeId: string;
  status: DisputeStatus;
  deadline: number;
  createdAt: number;
  client: Address;
  freelancer: Address;
  resolver: Address;
  amount: string;
  description: string;
  rationale?: string;
  splitPercentage?: number;
}

export interface ResolveDisputeInput {
  jobId: string;
  splitPercentage: number;
  rationale: string;
}

const RESOLVER_REGISTRY_ABI = parseAbi([
  'function isResolver(address account) view returns (bool)',
  'function getResolverDisputes(address resolver, uint8 status) view returns (uint256[])',
  'function getDispute(uint256 disputeId) view returns (address client, address freelancer, address resolver, uint256 amount, uint8 status, uint256 deadline, uint256 createdAt, string description)',
  'function resolveDispute(uint256 jobId, uint8 splitPercentage, string rationale)',
]);

const RESOLVER_REGISTRY_ADDRESS = (import.meta.env
  .VITE_RESOLVER_REGISTRY_ADDRESS ?? '') as Address;

const STATUS_MAP: Record<DisputeStatus, number> = {
  open: 0,
  resolved: 1,
  cancelled: 2,
};

const STATUS_REVERSE_MAP: Record<number, DisputeStatus> = {
  0: 'open',
  1: 'resolved',
  2: 'cancelled',
};

export const resolverKeys = {
  all: ['resolver'] as const,
  isResolver: (address?: Address) =>
    [...resolverKeys.all, 'isResolver', address] as const,
  disputes: (resolverAddress?: Address, statusFilter?: DisputeStatus | 'all') =>
    [
      ...resolverKeys.all,
      'disputes',
      resolverAddress,
      statusFilter ?? 'all',
    ] as const,
  dispute: (disputeId?: string) =>
    [...resolverKeys.all, 'dispute', disputeId] as const,
};

/**
 * Checks whether the given address is registered as a resolver on-chain.
 */
export function useIsResolver(address?: Address) {
  const publicClient = usePublicClient();
  const { address: connectedAddress } = useAccount();
  const target = address ?? connectedAddress;

  return useQuery<boolean>({
    queryKey: resolverKeys.isResolver(target),
    enabled: Boolean(target && publicClient && RESOLVER_REGISTRY_ADDRESS),
    staleTime: 60_000,
    queryFn: async () => {
      if (!target || !publicClient) return false;
      try {
        const result = await publicClient.readContract({
          address: RESOLVER_REGISTRY_ADDRESS,
          abi: RESOLVER_REGISTRY_ABI,
          functionName: 'isResolver',
          args: [target],
        });
        return Boolean(result);
      } catch {
        return false;
      }
    },
  });
}

/**
 * Returns disputes assigned to the given resolver, optionally filtered by status.
 */
export function useResolverDisputes(
  resolverAddress?: Address,
  statusFilter: DisputeStatus | 'all' = 'all',
) {
  const publicClient = usePublicClient();

  return useQuery<ResolverDispute[]>({
    queryKey: resolverKeys.disputes(resolverAddress, statusFilter),
    enabled: Boolean(
      resolverAddress && publicClient && RESOLVER_REGISTRY_ADDRESS,
    ),
    staleTime: 30_000,
    queryFn: async () => {
      if (!resolverAddress || !publicClient) return [];

      const statuses: DisputeStatus[] =
        statusFilter === 'all'
          ? (['open', 'resolved', 'cancelled'] as DisputeStatus[])
          : [statusFilter];

      const disputeIds: bigint[] = [];

      for (const status of statuses) {
        try {
          const ids = (await publicClient.readContract({
            address: RESOLVER_REGISTRY_ADDRESS,
            abi: RESOLVER_REGISTRY_ABI,
            functionName: 'getResolverDisputes',
            args: [resolverAddress, STATUS_MAP[status]],
          })) as bigint[];
          disputeIds.push(...ids);
        } catch {
          // Skip statuses that fail to load
        }
      }

      const disputes = await Promise.all(
        disputeIds.map(async (disputeId) => {
          try {
            const data = (await publicClient.readContract({
              address: RESOLVER_REGISTRY_ADDRESS,
              abi: RESOLVER_REGISTRY_ABI,
              functionName: 'getDispute',
              args: [disputeId],
            })) as readonly [
              Address,
              Address,
              Address,
              bigint,
              number,
              bigint,
              bigint,
              string,
            ];

            const [
              client,
              freelancer,
              resolver,
              amount,
              status,
              deadline,
              createdAt,
              description,
            ] = data;

            return {
              jobId: disputeId.toString(),
              disputeId: disputeId.toString(),
              status: STATUS_REVERSE_MAP[Number(status)] ?? 'open',
              deadline: Number(deadline),
              createdAt: Number(createdAt),
              client,
              freelancer,
              resolver,
              amount: amount.toString(),
              description,
            } satisfies ResolverDispute;
          } catch {
            return null;
          }
        }),
      );

      return disputes
        .filter((d): d is ResolverDispute => d !== null)
        .sort((a, b) => a.deadline - b.deadline);
    },
  });
}

/**
 * Mutation to resolve a dispute with a split percentage and rationale.
 * Invalidates dispute, resolver, and job query keys on success.
 */
export function useResolveDispute() {
  const queryClient = useQueryClient();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();

  return useMutation<Hash, Error, ResolveDisputeInput>({
    mutationFn: async ({ jobId, splitPercentage, rationale }) => {
      if (!walletClient) {
        throw new Error('Wallet not connected');
      }
      if (!publicClient) {
        throw new Error('Public client unavailable');
      }
      if (splitPercentage < 0 || splitPercentage > 100) {
        throw new Error('Split percentage must be between 0 and 100');
      }
      if (!rationale.trim()) {
        throw new Error('Rationale is required');
      }

      const hash = await walletClient.writeContract({
        address: RESOLVER_REGISTRY_ADDRESS,
        abi: RESOLVER_REGISTRY_ABI,
        functionName: 'resolveDispute',
        args: [BigInt(jobId), splitPercentage, rationale.trim()],
      });

      await publicClient.waitForTransactionReceipt({ hash });
      return hash;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: resolverKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dispute'] }),
        queryClient.invalidateQueries({ queryKey: ['disputes'] }),
        queryClient.invalidateQueries({ queryKey: ['job'] }),
        queryClient.invalidateQueries({ queryKey: ['jobs'] }),
      ]);
    },
  });
}