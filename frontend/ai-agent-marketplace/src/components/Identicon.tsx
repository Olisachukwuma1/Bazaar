import React, { useMemo } from 'react';

export interface IdenticonProps {
  /** Wallet address (or any string) used to deterministically derive the pattern. */
  address: string;
  /** Rendered size in pixels (width and height). Defaults to 40. */
  size?: number;
  /** Optional additional class name. */
  className?: string;
  /** Optional inline style overrides. */
  style?: React.CSSProperties;
}

const GRID_SIZE = 5;
const CELL_COUNT = GRID_SIZE * GRID_SIZE;

/**
 * FNV-1a 32-bit hash.
 * Deterministic, fast, and dependency-free.
 */
function fnv1a(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    // hash *= 16777619 (FNV prime) using Math.imul for 32-bit overflow semantics
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Derive a deterministic HSL color string from a hash value.
 */
function hashToColor(hash: number, saturation: number, lightness: number): string {
  const hue = hash % 360;
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

/**
 * Build a deterministic symmetric 5x5 boolean grid from an address.
 * Only the left half (plus center column) is derived; the right half mirrors it.
 */
function buildGrid(address: string): boolean[] {
  const cells: boolean[] = new Array(CELL_COUNT).fill(false);
  const halfWidth = Math.ceil(GRID_SIZE / 2);

  // Use multiple hash rounds to get enough entropy for the half-grid.
  let hash = fnv1a(address);
  let bits = 0;
  let bitCount = 0;

  const nextBit = (): boolean => {
    if (bitCount === 0) {
      hash = fnv1a(address, hash ^ 0x9e3779b9);
      bits = hash;
      bitCount = 32;
    }
    const bit = (bits & 1) === 1;
    bits >>>= 1;
    bitCount -= 1;
    return bit;
  };

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < halfWidth; col++) {
      const filled = nextBit();
      cells[row * GRID_SIZE + col] = filled;
      const mirrorCol = GRID_SIZE - 1 - col;
      cells[row * GRID_SIZE + mirrorCol] = filled;
    }
  }

  return cells;
}

/**
 * Deterministic identicon avatar generated entirely client-side from a wallet address.
 * No network requests are made.
 */
export const Identicon: React.FC<IdenticonProps> = ({
  address,
  size = 40,
  className,
  style,
}) => {
  const { cells, foreground, background } = useMemo(() => {
    const normalized = (address ?? '').trim().toLowerCase();
    const grid = buildGrid(normalized);
    const fgHash = fnv1a(normalized);
    const bgHash = fnv1a(normalized, 0x1234567);
    return {
      cells: grid,
      foreground: hashToColor(fgHash, 65, 45),
      background: hashToColor(bgHash, 30, 92),
    };
  }, [address]);

  const cellSize = size / GRID_SIZE;
  const label = `Identicon for ${address}`;

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={className}
      style={{ display: 'block', borderRadius: '50%', ...style }}
      data-testid="identicon"
    >
      <rect width={size} height={size} fill={background} />
      {cells.map((filled, index) => {
        if (!filled) return null;
        const row = Math.floor(index / GRID_SIZE);
        const col = index % GRID_SIZE;
        return (
          <rect
            key={index}
            x={col * cellSize}
            y={row * cellSize}
            width={cellSize}
            height={cellSize}
            fill={foreground}
          />
        );
      })}
    </svg>
  );
};

export default Identicon;