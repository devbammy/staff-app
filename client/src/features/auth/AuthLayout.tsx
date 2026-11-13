import type { ReactNode } from 'react';
import { Brand } from '@/components/shell/Brand';

/** Sign-in pages: the form, plus a plain statement of what this place is. */
export const AuthLayout = ({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) => (
  <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
    <aside className="relative hidden overflow-hidden bg-adire-deep text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div className="flex items-center gap-3">
        <Brand onDark className="text-lg" />
      </div>
      {/* The workday, as a motif: the clock-in window at large scale */}
      {/* Drawn to scale over 08:00–10:30 (150 min), like the real ribbon */}
      <div aria-hidden className="flex flex-col gap-3">
        <div className="flex h-16 overflow-hidden rounded-surface border border-white/25">
          <div className="w-[20%] bg-white/5" />
          <div className="w-[30%] bg-white/25" />
          <div className="w-[10%] bg-[#f3c46b]/85" />
          <div className="w-[20%] bg-[repeating-linear-gradient(135deg,transparent_0_8px,rgb(255_255_255/0.18)_8px_9px)]" />
          <div className="flex-1 bg-white/10" />
        </div>
        <div className="relative h-5 text-sm text-white/70 tabular">
          {[
            ['08:30', 20],
            ['09:15', 50],
            ['09:30', 60],
            ['10:00', 80],
          ].map(([label, left]) => (
            <span
              key={label}
              className="absolute -translate-x-1/2"
              style={{ left: `${left}%` }}
            >
              {label}
            </span>
          ))}
        </div>
        <p className="mt-6 max-w-md text-2xl font-medium leading-snug">
          Clock in, take leave, see your pay. Everything about your workday at StarTech
          One, in one place.
        </p>
      </div>
      <p className="text-sm text-white/60">All times are West Africa Time.</p>
    </aside>

    <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-10 flex items-center gap-2.5 lg:hidden">
          <Brand />
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {description ? <p className="mt-2 text-muted">{description}</p> : null}
        <div className="mt-8">{children}</div>
      </div>
    </main>
  </div>
);
