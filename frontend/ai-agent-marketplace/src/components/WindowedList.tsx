import { useId, useRef, useState, type ReactNode } from 'react';

const WINDOW_SIZE = 24;

export function WindowedList<T>({ items, label, className, renderItem, page, onPageChange }: {
  items: readonly T[];
  label: string;
  className?: string;
  page?: number;
  onPageChange?: (page: number) => void;
  renderItem: (item: T) => ReactNode;
}) {
  const [localPage, setLocalPage] = useState(1);
  const listId = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const lastPage = Math.max(0, Math.ceil(items.length / WINDOW_SIZE) - 1);
  const currentPage = Math.min(Math.max(0, (page ?? localPage) - 1), lastPage);
  const start = currentPage * WINDOW_SIZE;

  function move(next: number) {
    if (onPageChange) onPageChange(next + 1);
    else setLocalPage(next + 1);
    status.current?.focus();
  }

  return (
    <section aria-label={label}>
      {lastPage > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p ref={status} tabIndex={-1} role="status">
            {start + 1}–{Math.min(start + WINDOW_SIZE, items.length)} of {items.length}
          </p>
          <button type="button" className="rounded border px-3 py-1 disabled:opacity-50"
            aria-controls={listId} disabled={currentPage === 0} onClick={() => move(currentPage - 1)}>
            Previous
          </button>
          <button type="button" className="rounded border px-3 py-1 disabled:opacity-50"
            aria-controls={listId} disabled={currentPage === lastPage} onClick={() => move(currentPage + 1)}>
            Next
          </button>
        </div>
      )}
      <div id={listId} className={className}>
        {items.slice(start, start + WINDOW_SIZE).map(renderItem)}
      </div>
    </section>
  );
}
