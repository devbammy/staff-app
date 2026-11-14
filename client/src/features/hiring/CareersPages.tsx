import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { formatDate } from '@/lib/format';
import { TYPE_LABEL, type EmploymentType } from './hooks';

/**
 * Public careers page [3.6]: no sign-in. Lists open jobs HR has posted
 * publicly and takes applications (with an optional CV).
 */
interface PublicJob {
  title: string;
  department: { name: string };
  employmentType: EmploymentType;
  location?: string;
  description?: string;
  requirements?: string;
  postedAt?: string;
  slug: string;
}

const Shell = ({
  company,
  children,
}: {
  company?: string;
  children: React.ReactNode;
}) => (
  <div className="min-h-dvh bg-paper">
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
        <Link to="/careers" className="font-bold text-adire">
          {company ?? 'StarTech One'}
        </Link>
        <span className="text-sm text-muted">Careers</span>
      </div>
    </header>
    <main className="mx-auto max-w-3xl px-4 py-8">{children}</main>
  </div>
);

export const CareersPage = () => {
  const q = useQuery({
    queryKey: ['careers'],
    queryFn: () => api.get<{ company: string; jobs: PublicJob[] }>('/careers'),
  });
  return (
    <Shell company={q.data?.company}>
      <h1 className="mb-1 text-3xl font-bold">Work with us</h1>
      <p className="mb-8 max-w-prose text-muted">
        Open roles at {q.data?.company ?? 'StarTech One'}. Apply in a few minutes; we
        reply to everyone.
      </p>
      {q.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.jobs.length ? (
        <Surface>
          <ul className="divide-y divide-line">
            {q.data.jobs.map((j) => (
              <li key={j.slug}>
                <Link
                  to={`/careers/${j.slug}`}
                  className="flex flex-col gap-1 px-5 py-4 hover:bg-surface-2"
                >
                  <span className="text-lg font-[560]">{j.title}</span>
                  <span className="text-sm text-muted">
                    {j.department.name} · {TYPE_LABEL[j.employmentType]}
                    {j.location ? ` · ${j.location}` : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>
      ) : (
        <Surface>
          <EmptyState title="No open roles right now">Check back soon.</EmptyState>
        </Surface>
      )}
    </Shell>
  );
};

export const CareerJobPage = () => {
  const { slug = '' } = useParams();
  const q = useQuery({
    queryKey: ['careers', slug],
    queryFn: () =>
      api.get<{ company: string; job: PublicJob; retentionMonths?: number }>(
        `/careers/${slug}`,
      ),
    retry: false,
  });
  const [f, setF] = useState({
    name: '',
    email: '',
    phone: '',
    profileUrl: '',
    coverNote: '',
    website: '',
  });
  const [cv, setCv] = useState<File | null>(null);
  const apply = useMutation({
    mutationFn: () => {
      const body = new FormData();
      for (const [k, v] of Object.entries(f)) if (v) body.append(k, v);
      if (cv) body.append('cv', cv);
      return api.post(`/careers/${slug}/apply`, body);
    },
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  return (
    <Shell company={q.data?.company}>
      <Link
        to="/careers"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
      >
        <ChevronLeft className="size-4" />
        All roles
      </Link>
      {q.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : q.isError ? (
        <Surface>
          <EmptyState
            title="This role is no longer open"
            action={
              <Link to="/careers" className="text-adire hover:underline">
                See open roles
              </Link>
            }
          />
        </Surface>
      ) : (
        <div className="flex flex-col gap-8">
          <header className="flex flex-col gap-1">
            <h1 className="text-3xl font-bold">{q.data.job.title}</h1>
            <p className="text-muted">
              {q.data.job.department.name} · {TYPE_LABEL[q.data.job.employmentType]}
              {q.data.job.location ? ` · ${q.data.job.location}` : ''}
              {q.data.job.postedAt ? ` · Posted ${formatDate(q.data.job.postedAt)}` : ''}
            </p>
          </header>
          {q.data.job.description ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-[560]">About the role</h2>
              <p className="max-w-prose whitespace-pre-line">{q.data.job.description}</p>
            </section>
          ) : null}
          {q.data.job.requirements ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-[560]">What we’re looking for</h2>
              <p className="max-w-prose whitespace-pre-line">{q.data.job.requirements}</p>
            </section>
          ) : null}
          <Surface className="p-5">
            {apply.isSuccess ? (
              <div className="flex flex-col gap-1" role="status">
                <h2 className="text-lg font-[560]">
                  Thanks, {f.name.split(' ')[0]}. We’ve got your application.
                </h2>
                <p className="text-muted">
                  We’ve sent a confirmation to {f.email} and will be in touch about next
                  steps.
                </p>
              </div>
            ) : (
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  apply.mutate();
                }}
              >
                <h2 className="text-lg font-[560]">Apply for this role</h2>
                <Field label="Full name">
                  {(p) => (
                    <Input
                      {...p}
                      required
                      autoComplete="name"
                      value={f.name}
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  )}
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Email">
                    {(p) => (
                      <Input
                        {...p}
                        required
                        type="email"
                        autoComplete="email"
                        value={f.email}
                        onChange={(e) => set({ email: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="Phone (optional)">
                    {(p) => (
                      <Input
                        {...p}
                        type="tel"
                        autoComplete="tel"
                        value={f.phone}
                        onChange={(e) => set({ phone: e.target.value })}
                      />
                    )}
                  </Field>
                </div>
                <Field label="LinkedIn or portfolio (optional)">
                  {(p) => (
                    <Input
                      {...p}
                      type="url"
                      placeholder="https://"
                      value={f.profileUrl}
                      onChange={(e) => set({ profileUrl: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Why this role? (optional)">
                  {(p) => (
                    <Textarea
                      {...p}
                      rows={4}
                      value={f.coverNote}
                      onChange={(e) => set({ coverNote: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="CV" hint="PDF or Word, up to 5 MB.">
                  {(p) => (
                    <Input
                      {...p}
                      type="file"
                      accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={(e) => setCv(e.target.files?.[0] ?? null)}
                    />
                  )}
                </Field>
                {/* Honeypot: hidden from people and screen readers */}
                <div
                  aria-hidden
                  className="absolute -left-[9999px] h-0 w-0 overflow-hidden"
                >
                  <label>
                    Website
                    <input
                      tabIndex={-1}
                      autoComplete="off"
                      value={f.website}
                      onChange={(e) => set({ website: e.target.value })}
                    />
                  </label>
                </div>
                {apply.isError ? (
                  <p role="alert" className="text-sm text-absent">
                    {apply.error.message}
                  </p>
                ) : null}
                <div>
                  <Button type="submit" variant="primary" loading={apply.isPending}>
                    Send application
                  </Button>
                </div>
                <p className="text-xs text-muted">
                  We use your details only to consider you for roles here. If you aren’t
                  hired, we delete them{' '}
                  {q.data?.retentionMonths
                    ? `${q.data.retentionMonths} months after your application closes.`
                    : 'once your application closes.'}{' '}
                  To see or remove them sooner, reply to any email from us.
                </p>
              </form>
            )}
          </Surface>
        </div>
      )}
    </Shell>
  );
};
