import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type Tone = 'neutral' | 'adire' | 'ontime' | 'late' | 'absent' | 'leave';

const tones: Record<Tone, string> = {
  neutral: 'bg-ink/[0.06] text-muted',
  adire: 'bg-adire-soft text-adire',
  ontime: 'bg-ontime-soft text-ontime',
  late: 'bg-late-soft text-late',
  absent: 'bg-absent-soft text-absent',
  leave: 'bg-leave-soft text-leave',
};

export const Badge = ({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) => (
  <span
    className={cn(
      'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-[560]',
      tones[tone],
      className,
    )}
  >
    {children}
  </span>
);

/** One mapping from every status in the system to its tone and label. */
const STATUS: Record<string, { tone: Tone; label: string }> = {
  present: { tone: 'ontime', label: 'On time' },
  late: { tone: 'late', label: 'Late' },
  absent: { tone: 'absent', label: 'Absent' },
  leave: { tone: 'leave', label: 'On leave' },
  holiday: { tone: 'leave', label: 'Holiday' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  submitted: { tone: 'late', label: 'Waiting' },
  draft: { tone: 'neutral', label: 'Draft' },
  weekend: { tone: 'neutral', label: 'Weekend' },
  pending: { tone: 'late', label: 'Pending' },
  approved: { tone: 'ontime', label: 'Approved' },
  rejected: { tone: 'absent', label: 'Rejected' },
  paid: { tone: 'ontime', label: 'Paid' },
  'in-progress': { tone: 'adire', label: 'In progress' },
  completed: { tone: 'ontime', label: 'Done' },
  open: { tone: 'adire', label: 'Open' },
  resolved: { tone: 'ontime', label: 'Resolved' },
  closed: { tone: 'neutral', label: 'Closed' },
  terminated: { tone: 'neutral', label: 'Deactivated' },
  active: { tone: 'ontime', label: 'Active' },
};

export const statusTone = (status: string): Tone => STATUS[status]?.tone ?? 'neutral';

export const StatusBadge = ({ status, label }: { status: string; label?: string }) => {
  const s = STATUS[status] ?? { tone: 'neutral' as Tone, label: status };
  return (
    <Badge tone={s.tone}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {label ?? s.label}
    </Badge>
  );
};
