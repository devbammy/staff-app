import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { useSession } from '@/features/auth/session';
import { formatWhen } from '@/lib/format';

// ---------------- Reports ----------------
interface Report {
  _id: string;
  title: string;
  department: string;
  message: string;
  fileUrl: string;
  createdAt: string;
  createdBy?: { name: string; email?: string } | string;
}

const MAX_BYTES = 500 * 1024; // server limit (config/multer.ts)
const ACCEPT = 'image/*,.pdf,.doc,.docx';

const reportSchema = z.object({
  title: z.string().trim().min(3, 'Give the report a title').max(200),
  department: z.string().trim().min(1, 'Which department is this for?').max(100),
  message: z.string().trim().min(3, 'Add a short summary').max(5000),
});

const SubmitReport = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const { data: session } = useSession();
  const dept =
    typeof session?.user.department === 'object' ? session?.user.department?.name : '';
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const form = useForm<z.infer<typeof reportSchema>>({
    resolver: zodResolver(reportSchema),
    defaultValues: { department: dept ?? '' },
  });
  const submit = useMutation({
    mutationFn: (v: z.infer<typeof reportSchema>) => {
      const data = new FormData();
      Object.entries(v).forEach(([k, val]) => data.append(k, val));
      data.append('file', file!);
      return api.post('/reports/create', data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports'] });
      toast.success('Report submitted');
      form.reset({ department: dept ?? '' });
      setFile(null);
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const onSubmit = form.handleSubmit((v) => {
    if (!file) return setFileError('Attach the report file');
    submit.mutate(v);
  });
  const { errors } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Submit a report"
        description="PDF, Word or image, up to 500 KB."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="report-form"
            loading={submit.isPending}
          >
            Submit report
          </Button>
        }
      >
        <form
          id="report-form"
          className="flex flex-col gap-4"
          onSubmit={onSubmit}
          noValidate
        >
          <Field label="Title" error={errors.title?.message}>
            {(p) => <Input {...p} {...form.register('title')} />}
          </Field>
          <Field label="Department" error={errors.department?.message}>
            {(p) => <Input {...p} {...form.register('department')} />}
          </Field>
          <Field label="Summary" error={errors.message?.message}>
            {(p) => <Textarea {...p} rows={3} {...form.register('message')} />}
          </Field>
          <Field
            label="File"
            error={fileError}
            hint={file ? `${file.name} (${Math.ceil(file.size / 1024)} KB)` : undefined}
          >
            {(p) => (
              <Input
                {...p}
                type="file"
                accept={ACCEPT}
                className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-adire-soft file:px-3 file:py-1 file:text-adire"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFileError(
                    f && f.size > MAX_BYTES
                      ? 'That file is over 500 KB. Compress it or export a smaller PDF.'
                      : undefined,
                  );
                  setFile(f && f.size <= MAX_BYTES ? f : null);
                }}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const ReportsPage = () => {
  const [open, setOpen] = useState(false);
  const reports = useQuery({
    queryKey: ['reports', 'mine'],
    queryFn: async () =>
      (await api.get<{ reports: Report[] }>('/reports/my-reports')).reports,
  });
  return (
    <>
      <PageHeader
        title="Reports"
        description="Weekly or project reports you've sent to management."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            Submit report
          </Button>
        }
      />
      <Surface>
        {reports.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : reports.isError ? (
          <ErrorNote error={reports.error} onRetry={() => reports.refetch()} />
        ) : !reports.data.length ? (
          <EmptyState title="No reports yet">
            Reports you submit are listed here with their files.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {reports.data.map((r) => (
              <li key={r._id} className="flex items-start gap-4 px-5 py-4">
                <FileText className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-[560]">{r.title}</p>
                  <p className="line-clamp-2 text-sm">{r.message}</p>
                  <p className="mt-1 text-xs text-muted">
                    {r.department}, submitted {formatWhen(r.createdAt)}
                  </p>
                </div>
                <a
                  href={r.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-sm text-adire hover:underline"
                >
                  Open file
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Surface>
      <SubmitReport open={open} onOpenChange={setOpen} />
    </>
  );
};

// Policies and announcements moved to features/comms [3.7]
