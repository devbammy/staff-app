import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader, Tab, Tabs, TabsContent, TabsList } from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import { formatDate } from '@/lib/format';
import { RequestStatus } from '@/features/people/YourData';
import { REQUEST_LABEL, saveJson, type DataRequest } from '@/features/people/privacy';

interface DuePerson {
  _id: string;
  name: string;
  email: string;
  jobTitle?: string;
  department?: { name: string } | null;
  terminatedAt?: string;
}

/** Data requests and retention (NDPA) [Phase 4]. */
export const PrivacyPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'requests';
  return (
    <>
      <PageHeader
        title="Privacy"
        description="Answer people’s requests about their personal data within 30 days, and remove details once records no longer need to be kept."
      />
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams(v === 'requests' ? {} : { tab: v }, { replace: true })
        }
      >
        <TabsList>
          <Tab value="requests">Requests</Tab>
          <Tab value="retention">Former employees</Tab>
        </TabsList>
        <TabsContent value="requests">
          <Requests />
        </TabsContent>
        <TabsContent value="retention">
          <Retention />
        </TabsContent>
      </Tabs>
    </>
  );
};

const Requests = () => {
  const { data: session } = useSession();
  const [status, setStatus] = useState('open');
  const [answering, setAnswering] = useState<DataRequest | null>(null);
  const q = useQuery({
    queryKey: ['privacy', 'requests', status],
    queryFn: async () =>
      (
        await api.get<{ requests: DataRequest[] }>(
          `/privacy/requests${status ? `?status=${status}` : ''}`,
        )
      ).requests,
  });
  const exportFor = useMutation({
    mutationFn: async (r: DataRequest) => ({
      r,
      data: await api.get<unknown>(`/privacy/people/${r.staff!._id}/export`),
    }),
    onSuccess: ({ r, data }) =>
      saveJson(data, `data-${r.staff!.name.replace(/\W+/g, '-').toLowerCase()}.json`),
    onError: (e) => toast.error(e.message),
  });
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Show">
          {(p) => (
            <Select
              {...p}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-48"
            >
              <option value="open">Waiting for an answer</option>
              <option value="done">Done</option>
              <option value="refused">Refused</option>
              <option value="">All</option>
            </Select>
          )}
        </Field>
      </div>
      <Surface>
        {q.isPending ? (
          <Skeleton className="m-5 h-16" />
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data.length ? (
          <EmptyState title={status === 'open' ? 'No requests waiting' : 'Nothing here'}>
            When someone asks about their data from their profile, it appears here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {q.data.map((r) => {
              const late = r.status === 'open' && r.dueAt.slice(0, 10) < today;
              return (
                <li key={r._id} className="flex flex-col gap-2 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-[560]">
                      {r.staff?.name ?? 'Unknown'}{' '}
                      <span className="font-normal text-muted">
                        {REQUEST_LABEL[r.type]}
                      </span>
                    </span>
                    <RequestStatus status={r.status} />
                  </div>
                  {r.details ? <p className="text-sm">“{r.details}”</p> : null}
                  <p className={late ? 'text-sm text-absent' : 'text-sm text-muted'}>
                    Sent {formatDate(r.createdAt)}.{' '}
                    {r.status === 'open'
                      ? `${late ? 'Overdue: was due' : 'Answer by'} ${formatDate(r.dueAt)}.`
                      : null}
                  </p>
                  {r.response ? <p className="text-sm">Answer: {r.response}</p> : null}
                  {r.status === 'open' ? (
                    <div className="flex flex-wrap gap-2">
                      {r.type === 'access' &&
                      can(session, 'staff:sensitive') &&
                      r.staff ? (
                        <Button
                          size="sm"
                          loading={
                            exportFor.isPending && exportFor.variables?._id === r._id
                          }
                          onClick={() => exportFor.mutate(r)}
                        >
                          Download their data
                        </Button>
                      ) : null}
                      <Button size="sm" variant="primary" onClick={() => setAnswering(r)}>
                        Answer
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Surface>
      <AnswerDialog request={answering} onClose={() => setAnswering(null)} />
    </div>
  );
};

const AnswerDialog = ({
  request,
  onClose,
}: {
  request: DataRequest | null;
  onClose: () => void;
}) => {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'done' | 'refused'>('done');
  const [response, setResponse] = useState('');
  const decide = useMutation({
    mutationFn: () =>
      api.post(`/privacy/requests/${request!._id}/decide`, { status, response }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['privacy', 'requests'] });
      toast.success('Answer sent');
      setResponse('');
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open={Boolean(request)} onOpenChange={(o) => !o && onClose()}>
      {request ? (
        <DialogContent
          title={`Answer ${request.staff?.name ?? ''}`}
          description={REQUEST_LABEL[request.type]}
          footer={
            <Button
              variant="primary"
              loading={decide.isPending}
              disabled={!response.trim()}
              onClick={() => decide.mutate()}
            >
              Send answer
            </Button>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Outcome">
              {(p) => (
                <Select
                  {...p}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'done' | 'refused')}
                >
                  <option value="done">Done</option>
                  <option value="refused">Refused (explain why)</option>
                </Select>
              )}
            </Field>
            <Field
              label="Message to them"
              hint="What you changed or sent, or the legal reason you can’t (for example, tax records must be kept for 6 years)."
            >
              {(p) => (
                <Textarea
                  {...p}
                  rows={4}
                  maxLength={2000}
                  value={response}
                  onChange={(e) => setResponse(e.target.value)}
                />
              )}
            </Field>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
};

const Retention = () => {
  const qc = useQueryClient();
  const { data: session } = useSession();
  const [target, setTarget] = useState<DuePerson | null>(null);
  const q = useQuery({
    queryKey: ['privacy', 'retention'],
    queryFn: async () => (await api.get<{ due: DuePerson[] }>('/privacy/retention')).due,
  });
  const anonymise = useMutation({
    mutationFn: (p: DuePerson) =>
      api.post<{ name: string }>(`/privacy/people/${p._id}/anonymise`, { confirm: true }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['privacy', 'retention'] });
      toast.success(`Done. They now appear as “${r.name}”.`);
      setTarget(null);
    },
    onError: (e) => toast.error(e.message),
  });
  const canAnonymise = can(session, 'roles:manage');

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-sm text-muted">
        People who left longer ago than the retention period in Settings. Anonymising
        removes their name, contact details, personal profile and documents. Payslips, tax
        and attendance records stay under a code name.
        {canAnonymise ? '' : ' Only a super admin can anonymise.'}
      </p>
      <Surface>
        {q.isPending ? (
          <Skeleton className="m-5 h-16" />
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data.length ? (
          <EmptyState title="No one is due">
            Former employees appear here when their records no longer need to be kept.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {q.data.map((p) => (
              <li
                key={p._id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="font-[560]">{p.name}</span>
                  <span className="text-sm text-muted">
                    {[p.jobTitle, p.department?.name].filter(Boolean).join(', ')}
                    {p.terminatedAt ? ` · left ${formatDate(p.terminatedAt)}` : ''}
                  </span>
                </div>
                {canAnonymise ? (
                  <Button size="sm" variant="danger" onClick={() => setTarget(p)}>
                    Anonymise
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Surface>
      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(o) => !o && setTarget(null)}
        title={`Anonymise ${target?.name ?? ''}?`}
        description="Their name, contact details, personal profile and document files are removed for good. This can’t be undone."
        confirmLabel="Anonymise for good"
        danger
        loading={anonymise.isPending}
        onConfirm={() => target && anonymise.mutate(target)}
      />
    </div>
  );
};
