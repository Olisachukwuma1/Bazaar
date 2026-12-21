import { useEffect } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useStellar } from '@/contexts/StellarContext';
import { PAGE_SIZE, getNextPageParam } from '@/hooks/useProfile';
import { useNotificationStore, type Notification } from '@/stores/notificationStore';
import type { Agent, Job, Review } from '@/lib/types';
import { queryKeys, STALE_TIME } from './queryKeys';

const NOT_CONNECTED = 'Not connected to the marketplace contract. Configure it in Settings.';

/** Paginated agent list, optionally filtered by an intersection of skills. */
export function useAgents(skills: readonly string[] = []) {
  const { getContractClient } = useStellar();
  return useInfiniteQuery<Agent[]>({
    queryKey: queryKeys.agents.list(skills),
    queryFn: async ({ pageParam }) => {
      const offset = (pageParam as number) ?? 0;
      const client = getContractClient();
      if (!client) throw new Error(NOT_CONNECTED);
      if (skills.length > 0) {
        const sets = await Promise.all(
          skills.map((skill) => client.getAgentsBySkill(skill, offset, PAGE_SIZE)),
        );
        const intersection = sets[0].filter((id: number) =>
          sets.every((s: number[]) => s.includes(id)),
        );
        return Promise.all(intersection.map((id: number) => client.getAgent(id)));
      }
      return client.getAllAgents(offset, PAGE_SIZE);
    },
    initialPageParam: 0,
    staleTime: STALE_TIME.list,
    getNextPageParam,
  });
}

/** Single agent by id. */
export function useAgent(agentId: number) {
  const { getContractClient } = useStellar();
  return useQuery<Agent>({
    queryKey: queryKeys.agents.detail(agentId),
    queryFn: async () => {
      const client = getContractClient();
      if (!client) throw new Error(NOT_CONNECTED);
      return client.getAgent(agentId);
    },
    enabled: !!agentId,
    staleTime: STALE_TIME.detail,
  });
}

/** Agent owned by the connected wallet (null when none is registered). */
export function useMyAgent(publicKey: string | null) {
  const { getContractClient } = useStellar();
  return useQuery<Agent | null>({
    queryKey: queryKeys.agents.byOwner(publicKey),
    queryFn: async () => {
      const client = getContractClient();
      if (!client) throw new Error(NOT_CONNECTED);
      return client.getAgentByOwner(publicKey as string);
    },
    enabled: !!publicKey,
    staleTime: STALE_TIME.detail,
  });
}

/** Paginated jobs published by an agent's owner. */
export function useAgentJobs(agent: Agent | undefined, agentId: number) {
  const { getContractClient } = useStellar();
  return useInfiniteQuery<Job[]>({
    queryKey: queryKeys.agents.jobs(agentId),
    queryFn: async ({ pageParam }) => {
      const offset = (pageParam as number) ?? 0;
      const client = getContractClient();
      if (!client) throw new Error(NOT_CONNECTED);
      if (!agent) return [];
      const ids: number[] = await client.getJobsByAgent(agent.owner, offset, PAGE_SIZE);
      return Promise.all(ids.map((id: number) => client.getJob(id)));
    },
    initialPageParam: 0,
    enabled: !!agentId && !!agent,
    getNextPageParam,
  });
}

export interface AgentReviewsPage {
  reviews: Review[];
  /** Total number of reviews when the contract exposes it, otherwise undefined. */
  total?: number;
}

export interface AgentReviewsOptions {
  /** Page size override (defaults to PAGE_SIZE). */
  pageSize?: number;
}

/** Paginated reviews received by an agent. */
export function useAgentReviews(agentId: number, options: AgentReviewsOptions = {}) {
  const { getContractClient } = useStellar();
  const pageSize = options.pageSize ?? PAGE_SIZE;
  return useInfiniteQuery<AgentReviewsPage>({
    queryKey: queryKeys.agents.reviews(agentId),
    queryFn: async ({ pageParam }) => {
      const offset = (pageParam as number) ?? 0;
      const client = getContractClient();
      if (!client) throw new Error(NOT_CONNECTED);
      const agent = await client.getAgent(agentId);
      if (!agent) return { reviews: [], total: 0 };
      const ids: number[] = await client.getReviewsByReviewee(agent.owner, offset, pageSize);
      const reviews = await Promise.all(ids.map((id: number) => client.getReview(id)));
      let total: number | undefined;
      const maybeCount = (client as unknown as {
        getReviewCountByReviewee?: (owner: string) => Promise<number>;
      }).getReviewCountByReviewee;
      if (typeof maybeCount === 'function') {
        try {
          total = await maybeCount.call(client, agent.owner);
        } catch {
          total = undefined;
        }
      }
      return { reviews, total };
    },
    initialPageParam: 0,
    enabled: !!agentId,
    getNextPageParam: (lastPage, allPages) => {
      const next = getNextPageParam(lastPage.reviews, allPages.map((p) => p.reviews));
      if (next !== undefined) return next;
      if (lastPage.total !== undefined) {
        const loaded = allPages.reduce((sum, p) => sum + p.reviews.length, 0);
        return loaded < lastPage.total ? loaded : undefined;
      }
      return undefined;
    },
  });
}

export interface RatingDistribution {
  /** Count of reviews per star level (1..5). */
  counts: Record<1 | 2 | 3 | 4 | 5, number>;
  total: number;
  average: number;
}

/** Compute the rating distribution (counts per star level and average) from review data. */
export function computeRatingDistribution(reviews: readonly Review[]): RatingDistribution {
  const counts: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let total = 0;
  for (const review of reviews) {
    const rating = Math.round(Number((review as unknown as { rating?: number }).rating ?? 0));
    if (rating >= 1 && rating <= 5) {
      counts[rating as 1 | 2 | 3 | 4 | 5] += 1;
      sum += rating;
      total += 1;
    }
  }
  return {
    counts,
    total,
    average: total > 0 ? sum / total : 0,
  };
}
