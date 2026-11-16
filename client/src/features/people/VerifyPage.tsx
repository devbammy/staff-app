import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, ShieldX } from 'lucide-react';
import { api, apiUrl, ApiError } from '@/lib/api';
import logo from '@/assets/logo.png';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { formatTime } from '@/lib/format';

/**
 * Public ID card check [ID cards]: opened by scanning the QR code on the back
 * of a card. No sign-in. A valid card shows the photo, name, job title and
 * department; an invalid one shows nothing about the person.
 */
type Result =
  | { valid: false; company: string }
  | {
      valid: true;
      company: string;
      name: string;
      jobTitle: string | null;
      department: string | null;
      hasPhoto: boolean;
      photoVersion: number | null;
    };

export const VerifyPage = () => {
  const { token = '' } = useParams();
  const q = useQuery({
    queryKey: ['verify', token],
    queryFn: async () => (await api.get<{ card: Result }>(`/verify/${token}`)).card,
    retry: false,
    staleTime: 0,
  });

  return (
    <main className="flex min-h-dvh flex-col items-center bg-paper px-4 py-10">
      <img src={logo} alt="StarTech One" className="h-8 w-auto" />
      <section
        aria-live="polite"
        className="mt-8 flex w-full max-w-sm flex-col items-center rounded-surface border border-line bg-surface px-6 py-8 text-center"
      >
        {q.isPending ? (
          <>
            <Skeleton className="size-40 rounded-2xl" />
            <Skeleton className="mt-5 h-6 w-48" />
            <Skeleton className="mt-2 h-4 w-32" />
          </>
        ) : q.isError ? (
          <Invalid
            title={
              q.error instanceof ApiError && q.error.status === 404
                ? 'We couldn’t find this card'
                : 'We couldn’t check this card'
            }
          >
            {q.error instanceof ApiError && q.error.status === 404
              ? 'The code may be damaged. Ask to see another form of ID, or call reception.'
              : 'Check your internet connection and try again.'}
            {!(q.error instanceof ApiError && q.error.status === 404) ? (
              <Button className="mt-4" onClick={() => q.refetch()}>
                Try again
              </Button>
            ) : null}
          </Invalid>
        ) : q.data.valid ? (
          <>
            <div className="size-40 overflow-hidden rounded-2xl bg-adire-soft">
              {q.data.photoVersion ? (
                <img
                  src={apiUrl(`/verify/${token}/photo?size=m&v=${q.data.photoVersion}`)}
                  alt={`Photo of ${q.data.name}`}
                  className="size-full object-cover"
                />
              ) : null}
            </div>
            <h1 className="mt-5 text-2xl font-bold">{q.data.name}</h1>
            {q.data.jobTitle || q.data.department ? (
              <p className="mt-1 text-muted">
                {[q.data.jobTitle, q.data.department].filter(Boolean).join(', ')}
              </p>
            ) : null}
            <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-ontime-soft px-3 py-1.5 font-[560] text-ontime">
              <BadgeCheck className="size-5" aria-hidden />
              Current staff member
            </p>
            <p className="mt-4 text-sm text-muted">
              Checked at {formatTime(new Date())}. Make sure the photo matches the person.
            </p>
          </>
        ) : (
          <Invalid title="This card isn’t valid">
            It was replaced, or the person no longer works at {q.data.company}. Ask for
            their current card, or call reception.
          </Invalid>
        )}
      </section>
    </main>
  );
};

const Invalid = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col items-center">
    <span className="flex size-16 items-center justify-center rounded-full bg-absent-soft">
      <ShieldX className="size-8 text-absent" aria-hidden />
    </span>
    <h1 className="mt-5 text-xl font-bold">{title}</h1>
    <p className="mt-2 text-muted">{children}</p>
  </div>
);
