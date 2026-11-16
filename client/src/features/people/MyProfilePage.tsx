import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input } from '@/components/ui/field';
import {
  Avatar,
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { DetailList, PageHeader } from '@/components/ui/page';
import { formatDate, formatWorkDate, sentence } from '@/lib/format';
import type { EmployeeProfile } from '@/lib/types';
import { deptName } from '@/features/admin/hooks';
import {
  EMPLOYMENT_TYPE_LABEL,
  FIELD_LABEL,
  managerName,
  STAGE_LABEL,
  useMyChangeRequests,
  useMyDocuments,
  useMyEvents,
  useMyProfile,
} from './hooks';
import { DocumentRow, HistoryList, ProfileDetails, StatutoryDetails } from './PersonPage';
import { ProfileDialog } from './ProfileDialog';
import { YourData } from './YourData';
import { MyIdCard } from './IdCard';
import { PhotoDialog } from './PhotoDialog';

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(120),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+\d\s()-]*$/, 'Use digits, spaces and + only'),
});
type ContactValues = z.infer<typeof contactSchema>;

const none = (label = 'Not recorded') => <span className="text-muted">{label}</span>;

/** Mask own numbers on screen until asked (phones get looked over). */
const maskOwn = (p: EmployeeProfile): EmployeeProfile => {
  const m = (v: string | null) => (v ? `•••• ${v.slice(-4)}` : v);
  return {
    ...p,
    bank: p.bank ? { ...p.bank, accountNumber: m(p.bank.accountNumber) } : null,
    pension: p.pension ? { ...p.pension, rsaPin: m(p.pension.rsaPin) } : null,
    taxId: m(p.taxId),
    nhfNumber: m(p.nhfNumber),
  };
};

