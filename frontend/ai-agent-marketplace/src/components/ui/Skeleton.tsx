import React from 'react';

export interface SkeletonProps {
  className?: string;
  width?: string | number;
  height?: string | number;
  rounded?: 'none' | 'sm' | 'md' | 'lg' | 'full';
  'aria-label'?: string;
  'data-testid'?: string;
}

const roundedClasses: Record<NonNullable<SkeletonProps['rounded']>, string> = {
  none: 'rounded-none',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  full: 'rounded-full',
};

function toCssSize(value?: string | number): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === 'number' ? `${value}px` : value;
}

/**
 * Base skeleton block with a shimmer animation.
 * The shimmer is automatically disabled when the user prefers reduced motion
 * (handled via the `motion-safe:` / `motion-reduce:` Tailwind variants).
 */
export const Skeleton: React.FC<SkeletonProps> = ({
  className = '',
  width,
  height,
  rounded = 'md',
  'aria-label': ariaLabel = 'Loading',
  'data-testid': dataTestId = 'skeleton',
}) => {
  return (
    <div
      role="status"
      aria-label={ariaLabel}
      aria-busy="true"
      data-testid={dataTestId}
      className={[
        'relative overflow-hidden bg-gray-200 dark:bg-gray-700',
        roundedClasses[rounded],
        'motion-safe:animate-pulse',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        width: toCssSize(width),
        height: toCssSize(height),
      }}
    >
      <span className="sr-only">Loading…</span>
    </div>
  );
};

export interface SkeletonCardProps {
  className?: string;
  'data-testid'?: string;
}

/**
 * Skeleton matching the marketplace/dashboard card layout:
 * thumbnail, title, two lines of description, and a footer row.
 */
export const SkeletonCard: React.FC<SkeletonCardProps> = ({
  className = '',
  'data-testid': dataTestId = 'skeleton-card',
}) => {
  return (
    <div
      data-testid={dataTestId}
      className={[
        'flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Skeleton height={160} rounded="md" data-testid="skeleton-card-thumbnail" />
      <Skeleton height={20} width="70%" rounded="sm" data-testid="skeleton-card-title" />
      <div className="flex flex-col gap-2">
        <Skeleton height={12} width="100%" rounded="sm" data-testid="skeleton-card-line" />
        <Skeleton height={12} width="85%" rounded="sm" data-testid="skeleton-card-line" />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <Skeleton height={16} width={80} rounded="full" data-testid="skeleton-card-badge" />
        <Skeleton height={32} width={96} rounded="md" data-testid="skeleton-card-action" />
      </div>
    </div>
  );
};

export interface SkeletonListProps {
  count?: number;
  className?: string;
  itemClassName?: string;
  'data-testid'?: string;
}

/**
 * Skeleton list rendering `count` SkeletonCard items in a responsive grid.
 */
export const SkeletonList: React.FC<SkeletonListProps> = ({
  count = 6,
  className = '',
  itemClassName = '',
  'data-testid': dataTestId = 'skeleton-list',
}) => {
  const items = Array.from({ length: Math.max(0, count) }, (_, i) => i);
  return (
    <div
      data-testid={dataTestId}
      role="status"
      aria-label="Loading list"
      aria-busy="true"
      className={[
        'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {items.map((i) => (
        <SkeletonCard key={i} className={itemClassName} data-testid="skeleton-list-item" />
      ))}
    </div>
  );
};

export interface SkeletonDetailProps {
  className?: string;
  'data-testid'?: string;
}

/**
 * Skeleton matching a detail page layout:
 * header with title + meta, hero/media block, and body paragraphs.
 */
export const SkeletonDetail: React.FC<SkeletonDetailProps> = ({
  className = '',
  'data-testid': dataTestId = 'skeleton-detail',
}) => {
  return (
    <div
      data-testid={dataTestId}
      role="status"
      aria-label="Loading detail"
      aria-busy="true"
      className={['flex flex-col gap-6', className].filter(Boolean).join(' ')}
    >
      <div className="flex flex-col gap-3">
        <Skeleton height={32} width="60%" rounded="sm" data-testid="skeleton-detail-title" />
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton height={20} width={100} rounded="full" data-testid="skeleton-detail-meta" />
          <Skeleton height={20} width={80} rounded="full" data-testid="skeleton-detail-meta" />
          <Skeleton height={20} width={120} rounded="full" data-testid="skeleton-detail-meta" />
        </div>
      </div>

      <Skeleton height={280} rounded="lg" data-testid="skeleton-detail-hero" />

      <div className="flex flex-col gap-3">
        <Skeleton height={14} width="100%" rounded="sm" data-testid="skeleton-detail-line" />
        <Skeleton height={14} width="95%" rounded="sm" data-testid="skeleton-detail-line" />
        <Skeleton height={14} width="90%" rounded="sm" data-testid="skeleton-detail-line" />
        <Skeleton height={14} width="80%" rounded="sm" data-testid="skeleton-detail-line" />
      </div>

      <div className="flex items-center gap-3">
        <Skeleton height={40} width={140} rounded="md" data-testid="skeleton-detail-action" />
        <Skeleton height={40} width={120} rounded="md" data-testid="skeleton-detail-action" />
      </div>
    </div>
  );
};

export default Skeleton;