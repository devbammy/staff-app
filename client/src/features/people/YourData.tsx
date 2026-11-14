import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Select, Textarea } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { formatDate } from '@/lib/format';
import {
  REQUEST_LABEL,
  saveJson,
  type DataRequest,
  type DataRequestType,
} from './privacy';

export const RequestStatus = ({ status }: { status: DataRequest['status'] }) =>
  status === 'open' ? (
    <Badge tone="late">Waiting for HR</Badge>
  ) : status === 'done' ? (
    <Badge tone="ontime">Done</Badge>
  ) : (
    <Badge>Refused</Badge>
  );

/** Download my data and ask HR about it (NDPA rights) [Phase 4]. */
export const YourData = () => {
  const qc = useQueryClient();
  const [type, setType] = useState<DataRequestType>('correction');
  const [details, setDetails] = useState('');
  const requests = useQuery({
    queryKey: ['privacy', 'mine'],
    queryFn: async () =>
      (await api.get<{ requests: DataRequest[] }>('/privacy/me/requests')).requests,
  });
  const download = useMutation({
    mutationFn: () => api.get<unknown>('/privacy/me/export'),
    onSuccess: (data) => {
      saveJson(data, `my-startech-data-${new Date().toISOString().slice(0, 10)}.json`);
      toast.success('Your data is downloading');
    },
    onError: (e) => toast.error(e.message),
  });
  const ask = useMutation({
    mutationFn: () => api.post('/privacy/me/requests', { type, details: details.trim() }),
    onSuccess: () => {
      setDetails('');
      qc.invalidateQueries({ queryKey: ['privacy', 'mine'] });
      toast.success('Sent to HR. They reply within 30 days.');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Surface aria-labelledby="your-data">
      <SurfaceHeader id="your-data" title="Your data">
        Under the Nigeria Data Protection Act you can see, correct or object to the
        personal data StarTech One holds about you.
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted">
            One file with your profile, attendance, leave, payslips, reviews and more.
          </p>
          <Button loading={download.isPending} onClick={() => download.mutate()}>
            <Download aria-hidden />
            Download my data
          </Button>
        </div>

        <form
          className="flex flex-col gap-4 border-t border-line pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate();
          }}
        >
          <Field label="Ask HR for">
            {(p) => (
              <Select
                {...p}
                value={type}
                onChange={(e) => setType(e.target.value as DataRequestType)}
              >
                {(Object.keys(REQUEST_LABEL) as DataRequestType[]).map((t) => (
                  <option key={t} value={t}>
                    {REQUEST_LABEL[t]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Your request"
            hint="What should change, and why. HR replies within 30 days."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={2000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
            )}
          </Field>
          <div>
            <Button type="submit" loading={ask.isPending}>
              Send to HR
            </Button>
          </div>
        </form>

        {requests.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : requests.isError ? (
          <ErrorNote error={requests.error} onRetry={() => requests.refetch()} />
        ) : requests.data.length ? (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {requests.data.map((r) => (
              <li key={r._id} className="flex flex-col gap-1 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-[560]">{REQUEST_LABEL[r.type]}</span>
                  <RequestStatus status={r.status} />
                </div>
                <p className="text-sm text-muted">
                  Sent {formatDate(r.createdAt)}
                  {r.status === 'open' ? `, answer due by ${formatDate(r.dueAt)}` : ''}
                </p>
                {r.response ? <p className="text-sm">HR: {r.response}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Surface>
  );
};
