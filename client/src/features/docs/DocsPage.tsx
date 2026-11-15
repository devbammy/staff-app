import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Search } from 'lucide-react';
import { Input } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { DocText } from './DocText';
import { useDocs, type DocSection } from './hooks';

const plain = (s: DocSection) =>
  `${s.title} ${s.summary} ${s.body}`.replace(/\*\*/g, '').toLowerCase();

const slug = (group: string) => `docs-${group.toLowerCase().replace(/\W+/g, '-')}`;

/**
 * How the system works, in plain words [Phase 4]. Each person reads the
 * sections for the screens they have; super admins and HR read all of them.
 */
export const DocsPage = () => {
  const q = useDocs();
  const { hash } = useLocation();
  const [query, setQuery] = useState('');

  const term = query.trim().toLowerCase();
  const sections = useMemo(
    () =>
      (q.data?.sections ?? []).filter(
        (s) => !term || term.split(/\s+/).every((w) => plain(s).includes(w)),
      ),
    [q.data, term],
  );
  const groups = (q.data?.groups ?? []).filter((g) =>
    sections.some((s) => s.group === g),
  );

  // Deep links (/docs#leave) once the sections are on the page
  useEffect(() => {
    if (!q.data || !hash) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [q.data, hash]);

  const contents = (
    <nav aria-label="Contents" className="flex flex-col gap-4 text-sm">
      {groups.map((g) => (
        <div key={g} className="flex flex-col gap-1">
          <p className="font-[620] text-ink">{g}</p>
          <ul className="flex flex-col border-l border-line">
            {sections
              .filter((s) => s.group === g)
              .map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="-ml-px block border-l border-transparent py-1 pl-3 text-muted hover:border-adire hover:text-ink focus-visible:border-adire focus-visible:text-ink focus-visible:outline-none"
                  >
                    {s.title}
                  </a>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <PageHeader
        title="Docs"
        description={
          q.data?.fullAccess
            ? 'How every part of StarTech Staff works. You can read all sections, including the ones other people see.'
            : 'How StarTech Staff works for you. You see the sections for the screens you can use.'
        }
      />
      <div className="mb-6 max-w-xl">
        <label htmlFor="docs-search" className="sr-only">
          Search the docs
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <Input
            id="docs-search"
            type="search"
            placeholder="Search, for example “payslip” or “sick leave”"
            className="pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {q.isPending ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-40 w-full max-w-prose" />
        </div>
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : !sections.length ? (
        <EmptyState
          title={`Nothing matches “${query.trim()}”`}
          className="px-0"
          action={
            <button
              type="button"
              className="font-[560] text-adire hover:underline"
              onClick={() => setQuery('')}
            >
              Clear the search
            </button>
          }
        >
          Try a different word. If you still can’t find an answer, raise a ticket on the
          help desk.
        </EmptyState>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            {/* Below the sticky top bar (h-14) */}
            <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-2">
              {contents}
            </div>
          </aside>
          <details className="rounded-control border border-line px-4 py-3 lg:hidden">
            <summary className="cursor-pointer font-[560]">Contents</summary>
            <div className="mt-4">{contents}</div>
          </details>

          <div className="flex min-w-0 flex-col gap-12">
            {groups.map((g) => (
              <section key={g} aria-labelledby={slug(g)} className="flex flex-col gap-8">
                <h2
                  id={slug(g)}
                  className="border-b border-line pb-2 text-lg font-bold text-ink"
                >
                  {g}
                </h2>
                {sections
                  .filter((s) => s.group === g)
                  .map((s) => (
                    <article
                      key={s.id}
                      id={s.id}
                      aria-labelledby={`${s.id}-title`}
                      className="flex max-w-prose scroll-mt-20 flex-col gap-3"
                    >
                      <div className="flex flex-col gap-1">
                        <h3 id={`${s.id}-title`} className="text-base font-bold text-ink">
                          {s.title}
                        </h3>
                        <p className="text-sm text-muted">{s.summary}</p>
                      </div>
                      <DocText body={s.body} />
                      {s.link ? (
                        <Link
                          to={s.link.to}
                          className="inline-flex w-fit items-center gap-1 font-[560] text-adire hover:underline"
                        >
                          {s.link.label}
                          <ArrowUpRight className="size-4" aria-hidden />
                        </Link>
                      ) : null}
                    </article>
                  ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
