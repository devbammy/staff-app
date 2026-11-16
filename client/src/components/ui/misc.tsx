import type { ReactNode } from 'react';
import * as A from '@radix-ui/react-avatar';
import { cn } from '@/lib/cn';
import { photoUrl } from '@/lib/api';

/**
 * A person's photo, or their initials when there's none (or it can't load).
 * Pass `photo` with their id and photo version to show the picture.
 */
export const Avatar = ({
  name,
  size = 32,
  photo,
}: {
  name?: string;
  size?: number;
  photo?: { id: string; version?: number | null } | null;
}) => {
  const initials =
    name
      ?.trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '?';
  return (
    <A.Root
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-adire-soft font-[560] text-adire"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {photo?.version ? (
        <A.Image
          src={photoUrl(photo.id, photo.version, size > 64 ? 'm' : 's')}
          alt={name ?? ''}
          className="size-full object-cover"
        />
      ) : null}
      <A.Fallback delayMs={photo?.version ? 400 : 0}>{initials}</A.Fallback>
    </A.Root>
  );
};

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cn('animate-pulse rounded-md bg-ink/[0.07]', className)} aria-hidden />
);

/** An empty list is an invitation to act. */
export const EmptyState = ({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) => (
  <div className={cn('flex flex-col items-start gap-2 px-5 py-8', className)}>
    <p className="font-[560]">{title}</p>
    {children ? <p className="max-w-prose text-sm text-muted">{children}</p> : null}
    {action ? <div className="mt-2">{action}</div> : null}
  </div>
);

/** A grouping surface. Use only where grouping carries meaning. */
export const Surface = ({
  children,
  className,
  as: As = 'section',
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'aside';
  'aria-labelledby'?: string;
}) => (
  <As
    className={cn('rounded-surface border border-line bg-surface', className)}
    {...rest}
  >
    {children}
  </As>
);

/** Heading row inside a surface: title left, optional action right. */
export const SurfaceHeader = ({
  id,
  title,
  action,
  children,
}: {
  id?: string;
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) => (
  <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
    <div className="flex flex-col gap-0.5">
      <h2 id={id} className="text-base font-bold">
        {title}
      </h2>
      {children ? <p className="text-sm text-muted">{children}</p> : null}
    </div>
    {action}
  </div>
);

export const ErrorNote = ({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
    <span className="text-absent">
      {error instanceof Error ? error.message : 'Something went wrong.'}
    </span>
    {onRetry ? (
      <button
        type="button"
        onClick={onRetry}
        className="font-[560] text-adire hover:underline"
      >
        Try again
      </button>
    ) : null}
  </div>
);
