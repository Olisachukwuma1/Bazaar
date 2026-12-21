import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

export interface DisputeEvidenceItem {
  id: string;
  submitter: string;
  description: string;
  ipfsHash: string;
  ipfsUrl: string;
  timestamp: number;
}

export interface DisputeStateEntry {
  state: string;
  timestamp: number;
  actor?: string;
  note?: string;
}

export interface DisputeDetails {
  jobId: string;
  status: string;
  raisedBy: string;
  raisedAt: number;
  resolvedAt?: number;
  resolution?: string;
  resolutionOutcome?: string;
  fee?: string;
  feeToken?: string;
  escrowAmount?: string;
  escrowToken?: string;
  timeline: DisputeStateEntry[];
  evidence: DisputeEvidenceItem[];
  supportsEvidenceSubmission: boolean;
}

export interface SubmitDisputeEvidenceInput {
  jobId: string;
  description: string;
  ipfsHash: string;
}

export interface DisputeClient {
  getDispute(jobId: string): Promise<DisputeDetails>;
  getDisputeEvidence(jobId: string): Promise<DisputeEvidenceItem[]>;
  submitDisputeEvidence(input: SubmitDisputeEvidenceInput): Promise<{ txHash?: string }>;
  supportsDisputeEvidenceSubmission?: boolean;
}

export interface UseDisputesOptions {
  client?: DisputeClient | null;
  enabled?: boolean;
}

export const disputeKeys = {
  all: ['disputes'] as const,
  detail: (jobId: string) => [...disputeKeys.all, 'detail', jobId] as const,
  evidence: (jobId: string) => [...disputeKeys.all, 'evidence', jobId] as const,
};

function getClient(client?: DisputeClient | null): DisputeClient | null {
  return client ?? null;
}

export function useDispute(jobId: string | undefined, options: UseDisputesOptions = {}) {
  const client = getClient(options.client);
  const enabled = Boolean(jobId && client && options.enabled !== false);

  return useQuery<DisputeDetails, Error>({
    queryKey: disputeKeys.detail(jobId ?? ''),
    queryFn: async () => {
      if (!client || !jobId) {
        throw new Error('Dispute client is not connected');
      }
      return client.getDispute(jobId);
    },
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useDisputeEvidence(jobId: string | undefined, options: UseDisputesOptions = {}) {
  const client = getClient(options.client);
  const enabled = Boolean(jobId && client && options.enabled !== false);

  return useQuery<DisputeEvidenceItem[], Error>({
    queryKey: disputeKeys.evidence(jobId ?? ''),
    queryFn: async () => {
      if (!client || !jobId) {
        throw new Error('Dispute client is not connected');
      }
      return client.getDisputeEvidence(jobId);
    },
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useSubmitDisputeEvidence(options: UseDisputesOptions = {}) {
  const queryClient = useQueryClient();
  const client = getClient(options.client);

  const mutation = useMutation<{ txHash?: string }, Error, SubmitDisputeEvidenceInput>({
    mutationFn: async (input) => {
      if (!client) {
        throw new Error('Dispute client is not connected');
      }
      return client.submitDisputeEvidence(input);
    },
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: disputeKeys.detail(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: disputeKeys.evidence(variables.jobId) }),
      ]);
    },
    onError: (error) => {
      // Surface errors to callers; the page can read mutation.error.
      // eslint-disable-next-line no-console
      console.error('Failed to submit dispute evidence:', error);
    },
  });

  const supportsEvidenceSubmission = useMemo(() => {
    if (!client) return false;
    if (typeof client.supportsDisputeEvidenceSubmission === 'boolean') {
      return client.supportsDisputeEvidenceSubmission;
    }
    return typeof client.submitDisputeEvidence === 'function';
  }, [client]);

  return {
    ...mutation,
    supportsEvidenceSubmission,
    isClientConnected: Boolean(client),
  };
}

export function useDisputeCapabilities(options: UseDisputesOptions = {}) {
  const client = getClient(options.client);
  const supportsEvidenceSubmission = useMemo(() => {
    if (!client) return false;
    if (typeof client.supportsDisputeEvidenceSubmission === 'boolean') {
      return client.supportsDisputeEvidenceSubmission;
    }
    return typeof client.submitDisputeEvidence === 'function';
  }, [client]);

  return {
    isClientConnected: Boolean(client),
    supportsEvidenceSubmission,
  };
}