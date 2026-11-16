import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Download, Eye, EyeOff, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, StatusBadge, type Tone } from '@/components/ui/badge';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import {
  Avatar,
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import {
  DetailList,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import {
  formatDate,
  formatNaira,
  formatWorkDate,
  lagosNow,
  sentence,
} from '@/lib/format';
import type {
  AdminRole,
  EmployeeDocument,
  EmployeeProfile,
  EmploymentEvent,
  Staff,
} from '@/lib/types';
import { ADMIN_ROLE_LABEL, deptName, ROLE_LABEL } from '@/features/admin/hooks';
import {
  DOCUMENT_CATEGORY_LABEL,
  EMPLOYMENT_TYPE_LABEL,
  EVENT_LABEL,
  EXIT_REASON_LABEL,
  FIELD_LABEL,
  formatBytes,
  managerName,
  openDocument,
  STAGE_LABEL,
  usePersonDocuments,
  usePersonEvents,
  usePersonProfile,
} from './hooks';
import { PersonForm } from './PersonForm';
import { ProfileDialog } from './ProfileDialog';
import { RecordChangeDialog } from './RecordChangeDialog';
import { PersonIdCard } from './IdCard';
import { PhotoDialog } from './PhotoDialog';
import { StructureCard } from '@/features/payroll/StructureCard';
import { HeldAssets } from '@/features/assets/AssetPages';

const none = (label = 'Not recorded') => <span className="text-muted">{label}</span>;

export const StageBadge = ({
  person,
}: {
  person: Pick<Staff, 'status' | 'employmentStage'>;
}) => {
  if (person.status === 'terminated')
    return <StatusBadge status="terminated" label="Left" />;
  if (person.employmentStage === 'probation')
    return <Badge tone="late">{STAGE_LABEL.probation}</Badge>;
  if (person.employmentStage === 'suspended')
    return <Badge tone="absent">{STAGE_LABEL.suspended}</Badge>;
  return null;
};

// ---------- history ----------

const describeValue = (field: string, value: unknown, label?: string): string => {
  if (label) return label;
  if (value == null || value === '') return 'none';
  if (field === 'salary') return formatNaira(Number(value));
  if (field === 'probationEndDate') return formatWorkDate(String(value));
  if (field === 'employmentStage')
    return STAGE_LABEL[value as keyof typeof STAGE_LABEL] ?? String(value);
  if (field === 'employmentType')
    return (
      EMPLOYMENT_TYPE_LABEL[value as keyof typeof EMPLOYMENT_TYPE_LABEL] ?? String(value)
    );
  if (field === 'status') return value === 'terminated' ? 'left' : 'active';
  return String(value);
};

export const HistoryList = ({
  events,
  showNotes,
}: {
  events: EmploymentEvent[];
  showNotes: boolean;
}) =>
  events.length === 0 ? (
    <EmptyState title="No changes recorded yet">
      Promotions, transfers and other changes appear here with the date they took effect.
    </EmptyState>
  ) : (
    <ol className="divide-y divide-line">
      {events.map((e) => (
        <li key={e._id} className="grid gap-1 px-5 py-4 sm:grid-cols-[9rem_1fr]">
          <p className="text-sm text-muted">{formatWorkDate(e.effectiveDate)}</p>
          <div className="flex flex-col gap-1">
            <p className="font-[560]">
              {EVENT_LABEL[e.type]}
              {e.exitReason ? (
                <span className="font-normal text-muted">
                  {' '}
                  ({EXIT_REASON_LABEL[e.exitReason].toLowerCase()})
                </span>
              ) : null}
            </p>
            {e.changes.length ? (
              <ul className="text-sm">
                {e.changes
                  .filter((c) => !(e.type === 'exited' && c.field === 'status'))
                  .map((c) => (
                    <li key={c.field}>
                      <span className="text-muted">
                        {FIELD_LABEL[c.field] ?? c.field}:{' '}
                      </span>
                      {e.type === 'hired' || c.from == null ? (
                        describeValue(c.field, c.to, c.toLabel)
                      ) : (
                        <>
                          {describeValue(c.field, c.from, c.fromLabel)} to{' '}
                          {describeValue(c.field, c.to, c.toLabel)}
                        </>
                      )}
                    </li>
                  ))}
              </ul>
            ) : null}
            {showNotes && e.note ? <p className="text-sm">“{e.note}”</p> : null}
            {showNotes && e.recordedBy?.name ? (
              <p className="text-xs text-muted">Recorded by {e.recordedBy.name}</p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );

// ---------- personal details ----------

export const ProfileDetails = ({ profile }: { profile: EmployeeProfile }) => {
  const kin = profile.nextOfKin;
  const address = [profile.address?.line, profile.address?.city, profile.address?.state]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="flex flex-col gap-6">
      <DetailList
        items={[
          [
            'Date of birth',
            profile.dateOfBirth ? formatWorkDate(profile.dateOfBirth) : none(),
          ],
          [
            'Marital status',
            profile.maritalStatus ? sentence(profile.maritalStatus) : none(),
          ],
          ['Nationality', profile.nationality || none()],
          ['State of origin', profile.stateOfOrigin || none()],
          ['Personal email', profile.personalEmail || none()],
          ['Home address', address || none()],
        ]}
      />
      <div className="flex flex-col gap-2">
        <h3 className="font-[560]">Emergency contacts</h3>
        {profile.emergencyContacts.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {profile.emergencyContacts.map((c, i) => (
              <li key={i}>
                {c.name}
                {c.relationship ? (
                  <span className="text-muted"> ({c.relationship})</span>
                ) : null}
                ,{' '}
                <a
                  href={`tel:${c.phone}`}
                  className="text-adire underline underline-offset-2"
                >
                  {c.phone}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">None added.</p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-[560]">Next of kin</h3>
        {kin ? (
          <p className="text-sm">
            {kin.name}
            {kin.relationship ? (
              <span className="text-muted"> ({kin.relationship})</span>
            ) : null}
            , {kin.phone}
            {kin.address ? <span className="block text-muted">{kin.address}</span> : null}
          </p>
        ) : (
          <p className="text-sm text-muted">Not added.</p>
        )}
      </div>
    </div>
  );
};

export const StatutoryDetails = ({ profile }: { profile: EmployeeProfile }) => (
  <DetailList
    items={[
      ['Bank', profile.bank?.bankName || none()],
      ['Account name', profile.bank?.accountName || none()],
      [
        'Account number',
        profile.bank?.accountNumber ? (
          <span className="tabular">{profile.bank.accountNumber}</span>
        ) : (
          none()
        ),
      ],
      ['Pension (PFA)', profile.pension?.pfa || none()],
      ['RSA PIN', profile.pension?.rsaPin || none()],
      ['Tax ID (TIN)', profile.taxId || none()],
      ['NHF number', profile.nhfNumber || none()],
    ]}
  />
);

const PersonalTab = ({ person }: { person: Staff }) => {
  const { data: session } = useSession();
  const [reveal, setReveal] = useState(false);
  const [editing, setEditing] = useState(false);
  const profile = usePersonProfile(person._id, reveal);
  // Hide revealed numbers again after a minute
  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => setReveal(false), 60_000);
    return () => clearTimeout(t);
  }, [reveal]);

  if (profile.isPending) return <Skeleton className="h-60 w-full" />;
  if (profile.isError)
    return <ErrorNote error={profile.error} onRetry={() => profile.refetch()} />;
  const p = profile.data;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <Surface aria-labelledby="personal">
        <SurfaceHeader
          id="personal"
          title="Personal details"
          action={
            can(session, 'staff:manage') ? (
              <Button size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null
          }
        >
          {p.updatedAt ? `Updated ${formatDate(p.updatedAt)}` : 'Nothing recorded yet'}
        </SurfaceHeader>
        <div className="p-5">
          <ProfileDetails profile={p} />
        </div>
      </Surface>
      <Surface aria-labelledby="statutory">
        <SurfaceHeader
          id="statutory"
          title="Salary account and IDs"
          action={
            p.hasSensitive && can(session, 'staff:sensitive') ? (
              <Button size="sm" variant="ghost" onClick={() => setReveal((r) => !r)}>
                {reveal ? <EyeOff /> : <Eye />}
                {reveal ? 'Hide numbers' : 'Show numbers'}
              </Button>
            ) : null
          }
        >
          {reveal
            ? 'Shown for one minute. Viewing is recorded in the audit log.'
            : 'Numbers are stored encrypted.'}
        </SurfaceHeader>
        <div className="p-5">
          <StatutoryDetails profile={p} />
        </div>
      </Surface>
      <ProfileDialog
        mode="hr"
        staffId={person._id}
        profile={p}
        open={editing}
        onOpenChange={setEditing}
      />
    </div>
  );
};

// ---------- documents ----------

const expiryTone = (iso: string | null): { tone: Tone; label: string } | null => {
  if (!iso) return null;
  const key = iso.slice(0, 10);
  const today = lagosNow().dateKey;
  const soon = lagosNow(Date.now() + 30 * 86_400_000).dateKey;
  if (key < today) return { tone: 'absent', label: `Expired ${formatWorkDate(iso)}` };
  if (key <= soon) return { tone: 'late', label: `Expires ${formatWorkDate(iso)}` };
  return { tone: 'neutral', label: `Expires ${formatWorkDate(iso)}` };
};

export const DocumentRow = ({
  doc,
  actions,
}: {
  doc: EmployeeDocument;
  actions?: ReactNode;
}) => {
  const expiry = expiryTone(doc.expiresAt);
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-[560]">{doc.title}</p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {DOCUMENT_CATEGORY_LABEL[doc.category]}
          {doc.bytes ? <span>{formatBytes(doc.bytes)}</span> : null}
          <span>Added {formatDate(doc.createdAt)}</span>
          {expiry ? <Badge tone={expiry.tone}>{expiry.label}</Badge> : null}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {actions}
        <Button
          size="sm"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await openDocument(doc._id);
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download />
          Download
        </Button>
      </div>
    </li>
  );
};

const UploadDialog = ({
  staffId,
  open,
  onOpenChange,
}: {
  staffId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState('offer_letter');
  const [title, setTitle] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setCategory('offer_letter');
      setTitle('');
      setExpiresAt('');
      setShared(false);
      setError(null);
    }
  }, [open]);

  const upload = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      body.append('category', category);
      body.append('title', title.trim());
      body.append('expiresAt', expiresAt);
      body.append('visibleToEmployee', String(shared));
      return api.post(`/people/${staffId}/documents`, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'people', staffId, 'documents'] });
      qc.invalidateQueries({ queryKey: ['admin', 'people', 'alerts'] });
      toast.success('Document added');
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return setError('Choose a file');
    if (file.size > 5 * 1024 * 1024) return setError('The file is larger than 5 MB');
    if (!title.trim()) return setError('Give the document a name');
    setError(null);
    upload.mutate(file);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add a document"
        description="PDF, Word or an image, up to 5 MB. Files are stored privately."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="upload-form"
            loading={upload.isPending}
          >
            Upload document
          </Button>
        }
      >
        <form
          id="upload-form"
          className="flex flex-col gap-4"
          onSubmit={submit}
          noValidate
        >
          <Field label="File" error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                ref={fileRef}
                type="file"
                accept=".pdf,.doc,.docx,image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
                }}
              />
            )}
          </Field>
          <Field label="Name">
            {(p) => (
              <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type">
              {(p) => (
                <Select
                  {...p}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {Object.entries(DOCUMENT_CATEGORY_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Expires" hint="For IDs, permits and certificates.">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              )}
            </Field>
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-adire"
              checked={shared}
              onChange={(e) => setShared(e.target.checked)}
            />
            <span>
              <span className="font-[560]">Share with the employee</span>
              <span className="block text-muted">
                They can download it from their profile. Otherwise only HR can.
              </span>
            </span>
          </label>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const DocumentsTab = ({ person }: { person: Staff }) => {
  const qc = useQueryClient();
  const docs = usePersonDocuments(person._id);
  const [uploading, setUploading] = useState(false);
  const [archiving, setArchiving] = useState<EmployeeDocument | null>(null);
  const refresh = () =>
    qc.invalidateQueries({ queryKey: ['admin', 'people', person._id, 'documents'] });
  const share = useMutation({
    mutationFn: (d: EmployeeDocument) =>
      api.patch(`/people/documents/${d._id}`, {
        visibleToEmployee: !d.visibleToEmployee,
      }),
    onSuccess: (_r, d) => {
      refresh();
      toast.success(d.visibleToEmployee ? 'Now HR only' : `Shared with ${person.name}`);
    },
    onError: (e) => toast.error(e.message),
  });
  const archive = useMutation({
    mutationFn: (d: EmployeeDocument) => api.post(`/people/documents/${d._id}/archive`),
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: ['admin', 'people', 'alerts'] });
      setArchiving(null);
      toast.success('Document archived');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Surface aria-labelledby="documents">
      <SurfaceHeader
        id="documents"
        title="Documents"
        action={
          <Button size="sm" variant="primary" onClick={() => setUploading(true)}>
            <Upload />
            Add document
          </Button>
        }
      >
        Offer letters, contracts, IDs and certificates. Archived files are kept.
      </SurfaceHeader>
      {docs.isPending ? (
        <Skeleton className="m-5 h-24" />
      ) : docs.isError ? (
        <ErrorNote error={docs.error} onRetry={() => docs.refetch()} />
      ) : docs.data.length === 0 ? (
        <EmptyState title="No documents yet">
          Add their offer letter or ID to start the file.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {docs.data.map((d) => (
            <DocumentRow
              key={d._id}
              doc={d}
              actions={
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={share.isPending && share.variables?._id === d._id}
                    onClick={() => share.mutate(d)}
                  >
                    {d.visibleToEmployee ? 'Shared: make HR only' : 'HR only: share'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setArchiving(d)}>
                    Archive
                  </Button>
                </>
              }
            />
          ))}
        </ul>
      )}
      <UploadDialog staffId={person._id} open={uploading} onOpenChange={setUploading} />
      <ConfirmDialog
        open={Boolean(archiving)}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive “${archiving?.title}”?`}
        description="It leaves this list and the employee can no longer download it. The file is kept."
        confirmLabel="Archive document"
        loading={archive.isPending}
        onConfirm={() => archiving && archive.mutate(archiving)}
      />
    </Surface>
  );
};

// ---------- overview ----------

const AdminAccess = ({ person }: { person: Staff }) => {
  const qc = useQueryClient();
  const [role, setRole] = useState<AdminRole | ''>(person.adminRole ?? '');
  useEffect(() => setRole(person.adminRole ?? ''), [person.adminRole]);
  const access = useMutation({
    mutationFn: () =>
      api.patch(`/admin/staff/${person._id}/admin-role`, { adminRole: role || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      toast.success(
        role ? `Admin access set to ${ADMIN_ROLE_LABEL[role]}` : 'Admin access removed',
      );
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Surface aria-labelledby="access">
      <SurfaceHeader id="access" title="Admin access">
        HR manages people, leave and settings. Finance runs payroll and can see bank
        details. Super admins can do everything, including granting access.
      </SurfaceHeader>
      <div className="flex flex-wrap items-end gap-2 p-5">
        <Field label="Access level" className="min-w-52 flex-1">
          {(p) => (
            <Select
              {...p}
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRole | '')}
            >
              <option value="">None (staff only)</option>
              <option value="hr_admin">HR</option>
              <option value="finance">Finance</option>
              <option value="super_admin">Super admin</option>
            </Select>
          )}
        </Field>
        <Button
          disabled={role === (person.adminRole ?? '')}
          loading={access.isPending}
          onClick={() => access.mutate()}
        >
          Save access
        </Button>
      </div>
    </Surface>
  );
};

/** Lost phone: a super admin turns their two-step sign-in off [Phase 4]. */
const TwoFactorRow = ({ person, canReset }: { person: Staff; canReset: boolean }) => {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const reset = useMutation({
    mutationFn: () => api.post(`/admin/staff/${person._id}/2fa/reset`),
    onSuccess: () => {
      setConfirm(false);
      qc.invalidateQueries({ queryKey: ['admin', 'staff', person._id] });
      toast.success('Two-step sign-in turned off. They can set it up again.');
    },
    onError: (e) => toast.error(e.message),
  });
  if (!person.twoFactorEnabled) return <>Off</>;
  return (
    <span className="flex flex-wrap items-center gap-3">
      On
      {canReset ? (
        <>
          <Button size="sm" onClick={() => setConfirm(true)}>
            Reset
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title={`Reset two-step sign-in for ${person.name}?`}
            description="Use this when they’ve lost their phone. They’ll sign in with their password alone until they set it up again."
            confirmLabel="Reset two-step sign-in"
            danger
            loading={reset.isPending}
            onConfirm={() => reset.mutate()}
          />
        </>
      ) : null}
    </span>
  );
};

const OverviewTab = ({ person }: { person: Staff }) => {
  const { data: session } = useSession();
  const showSalary = can(session, 'payroll:read') || can(session, 'staff:manage');
  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <Surface aria-labelledby="employment">
        <SurfaceHeader id="employment" title="Employment" />
        <div className="p-5">
          <DetailList
            items={[
              ['Job title', person.jobTitle || none()],
              ['Grade', person.grade || none()],
              ['Department', deptName(person.department) ?? none('Not assigned')],
              ['Reports to', managerName(person.manager) ?? none('Department team lead')],
              [
                'Employment type',
                person.employmentType
                  ? EMPLOYMENT_TYPE_LABEL[person.employmentType]
                  : none(),
              ],
              ['Started', person.startDate ? formatWorkDate(person.startDate) : none()],
              ...(person.employmentStage === 'probation'
                ? ([
                    [
                      'Probation ends',
                      person.probationEndDate
                        ? formatWorkDate(person.probationEndDate)
                        : none(),
                    ],
                  ] as Array<[string, ReactNode]>)
                : []),
              ['Work location', person.workLocation || none()],
              ...(showSalary
                ? ([['Monthly salary', formatNaira(person.salary)]] as Array<
                    [string, ReactNode]
                  >)
                : []),
            ]}
          />
        </div>
      </Surface>
      <div className="flex flex-col gap-6">
        <Surface aria-labelledby="account">
          <SurfaceHeader id="account" title="Account" />
          <div className="p-5">
            <DetailList
              items={[
                ['Work email', person.email],
                ['Phone', person.phone || none('Not added')],
                ['App role', ROLE_LABEL[person.role] ?? person.role],
                ['Gender', person.gender ? sentence(person.gender) : none()],
                ['Account created', formatDate(person.createdAt)],
                [
                  'Two-step sign-in',
                  <TwoFactorRow
                    key="2fa"
                    person={person}
                    canReset={can(session, 'roles:manage')}
                  />,
                ],
              ]}
            />
          </div>
        </Surface>
        {can(session, 'payroll:read') || can(session, 'staff:manage') ? (
          <StructureCard
            staffId={person._id}
            canEdit={can(session, 'payroll:manage') || can(session, 'staff:manage')}
          />
        ) : null}
        {can(session, 'roles:manage') && person.status !== 'terminated' ? (
          <AdminAccess person={person} />
        ) : null}
      </div>
    </div>
  );
};

// ---------- page ----------

export const PersonPage = () => {
  const { id = '' } = useParams();
  const { data: session } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const person = useQuery({
    queryKey: ['admin', 'staff', id],
    queryFn: () => api.get<Staff>(`/admin/get-staff/${id}`),
  });
  const events = usePersonEvents(id);
  const manage = can(session, 'staff:manage');

  const back = (
    <Link
      to="/admin/staff"
      className="mb-1 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
    >
      <ChevronLeft className="size-4" aria-hidden />
      People
    </Link>
  );

  if (person.isPending) return <Skeleton className="h-60 w-full" />;
  if (person.isError)
    return (
      <>
        <PageHeader title="Person" back={back} />
        <ErrorNote error={person.error} onRetry={() => person.refetch()} />
      </>
    );
  const s = person.data;
  const subtitle = [s.jobTitle, deptName(s.department)].filter(Boolean).join(', ');

  return (
    <>
      <PageHeader
        back={back}
        title={s.name}
        media={
          manage && s.status !== 'terminated' ? (
            <button
              type="button"
              onClick={() => setPhotoOpen(true)}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adire focus-visible:ring-offset-2"
              aria-label={
                s.photoVersion ? `Change ${s.name}’s photo` : `Add a photo of ${s.name}`
              }
            >
              <Avatar
                name={s.name}
                size={56}
                photo={{ id: s._id, version: s.photoVersion }}
              />
            </button>
          ) : (
            <Avatar
              name={s.name}
              size={56}
              photo={{ id: s._id, version: s.photoVersion }}
            />
          )
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            {s.staffNumber ? (
              <span className="font-[560] text-ink">{s.staffNumber}</span>
            ) : null}
            {subtitle || s.email}
            <StageBadge person={s} />
            {s.adminRole ? (
              <Badge tone="adire">{ADMIN_ROLE_LABEL[s.adminRole]}</Badge>
            ) : null}
          </span>
        }
        actions={
          manage ? (
            <>
              <Button onClick={() => setEditing(true)}>Edit details</Button>
              <Button variant="primary" onClick={() => setRecording(true)}>
                Record a change
              </Button>
            </>
          ) : null
        }
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = new URLSearchParams(params);
          if (v === 'overview') next.delete('tab');
          else next.set('tab', v);
          setParams(next, { replace: true });
        }}
      >
        <TabsList>
          <Tab value="overview">Overview</Tab>
          <Tab value="personal">Personal</Tab>
          {can(session, 'documents:manage') ? (
            <Tab value="documents">Documents</Tab>
          ) : null}
          <Tab value="history">History</Tab>
          <Tab value="id-card">ID card</Tab>
        </TabsList>
        <TabsContent value="overview">
          <div className="flex flex-col gap-6">
            <OverviewTab person={s} />
            {/* [3.8] */}
            <HeldAssets staffId={s._id} />
          </div>
        </TabsContent>
        <TabsContent value="personal">
          <PersonalTab person={s} />
        </TabsContent>
        {can(session, 'documents:manage') ? (
          <TabsContent value="documents">
            <DocumentsTab person={s} />
          </TabsContent>
        ) : null}
        <TabsContent value="history">
          <Surface aria-labelledby="history">
            <SurfaceHeader id="history" title="Employment history" />
            {events.isPending ? (
              <Skeleton className="m-5 h-24" />
            ) : events.isError ? (
              <ErrorNote error={events.error} onRetry={() => events.refetch()} />
            ) : (
              <HistoryList events={events.data} showNotes />
            )}
          </Surface>
        </TabsContent>
        {/* [ID cards] */}
        <TabsContent value="id-card">
          <PersonIdCard
            personId={s._id}
            canManage={manage}
            onAddPhoto={() => setPhotoOpen(true)}
          />
        </TabsContent>
      </Tabs>
      <PhotoDialog open={photoOpen} onOpenChange={setPhotoOpen} person={s} />
      <PersonForm person={s} open={editing} onOpenChange={setEditing} />
      <RecordChangeDialog person={s} open={recording} onOpenChange={setRecording} />
    </>
  );
};
