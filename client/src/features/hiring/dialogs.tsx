import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { useSession } from '@/features/auth/session';
import {
  TYPE_LABEL,
  idOf,
  useChecklistTemplates,
  useHiringMutation,
  usePeopleAndDepartments,
  type EmploymentType,
  type Offer,
  type Requisition,
} from './hooks';

const Footer = ({
  label,
  disabled,
  loading,
  onClick,
  extra,
}: {
  label: string;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
  extra?: ReactNode;
}) => (
  <>
    <DialogClose asChild>
      <Button>Cancel</Button>
    </DialogClose>
    {extra}
    <Button variant="primary" disabled={disabled} loading={loading} onClick={onClick}>
      {label}
    </Button>
  </>
);

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[,\s]/g, '')));

// ======================= requisition =======================

export const RequisitionDialog = ({
  open,
  onOpenChange,
  requisition,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  requisition?: Requisition | null;
}) => {
  const { people, departments } = usePeopleAndDepartments();
  const session = useSession();
  const navigate = useNavigate();
  const mine = session.data?.user.department;
  const myDept = typeof mine === 'object' && mine ? mine._id : (mine ?? '');
  const approved = requisition && !['draft', 'rejected'].includes(requisition.status);
  const initial = () => ({
    title: requisition?.title ?? '',
    department: requisition ? idOf(requisition.department) : myDept,
    hiringManager: requisition ? idOf(requisition.hiringManager) : '',
    headcount: String(requisition?.headcount ?? 1),
    employmentType: (requisition?.employmentType ?? 'full_time') as EmploymentType,
    grade: requisition?.grade ?? '',
    salaryMin: requisition?.salaryMin != null ? String(requisition.salaryMin) : '',
    salaryMax: requisition?.salaryMax != null ? String(requisition.salaryMax) : '',
    location: requisition?.location ?? '',
    reason: requisition?.reason ?? ('new_role' as const),
    justification: requisition?.justification ?? '',
    description: requisition?.description ?? '',
    requirements: requisition?.requirements ?? '',
  });
  const [f, setF] = useState(initial);
  const [seeded, setSeeded] = useState<string | null>(null);
  const key = requisition?._id ?? 'new';
  if (open && seeded !== key) {
    setSeeded(key);
    setF(initial());
  }
  if (!open && seeded) setSeeded(null);

  const body = () => ({
    ...f,
    headcount: Number(f.headcount) || 1,
    hiringManager: f.hiringManager || null,
    salaryMin: num(f.salaryMin),
    salaryMax: num(f.salaryMax),
  });
  const save = useHiringMutation(
    async (submit: boolean) =>
      requisition
        ? api.put<{ requisition: Requisition }>(
            `/recruitment/requisitions/${requisition._id}`,
            body(),
          )
        : api.post<{ requisition: Requisition }>('/recruitment/requisitions', {
            ...body(),
            submit,
          }),
    (submit) =>
      requisition ? 'Saved' : submit ? 'Sent for approval' : 'Saved as a draft',
    (r) => {
      onOpenChange(false);
      if (!requisition) navigate(`/hiring/jobs/${r.requisition._id}`);
    },
  );
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const badRange =
    f.salaryMin && f.salaryMax && Number(num(f.salaryMax)) < Number(num(f.salaryMin));
  const ready = f.title.trim() && f.department && !badRange;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={requisition ? 'Edit job' : 'Request to hire'}
        description={
          approved
            ? 'The budget and headcount were approved and can’t change. You can edit the posting.'
            : 'An approver (finance or the super admin) checks the budget before HR posts it.'
        }
        className="sm:w-[min(44rem,calc(100vw-2rem))]"
        footer={
          requisition ? (
            <Footer
              label="Save"
              disabled={!ready}
              loading={save.isPending}
              onClick={() => save.mutate(false)}
            />
          ) : (
            <Footer
              label="Send for approval"
              disabled={!ready}
              loading={save.isPending && save.variables === true}
              onClick={() => save.mutate(true)}
              extra={
                <Button
                  disabled={!ready}
                  loading={save.isPending && save.variables === false}
                  onClick={() => save.mutate(false)}
                >
                  Save draft
                </Button>
              }
            />
          )
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="Job title">
              {(p) => (
                <Input
                  {...p}
                  value={f.title}
                  onChange={(e) => set({ title: e.target.value })}
                />
              )}
            </Field>
            <Field label="How many">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  max={50}
                  disabled={Boolean(approved)}
                  value={f.headcount}
                  onChange={(e) => set({ headcount: e.target.value })}
                />
              )}
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Department">
              {(p) => (
                <Select
                  {...p}
                  disabled={Boolean(approved)}
                  value={f.department}
                  onChange={(e) => set({ department: e.target.value })}
                >
                  <option value="">Choose a department</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Hiring manager">
              {(p) => (
                <Select
                  {...p}
                  value={f.hiringManager}
                  onChange={(e) => set({ hiringManager: e.target.value })}
                >
                  <option value="">{requisition ? 'None' : 'Me'}</option>
                  {people.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Type">
              {(p) => (
                <Select
                  {...p}
                  disabled={Boolean(approved)}
                  value={f.employmentType}
                  onChange={(e) =>
                    set({ employmentType: e.target.value as EmploymentType })
                  }
                >
                  {Object.entries(TYPE_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Why">
              {(p) => (
                <Select
                  {...p}
                  disabled={Boolean(approved)}
                  value={f.reason}
                  onChange={(e) =>
                    set({ reason: e.target.value as 'new_role' | 'replacement' })
                  }
                >
                  <option value="new_role">A new role</option>
                  <option value="replacement">Replacing someone</option>
                </Select>
              )}
            </Field>
            <Field
              label="Monthly salary from (₦)"
              error={badRange ? 'Check the range' : undefined}
            >
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  disabled={Boolean(approved)}
                  value={f.salaryMin}
                  onChange={(e) => set({ salaryMin: e.target.value })}
                />
              )}
            </Field>
            <Field label="Monthly salary to (₦)">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  disabled={Boolean(approved)}
                  value={f.salaryMax}
                  onChange={(e) => set({ salaryMax: e.target.value })}
                />
              )}
            </Field>
            <Field label="Grade (optional)">
              {(p) => (
                <Input
                  {...p}
                  disabled={Boolean(approved)}
                  value={f.grade}
                  onChange={(e) => set({ grade: e.target.value })}
                />
              )}
            </Field>
            <Field label="Location">
              {(p) => (
                <Input
                  {...p}
                  value={f.location}
                  placeholder="Lagos office"
                  onChange={(e) => set({ location: e.target.value })}
                />
              )}
            </Field>
          </div>
          {!approved ? (
            <Field label="Why we need this role" hint="Only approvers and HR see this.">
              {(p) => (
                <Textarea
                  {...p}
                  rows={2}
                  value={f.justification}
                  onChange={(e) => set({ justification: e.target.value })}
                />
              )}
            </Field>
          ) : null}
          <Field label="About the job" hint="Shown on the posting.">
            {(p) => (
              <Textarea
                {...p}
                rows={5}
                value={f.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            )}
          </Field>
          <Field label="What we’re looking for">
            {(p) => (
              <Textarea
                {...p}
                rows={4}
                value={f.requirements}
                onChange={(e) => set({ requirements: e.target.value })}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= candidate / referral =======================

export const CandidateDialog = ({
  open,
  onOpenChange,
  requisitionId,
  jobTitle,
  referral,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  requisitionId: string;
  jobTitle: string;
  referral?: boolean;
}) => {
  const [f, setF] = useState({
    name: '',
    email: '',
    phone: '',
    profileUrl: '',
    coverNote: '',
    source: 'direct',
  });
  const [cv, setCv] = useState<File | null>(null);
  const save = useHiringMutation(
    () => {
      const body = new FormData();
      for (const [k, v] of Object.entries(f))
        if (v && !(referral && k === 'source')) body.append(k, v);
      if (cv) body.append('cv', cv);
      return api.post(`/recruitment/requisitions/${requisitionId}/candidates`, body);
    },
    referral ? 'Thanks, HR has your referral' : 'Candidate added',
    () => {
      setF({
        name: '',
        email: '',
        phone: '',
        profileUrl: '',
        coverNote: '',
        source: 'direct',
      });
      setCv(null);
      onOpenChange(false);
    },
  );
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={
          referral ? `Refer someone for ${jobTitle}` : `Add a candidate for ${jobTitle}`
        }
        description={
          referral ? 'HR takes it from here and will contact them.' : undefined
        }
        footer={
          <Footer
            label={referral ? 'Send referral' : 'Add candidate'}
            disabled={!f.name.trim() || !/\S+@\S+\.\S+/.test(f.email)}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Full name">
            {(p) => (
              <Input
                {...p}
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
                  type="email"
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
          {!referral ? (
            <Field label="Source">
              {(p) => (
                <Select
                  {...p}
                  value={f.source}
                  onChange={(e) => set({ source: e.target.value })}
                >
                  <option value="direct">Found by HR</option>
                  <option value="agency">Agency</option>
                  <option value="referral">Referral</option>
                  <option value="internal">Internal move</option>
                </Select>
              )}
            </Field>
          ) : null}
          <Field label={referral ? 'Why they’d be good (optional)' : 'Notes (optional)'}>
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={f.coverNote}
                onChange={(e) => set({ coverNote: e.target.value })}
              />
            )}
          </Field>
          <Field label="CV (optional)" hint="PDF or Word, up to 5 MB.">
            {(p) => (
              <Input
                {...p}
                type="file"
                accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => setCv(e.target.files?.[0] ?? null)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= interview =======================

/** datetime-local value (Lagos) → ISO with +01:00 */
const lagosIso = (local: string) => (local ? `${local}:00+01:00` : '');

export const InterviewDialog = ({
  open,
  onOpenChange,
  applicationId,
  candidateName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  applicationId: string;
  candidateName: string;
}) => {
  const { people } = usePeopleAndDepartments();
  const [f, setF] = useState({
    title: 'Interview',
    when: '',
    durationMinutes: '45',
    mode: 'in_person' as 'in_person' | 'video' | 'phone',
    location: '',
    interviewers: [] as string[],
  });
  const [pick, setPick] = useState('');
  const save = useHiringMutation(
    () =>
      api.post(`/recruitment/applications/${applicationId}/interviews`, {
        title: f.title,
        scheduledAt: lagosIso(f.when),
        durationMinutes: Number(f.durationMinutes) || 45,
        mode: f.mode,
        location: f.location || null,
        interviewers: f.interviewers,
      }),
    'Interview scheduled. Everyone gets an email.',
    () => onOpenChange(false),
  );
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const add = () => {
    if (pick && !f.interviewers.includes(pick))
      set({ interviewers: [...f.interviewers, pick] });
    setPick('');
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Schedule an interview with ${candidateName}`}
        description="Times are Lagos time."
        footer={
          <Footer
            label="Schedule"
            disabled={!f.when || !f.interviewers.length}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                value={f.title}
                placeholder="First interview"
                onChange={(e) => set({ title: e.target.value })}
              />
            )}
          </Field>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="When">
              {(p) => (
                <Input
                  {...p}
                  type="datetime-local"
                  value={f.when}
                  onChange={(e) => set({ when: e.target.value })}
                />
              )}
            </Field>
            <Field label="Minutes">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={10}
                  max={480}
                  step={5}
                  value={f.durationMinutes}
                  onChange={(e) => set({ durationMinutes: e.target.value })}
                />
              )}
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="How">
              {(p) => (
                <Select
                  {...p}
                  value={f.mode}
                  onChange={(e) => set({ mode: e.target.value as typeof f.mode })}
                >
                  <option value="in_person">In person</option>
                  <option value="video">Video call</option>
                  <option value="phone">Phone</option>
                </Select>
              )}
            </Field>
            <Field
              label={
                f.mode === 'video'
                  ? 'Meeting link'
                  : f.mode === 'phone'
                    ? 'Who calls whom'
                    : 'Room or address'
              }
            >
              {(p) => (
                <Input
                  {...p}
                  value={f.location}
                  onChange={(e) => set({ location: e.target.value })}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-end gap-2">
              <Field label="Interviewers" className="flex-1">
                {(p) => (
                  <Select {...p} value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">Choose someone</option>
                    {people
                      .filter((s) => !f.interviewers.includes(s._id))
                      .map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
              <Button disabled={!pick} onClick={add}>
                Add
              </Button>
            </div>
            {f.interviewers.length ? (
              <ul className="flex flex-wrap gap-2">
                {f.interviewers.map((id) => (
                  <li
                    key={id}
                    className="flex items-center gap-1 rounded-full bg-ink/[0.06] py-1 pl-3 pr-1 text-sm"
                  >
                    {people.find((p) => p._id === id)?.name}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${people.find((p) => p._id === id)?.name}`}
                      onClick={() =>
                        set({ interviewers: f.interviewers.filter((x) => x !== id) })
                      }
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= offer =======================

export const OfferDialog = ({
  open,
  onOpenChange,
  applicationId,
  requisition,
  offer,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  applicationId: string;
  requisition: Requisition;
  offer?: Offer | null;
}) => {
  const { people, departments } = usePeopleAndDepartments();
  const initial = () => ({
    jobTitle: offer?.jobTitle ?? requisition.title,
    department: offer?.department ?? idOf(requisition.department),
    grade: offer?.grade ?? requisition.grade ?? '',
    employmentType: (offer?.employmentType ??
      requisition.employmentType) as EmploymentType,
    salary: String(offer?.salary ?? requisition.salaryMin ?? ''),
    startDate: offer?.startDate?.slice(0, 10) ?? '',
    probationMonths: String(offer?.probationMonths ?? 6),
    manager: offer ? idOf(offer.manager) : idOf(requisition.hiringManager),
    location: offer?.location ?? requisition.location ?? '',
    expiresAt: offer?.expiresAt?.slice(0, 10) ?? '',
    terms: offer?.terms ?? '',
  });
  const [f, setF] = useState(initial);
  const [seeded, setSeeded] = useState<string | null>(null);
  const key = offer?._id ?? 'new';
  if (open && seeded !== key) {
    setSeeded(key);
    setF(initial());
  }
  if (!open && seeded) setSeeded(null);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const salary = Number(num(f.salary));
  const outside =
    salary &&
    ((requisition.salaryMax != null && salary > requisition.salaryMax) ||
      (requisition.salaryMin != null && salary < requisition.salaryMin));
  const save = useHiringMutation(
    () => {
      const body = {
        ...f,
        salary,
        probationMonths: Number(f.probationMonths) || 0,
        manager: f.manager || null,
        expiresAt: f.expiresAt || null,
        grade: f.grade || null,
      };
      return offer
        ? api.put(`/recruitment/offers/${offer._id}`, body)
        : api.post(`/recruitment/applications/${applicationId}/offers`, body);
    },
    offer ? 'Offer saved' : 'Offer drafted. Check the letter, then send it.',
    () => onOpenChange(false),
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={offer ? 'Edit offer' : 'Make an offer'}
        description="Saved as a draft. Nothing is sent until you send it."
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <Footer
            label={offer ? 'Save offer' : 'Draft offer'}
            disabled={!f.jobTitle.trim() || !f.department || !salary || !f.startDate}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          />
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Job title" className="sm:col-span-2">
            {(p) => (
              <Input
                {...p}
                value={f.jobTitle}
                onChange={(e) => set({ jobTitle: e.target.value })}
              />
            )}
          </Field>
          <Field label="Department">
            {(p) => (
              <Select
                {...p}
                value={f.department}
                onChange={(e) => set({ department: e.target.value })}
              >
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Type">
            {(p) => (
              <Select
                {...p}
                value={f.employmentType}
                onChange={(e) =>
                  set({ employmentType: e.target.value as EmploymentType })
                }
              >
                {Object.entries(TYPE_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Monthly gross salary (₦)"
            hint={outside ? 'Outside the approved range.' : undefined}
          >
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={f.salary}
                onChange={(e) => set({ salary: e.target.value })}
              />
            )}
          </Field>
          <Field label="Grade (optional)">
            {(p) => (
              <Input
                {...p}
                value={f.grade}
                onChange={(e) => set({ grade: e.target.value })}
              />
            )}
          </Field>
          <Field label="Start date">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={f.startDate}
                onChange={(e) => set({ startDate: e.target.value })}
              />
            )}
          </Field>
          <Field label="Probation (months)">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                max={12}
                value={f.probationMonths}
                onChange={(e) => set({ probationMonths: e.target.value })}
              />
            )}
          </Field>
          <Field label="Reports to">
            {(p) => (
              <Select
                {...p}
                value={f.manager}
                onChange={(e) => set({ manager: e.target.value })}
              >
                <option value="">Their department’s team lead</option>
                {people.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Reply by (optional)">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={f.expiresAt}
                onChange={(e) => set({ expiresAt: e.target.value })}
              />
            )}
          </Field>
          <Field label="Place of work" className="sm:col-span-2">
            {(p) => (
              <Input
                {...p}
                value={f.location}
                onChange={(e) => set({ location: e.target.value })}
              />
            )}
          </Field>
          <Field label="Extra terms for the letter (optional)" className="sm:col-span-2">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={f.terms}
                onChange={(e) => set({ terms: e.target.value })}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const HireDialog = ({
  open,
  onOpenChange,
  offer,
  candidateName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  offer: Offer;
  candidateName: string;
}) => {
  const { people } = usePeopleAndDepartments();
  const templates = useChecklistTemplates(open);
  const navigate = useNavigate();
  const [buddy, setBuddy] = useState('');
  const [template, setTemplate] = useState('');
  const onboarding = templates.data?.filter((t) => t.kind === 'onboarding') ?? [];
  const hire = useHiringMutation(
    () =>
      api.post<{ staff: { _id: string }; checklist: string }>(
        `/recruitment/offers/${offer._id}/hire`,
        {
          buddy: buddy || null,
          template: template || null,
        },
      ),
    `${candidateName} is now on the team. They’ve been emailed a link to set their password.`,
    (r) => {
      onOpenChange(false);
      navigate(`/checklists/${r.checklist}`);
    },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Hire ${candidateName}`}
        description="This creates their staff account from the offer, adds them to the department and starts their onboarding checklist. They get an email to set their own password."
        footer={
          <Footer
            label="Hire and start onboarding"
            loading={hire.isPending}
            onClick={() => hire.mutate(undefined)}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Buddy (optional)" hint="A colleague who helps them settle in.">
            {(p) => (
              <Select {...p} value={buddy} onChange={(e) => setBuddy(e.target.value)}>
                <option value="">No buddy</option>
                {people.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {onboarding.length > 1 ? (
            <Field label="Checklist">
              {(p) => (
                <Select
                  {...p}
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                >
                  {onboarding.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= offboarding =======================

export const StartOffboardingDialog = ({
  open,
  onOpenChange,
  staffId,
  staffName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  staffId?: string;
  staffName?: string;
}) => {
  const { people } = usePeopleAndDepartments();
  const navigate = useNavigate();
  const [f, setF] = useState({ staff: staffId ?? '', date: '', reason: 'resignation' });
  const start = useHiringMutation(
    () =>
      api.post<{ checklist: { _id: string } }>('/recruitment/checklists', {
        kind: 'offboarding',
        staff: staffId ?? f.staff,
        date: f.date,
        reason: f.reason,
      }),
    'Offboarding started',
    (r) => {
      onOpenChange(false);
      navigate(`/checklists/${r.checklist._id}`);
    },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={staffName ? `Start offboarding for ${staffName}` : 'Start offboarding'}
        description="Creates their leaving checklist: handover, exit interview, equipment, access and final pay. Their account stays active until you record the exit."
        footer={
          <Footer
            label="Start offboarding"
            disabled={!(staffId ?? f.staff) || !f.date}
            loading={start.isPending}
            onClick={() => start.mutate(undefined)}
          />
        }
      >
        <div className="flex flex-col gap-4">
          {!staffId ? (
            <Field label="Person">
              {(p) => (
                <Select
                  {...p}
                  value={f.staff}
                  onChange={(e) => setF({ ...f, staff: e.target.value })}
                >
                  <option value="">Choose someone</option>
                  {people.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Last working day">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.date}
                  onChange={(e) => setF({ ...f, date: e.target.value })}
                />
              )}
            </Field>
            <Field label="Reason">
              {(p) => (
                <Select
                  {...p}
                  value={f.reason}
                  onChange={(e) => setF({ ...f, reason: e.target.value })}
                >
                  <option value="resignation">Resignation</option>
                  <option value="contract_end">End of contract</option>
                  <option value="termination">Termination</option>
                  <option value="retirement">Retirement</option>
                  <option value="other">Other</option>
                </Select>
              )}
            </Field>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
