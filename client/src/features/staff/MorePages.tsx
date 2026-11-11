import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import {
  Avatar,
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { DetailList, PageHeader } from '@/components/ui/page';
import { useSession } from '@/features/auth/session';
import { formatDate, formatNaira, formatWhen, sentence } from '@/lib/format';
import type { Notification, Staff } from '@/lib/types';
import { useMyNotifications } from './hooks';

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

// ---------------- Policies ----------------
const POLICIES = [
  {
    title: 'Rules and regulations 2026',
    description: 'Working hours, conduct, attendance and disciplinary procedures.',
    href: '/Rules_and_Regulation_2026.pdf',
  },
  {
    title: 'HR policy guide',
    description: 'Leave, pay, benefits and how HR decisions are made, explained in full.',
    href: '/StarTechOne_Full_HR_Policy_Explanatory_Guide.pdf',
  },
];

export const PoliciesPage = () => (
  <>
    <PageHeader
      title="Policies"
      description="The rules everyone at StarTech One works by."
    />
    <Surface>
      <ul className="divide-y divide-line">
        {POLICIES.map((p) => (
          <li key={p.href}>
            <a
              href={p.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 px-5 py-4 hover:bg-surface-2"
            >
              <FileText className="size-5 shrink-0 text-adire" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-[560]">{p.title}</span>
                <span className="text-sm text-muted">{p.description}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-sm text-adire">
                PDF
                <ExternalLink className="size-3.5" aria-hidden />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Surface>
  </>
);

// ---------------- Announcements ----------------
export const AnnouncementsPage = () => {
  const qc = useQueryClient();
  const notes = useMyNotifications();
  const [openId, setOpenId] = useState<string | null>(null);
  const read = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/read-notification/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const open = (n: Notification) => {
    setOpenId(openId === n._id ? null : n._id);
    if (!n.isRead) read.mutate(n._id);
  };
  const unread = notes.data?.filter((n) => !n.isRead).length ?? 0;

  return (
    <>
      <PageHeader
        title="Announcements"
        description={
          unread
            ? `${unread} unread. Opening one marks it read.`
            : 'Notices from HR and your team lead.'
        }
      />
      <Surface>
        {notes.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : notes.isError ? (
          <ErrorNote error={notes.error} onRetry={() => notes.refetch()} />
        ) : !notes.data.length ? (
          <EmptyState title="No announcements">
            Company and team notices will appear here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {notes.data.map((n) => (
              <li key={n._id}>
                <button
                  type="button"
                  onClick={() => open(n)}
                  aria-expanded={openId === n._id}
                  className="flex w-full items-start gap-3 px-5 py-4 text-left hover:bg-surface-2"
                >
                  <span
                    className={`mt-2 size-2 shrink-0 rounded-full ${n.isRead ? 'bg-transparent' : 'bg-adire'}`}
                    aria-label={n.isRead ? undefined : 'Unread'}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={`block ${n.isRead ? '' : 'font-[560]'}`}>
                      {n.title}
                    </span>
                    <span
                      className={`text-sm text-muted ${openId === n._id ? 'whitespace-pre-line text-ink' : 'line-clamp-1'}`}
                    >
                      {n.message}
                    </span>
                    <span className="mt-1 block text-xs text-muted">
                      {n.senderRole === 'Manager' ? 'Team lead' : 'HR'},{' '}
                      {formatWhen(n.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Surface>
    </>
  );
};

// ---------------- Profile ----------------
const profileSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(120),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+\d\s()-]*$/, 'Use digits, spaces and + only'),
});

export const ProfilePage = () => {
  const qc = useQueryClient();
  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: async () => (await api.get<{ staff: Staff }>('/staff/profile')).staff,
  });
  const [editing, setEditing] = useState(false);
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
  });
  const save = useMutation({
    mutationFn: (v: z.infer<typeof profileSchema>) => api.put('/staff/update-profile', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['profile'] });
      qc.invalidateQueries({ queryKey: ['session'] });
      toast.success('Profile saved');
      setEditing(false);
    },
    onError: (e) => toast.error(e.message),
  });

  if (profile.isPending) return <Skeleton className="h-60 w-full" />;
  if (profile.isError)
    return <ErrorNote error={profile.error} onRetry={() => profile.refetch()} />;
  const s = profile.data;
  const dept =
    typeof s.department === 'object' && s.department ? s.department.name : 'Not assigned';
  const { errors } = form.formState;

  return (
    <>
      <PageHeader
        title="Profile"
        actions={
          !editing ? (
            <Button
              onClick={() => {
                form.reset({ name: s.name, phone: s.phone ?? '' });
                setEditing(true);
              }}
            >
              Edit details
            </Button>
          ) : null
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Surface aria-labelledby="details">
          <SurfaceHeader id="details" title="Your details" />
          <div className="flex items-center gap-4 px-5 pt-5">
            <Avatar name={s.name} size={56} />
            <div>
              <p className="text-lg font-bold">{s.name}</p>
              <p className="text-sm text-muted">{s.email}</p>
            </div>
          </div>
          {editing ? (
            <form
              className="flex flex-col gap-4 p-5"
              onSubmit={form.handleSubmit((v) => save.mutate(v))}
              noValidate
            >
              <Field label="Full name" error={errors.name?.message}>
                {(p) => <Input {...p} autoComplete="name" {...form.register('name')} />}
              </Field>
              <Field label="Phone" error={errors.phone?.message}>
                {(p) => (
                  <Input
                    {...p}
                    type="tel"
                    autoComplete="tel"
                    {...form.register('phone')}
                  />
                )}
              </Field>
              <div className="flex gap-2">
                <Button type="submit" variant="primary" loading={save.isPending}>
                  Save details
                </Button>
                <Button onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </form>
          ) : (
            <div className="p-5">
              <DetailList
                items={[
                  ['Phone', s.phone || 'Not added'],
                  ['Department', dept],
                  [
                    'Role',
                    s.role === 'siwes'
                      ? 'SIWES'
                      : sentence(s.role === 'manager' ? 'team lead' : s.role),
                  ],
                  ['Gender', s.gender ? sentence(s.gender) : 'Not recorded'],
                  ['Joined', formatDate(s.createdAt)],
                ]}
              />
            </div>
          )}
        </Surface>
        <div className="flex flex-col gap-6">
          <Surface aria-labelledby="employment">
            <SurfaceHeader id="employment" title="Employment" />
            <div className="p-5">
              <DetailList items={[['Monthly salary', formatNaira(s.salary)]]} />
              <p className="mt-3 text-sm text-muted">
                Email, department and salary are managed by HR.
              </p>
            </div>
          </Surface>
          <Surface aria-labelledby="security">
            <SurfaceHeader id="security" title="Sign-in" />
            <div className="flex flex-col items-start gap-3 p-5">
              <p className="text-sm text-muted">
                Changing your password signs you out on other devices.
              </p>
              <Button asChild>
                <Link to="/change-password">Change password</Link>
              </Button>
            </div>
          </Surface>
          {s.documents?.length ? (
            <Surface aria-labelledby="docs">
              <SurfaceHeader id="docs" title="Documents" />
              <ul className="divide-y divide-line">
                {s.documents.map((url, i) => (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 px-5 py-3 text-sm text-adire hover:underline"
                    >
                      <FileText className="size-4" aria-hidden />
                      Document {i + 1}
                    </a>
                  </li>
                ))}
              </ul>
            </Surface>
          ) : null}
        </div>
      </div>
    </>
  );
};
