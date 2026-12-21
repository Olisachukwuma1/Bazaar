import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

export interface VerifierAttestation {
  id: string;
  agent: string;
  skill: string;
  evidenceUri: string;
  issuedAt: number;
  expiresAt: number;
  revoked: boolean;
  status: 'active' | 'expired' | 'revoked';
}

export interface AttestSkillInput {
  agent: string;
  skill: string;
  evidenceUri: string;
  expiry: number;
}

export interface RevokeSkillInput {
  attestationId: string;
}

export interface VerifierCapabilities {
  canRevoke: boolean;
}

export const verifierKeys = {
  all: ['verifier'] as const,
  isVerifier: (address?: string) => [...verifierKeys.all, 'isVerifier', address ?? ''] as const,
  attestations: (address?: string) => [...verifierKeys.all, 'attestations', address ?? ''] as const,
  capabilities: () => [...verifierKeys.all, 'capabilities'] as const,
};

/**
 * Resolves the verifier registry contract client.
 * The registry exposes `isVerifier(address) -> bool` and, when supported,
 * `revokeAttestation(id)`.
 */
async function getVerifierRegistry(): Promise<any> {
  const anyWindow = window as any;
  if (anyWindow?.verifierRegistry) {
    return anyWindow.verifierRegistry;
  }
  if (anyWindow?.contracts?.verifierRegistry) {
    return anyWindow.contracts.verifierRegistry;
  }
  throw new Error('Verifier registry contract is not available');
}

async function fetchIsVerifier(address: string): Promise<boolean> {
  if (!address) return false;
  const registry = await getVerifierRegistry();
  if (typeof registry.isVerifier !== 'function') {
    return false;
  }
  const result = await registry.isVerifier(address);
  return Boolean(result);
}

async function fetchVerifierAttestations(address: string): Promise<VerifierAttestation[]> {
  if (!address) return [];
  const registry = await getVerifierRegistry();
  if (typeof registry.getAttestationsByVerifier !== 'function') {
    return [];
  }
  const raw = await registry.getAttestationsByVerifier(address);
  const list: any[] = Array.isArray(raw) ? raw : [];
  const now = Math.floor(Date.now() / 1000);

  return list.map((item, index) => {
    const issuedAt = Number(item.issuedAt ?? item.issued_at ?? 0);
    const expiresAt = Number(item.expiresAt ?? item.expires_at ?? 0);
    const revoked = Boolean(item.revoked ?? false);
    let status: VerifierAttestation['status'];
    if (revoked) {
      status = 'revoked';
    } else if (expiresAt > 0 && expiresAt <= now) {
      status = 'expired';
    } else {
      status = 'active';
    }
    return {
      id: String(item.id ?? item.attestationId ?? index),
      agent: String(item.agent ?? item.agentAddress ?? ''),
      skill: String(item.skill ?? item.skillId ?? ''),
      evidenceUri: String(item.evidenceUri ?? item.evidence_uri ?? item.uri ?? ''),
      issuedAt,
      expiresAt,
      revoked,
      status,
    };
  });
}

async function fetchVerifierCapabilities(): Promise<VerifierCapabilities> {
  try {
    const registry = await getVerifierRegistry();
    return {
      canRevoke: typeof registry.revokeAttestation === 'function',
    };
  } catch {
    return { canRevoke: false };
  }
}

async function attestSkillRequest(input: AttestSkillInput): Promise<string> {
  const registry = await getVerifierRegistry();
  if (typeof registry.attestSkill !== 'function') {
    throw new Error('attestSkill is not supported by the verifier registry');
  }
  const result = await registry.attestSkill(
    input.agent,
    input.skill,
    input.evidenceUri,
    input.expiry,
  );
  return typeof result === 'string' ? result : String(result?.id ?? result ?? '');
}

async function revokeSkillRequest(input: RevokeSkillInput): Promise<void> {
  const registry = await getVerifierRegistry();
  if (typeof registry.revokeAttestation !== 'function') {
    throw new Error('Revoking attestations is not supported by the verifier registry');
  }
  await registry.revokeAttestation(input.attestationId);
}

export function useIsVerifier(address?: string) {
  return useQuery<boolean>({
    queryKey: verifierKeys.isVerifier(address),
    queryFn: () => fetchIsVerifier(address ?? ''),
    enabled: Boolean(address),
    staleTime: 30_000,
  });
}

export function useVerifierAttestations(address?: string) {
  return useQuery<VerifierAttestation[]>({
    queryKey: verifierKeys.attestations(address),
    queryFn: () => fetchVerifierAttestations(address ?? ''),
    enabled: Boolean(address),
    staleTime: 15_000,
  });
}

export function useVerifierCapabilities() {
  return useQuery<VerifierCapabilities>({
    queryKey: verifierKeys.capabilities(),
    queryFn: fetchVerifierCapabilities,
    staleTime: 5 * 60_000,
  });
}

export function useAttestSkill(address?: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation<string, Error, AttestSkillInput>({
    mutationFn: attestSkillRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: verifierKeys.attestations(address) });
      queryClient.invalidateQueries({ queryKey: verifierKeys.all });
    },
  });

  return mutation;
}

export function useRevokeSkill(address?: string) {
  const queryClient = useQueryClient();
  const capabilities = useVerifierCapabilities();

  const mutation = useMutation<void, Error, RevokeSkillInput>({
    mutationFn: revokeSkillRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: verifierKeys.attestations(address) });
      queryClient.invalidateQueries({ queryKey: verifierKeys.all });
    },
  });

  const canRevoke = Boolean(capabilities.data?.canRevoke);

  const revoke = useCallback(
    (input: RevokeSkillInput) => {
      if (!canRevoke) {
        return Promise.reject(new Error('Revoking attestations is not supported'));
      }
      return mutation.mutateAsync(input);
    },
    [canRevoke, mutation],
  );

  return {
    ...mutation,
    canRevoke,
    revoke,
  };
}