export const MyProfilePage = () => {
  const qc = useQueryClient();
  const me = useMyProfile();
  const requests = useMyChangeRequests();
  const documents = useMyDocuments();
  const events = useMyEvents();
  const [editingContact, setEditingContact] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [showNumbers, setShowNumbers] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const form = useForm<ContactValues>({ resolver: zodResolver(contactSchema) });

  const save = useMutation({
    mutationFn: (v: ContactValues) => api.put('/staff/update-profile', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me'] });
      qc.invalidateQueries({ queryKey: ['session'] });
      toast.success('Details saved');
      setEditingContact(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`/people/me/change-requests/${id}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me', 'change-requests'] });
      toast.success('Request cancelled');
    },
    onError: (e) => toast.error(e.message),
  });

  if (me.isPending) return <Skeleton className="h-60 w-full" />;
  if (me.isError) return <ErrorNote error={me.error} onRetry={() => me.refetch()} />;
  const { employment: s, profile } = me.data;
  const pending = requests.data?.find((r) => r.status === 'pending');
  const lastDecided = requests.data?.find(
    (r) => r.status === 'approved' || r.status === 'rejected',
  );
  const { errors } = form.formState;

  return (
    <>
      <PageHeader title="Profile" />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <Surface aria-labelledby="you">
            <SurfaceHeader
              id="you"
              title="You"
              action={
                !editingContact ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      form.reset({ name: s.name, phone: s.phone ?? '' });
                      setEditingContact(true);
                    }}
                  >
                    Edit
                  </Button>
                ) : null
              }
            />
            <div className="flex items-center gap-4 px-5 pt-5">
              <button
                type="button"
                onClick={() => setPhotoOpen(true)}
                className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adire focus-visible:ring-offset-2"
                aria-label={s.photoVersion ? 'Change your photo' : 'Add a photo'}
              >
                <Avatar
                  name={s.name}
                  size={64}
                  photo={{ id: s._id, version: s.photoVersion }}
                />
                <span
                  aria-hidden
                  className="absolute -right-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full border-2 border-surface bg-adire text-on-adire"
                >
                  <Camera className="size-3" />
                </span>
              </button>
              <div className="min-w-0">
                <p className="text-lg font-bold">{s.name}</p>
                <p className="truncate text-sm text-muted">{s.email}</p>
                {s.staffNumber ? (
                  <p className="text-sm text-muted">Staff number {s.staffNumber}</p>
                ) : null}
              </div>
            </div>
            {editingContact ? (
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
                  <Button onClick={() => setEditingContact(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <div className="p-5">
                <DetailList items={[['Phone', s.phone || none('Not added')]]} />
              </div>
            )}
          </Surface>

          {/* [ID cards] */}
          <MyIdCard />

          <Surface aria-labelledby="personal">
            <SurfaceHeader
              id="personal"
              title="Personal details"
              action={
                !pending ? (
                  <Button size="sm" onClick={() => setRequesting(true)}>
                    Request a change
                  </Button>
                ) : null
              }
            >
              HR approves changes to these before they’re saved.
            </SurfaceHeader>
            {pending ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-late-soft/40 px-5 py-3 text-sm">
                <span>
                  <Badge tone="late">Waiting for HR</Badge>{' '}
                  {pending.fields.map((f) => FIELD_LABEL[f] ?? f).join(', ')}, sent{' '}
                  {formatDate(pending.createdAt)}.
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={cancel.isPending}
                  onClick={() => cancel.mutate(pending._id)}
                >
                  Cancel request
                </Button>
              </div>
            ) : lastDecided?.status === 'rejected' ? (
              <p className="border-b border-line px-5 py-3 text-sm">
                HR didn’t approve your last change
                {lastDecided.reviewNote ? `: “${lastDecided.reviewNote}”` : '.'}
              </p>
            ) : null}
            <div className="p-5">
              <ProfileDetails profile={profile} />
            </div>
          </Surface>

          <Surface aria-labelledby="statutory">
            <SurfaceHeader
              id="statutory"
              title="Salary account and IDs"
              action={
                profile.hasSensitive ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowNumbers((v) => !v)}
                  >
                    {showNumbers ? <EyeOff /> : <Eye />}
                    {showNumbers ? 'Hide numbers' : 'Show numbers'}
                  </Button>
                ) : null
              }
            >
              Stored encrypted. Only HR and finance can see them.
            </SurfaceHeader>
            <div className="p-5">
              <StatutoryDetails profile={showNumbers ? profile : maskOwn(profile)} />
            </div>
          </Surface>
        </div>

        <div className="flex flex-col gap-6">
          <Surface aria-labelledby="employment">
            <SurfaceHeader id="employment" title="Employment">
              Managed by HR.
            </SurfaceHeader>
            <div className="p-5">
              <DetailList
                items={[
                  ['Job title', s.jobTitle || none()],
                  ...(s.grade
                    ? ([['Grade', s.grade]] as Array<[string, ReactNode]>)
                    : []),
                  ['Department', deptName(s.department) ?? none('Not assigned')],
                  ['Reports to', managerName(s.manager) ?? none('Your team lead')],
                  ['Started', s.startDate ? formatWorkDate(s.startDate) : none()],
                  ...(s.employmentType
                    ? ([['Type', EMPLOYMENT_TYPE_LABEL[s.employmentType]]] as Array<
                        [string, ReactNode]
                      >)
                    : []),
                  ...(s.employmentStage && s.employmentStage !== 'confirmed'
                    ? ([
                        [
                          'Status',
                          s.employmentStage === 'probation' && s.probationEndDate
                            ? `${STAGE_LABEL.probation} until ${formatWorkDate(s.probationEndDate)}`
                            : STAGE_LABEL[s.employmentStage],
                        ],
                      ] as Array<[string, ReactNode]>)
                    : []),
                  ['Work location', s.workLocation || none()],
                  [
                    'App role',
                    s.role === 'siwes'
                      ? 'SIWES'
                      : sentence(s.role === 'manager' ? 'team lead' : s.role),
                  ],
                ]}
              />
              <p className="mt-3 text-sm text-muted">
                Your salary is on the{' '}
                <Link
                  to="/staff/payroll"
                  className="text-adire underline underline-offset-2"
                >
                  Pay
                </Link>{' '}
                page.
              </p>
            </div>
          </Surface>

          <Surface aria-labelledby="docs">
            <SurfaceHeader id="docs" title="Documents">
              Files HR has shared with you.
            </SurfaceHeader>
            {documents.isPending ? (
              <Skeleton className="m-5 h-16" />
            ) : documents.isError ? (
              <ErrorNote error={documents.error} onRetry={() => documents.refetch()} />
            ) : documents.data.length === 0 ? (
              <EmptyState title="Nothing shared yet">
                Your offer letter and contract appear here when HR adds them.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {documents.data.map((d) => (
                  <DocumentRow key={d._id} doc={d} />
                ))}
              </ul>
            )}
          </Surface>

          <Surface aria-labelledby="history">
            <SurfaceHeader id="history" title="Your history" />
            {events.isPending ? (
              <Skeleton className="m-5 h-16" />
            ) : events.isError ? (
              <ErrorNote error={events.error} onRetry={() => events.refetch()} />
            ) : (
              <HistoryList events={events.data} showNotes={false} />
            )}
          </Surface>

          <Surface aria-labelledby="security">
            <SurfaceHeader id="security" title="Sign-in" />
            <div className="flex flex-col items-start gap-3 p-5">
              <p className="text-sm text-muted">
                Changing your password signs you out on other devices.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to="/change-password">Change password</Link>
                </Button>
                <Button asChild variant="ghost">
                  <Link to="/security">Two-step sign-in</Link>
                </Button>
              </div>
            </div>
          </Surface>

          <YourData />
        </div>
      </div>
      <ProfileDialog
        mode="self"
        profile={profile}
        open={requesting}
        onOpenChange={setRequesting}
      />
      <PhotoDialog open={photoOpen} onOpenChange={setPhotoOpen} person={s} self />
    </>
  );
};
