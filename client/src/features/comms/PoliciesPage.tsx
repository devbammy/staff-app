import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatDate } from '@/lib/format';
import { useCommsMutation, usePolicies, type PolicyItem } from './hooks';

/** Company policies: read them and confirm you accept the current version [3.7]. */
export const PoliciesPage = () => {
  const q = usePolicies();
  const ack = useCommsMutation(
    (id: string) => api.post(`/policies/${id}/acknowledge`),
    'Thanks. Recorded that you’ve read and accept it.',
  );
  const open = async (p: PolicyItem) => {
    // Built-in PDFs are served by the app; uploads need a short-lived link
    if (p.url && !p.file) return window.open(p.url, '_blank', 'noopener');
    try {
      const { url } = await api.get<{ url: string }>(`/policies/${p._id}/file`);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const outstanding =
    q.data?.filter((p) => p.requiresAck && !p.acknowledgedAt).length ?? 0;
  return (
    <>
      <PageHeader
        title="Policies"
        description={
          outstanding
            ? `${outstanding} ${outstanding === 1 ? 'policy needs' : 'policies need'} you to read and accept ${outstanding === 1 ? 'it' : 'them'}.`
            : 'The rules and HR policies that apply to everyone.'
        }
      />
      {q.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length ? (
        <Surface>
          <ul className="divide-y divide-line">
            {q.data.map((p) => (
              <li
                key={p._id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 font-[560]">
                    {p.title}
                    {p.version > 1 ? (
                      <span className="text-xs font-normal text-muted">
                        Version {p.version}
                      </span>
                    ) : null}
                    {p.requiresAck && !p.acknowledgedAt ? (
                      <Badge tone="late">
                        {p.previouslyAcknowledged
                          ? 'Updated: please accept again'
                          : 'Please read and accept'}
                      </Badge>
                    ) : null}
                  </span>
                  {p.summary ? (
                    <span className="text-sm text-muted">{p.summary}</span>
                  ) : null}
                  {p.versionNote && p.version > 1 ? (
                    <span className="text-sm text-muted">
                      What changed: {p.versionNote}
                    </span>
                  ) : null}
                  {p.acknowledgedAt ? (
                    <span className="text-xs text-muted">
                      You accepted this on {formatDate(p.acknowledgedAt)}.
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => open(p)}>
                    <ExternalLink />
                    Read
                  </Button>
                  {p.requiresAck && !p.acknowledgedAt ? (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={ack.isPending && ack.variables === p._id}
                      onClick={() => ack.mutate(p._id)}
                    >
                      I’ve read and accept it
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Surface>
      ) : (
        <Surface>
          <EmptyState title="No policies yet" />
        </Surface>
      )}
    </>
  );
};
