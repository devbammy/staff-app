import { useEffect, useMemo } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import type { EmployeeProfile } from '@/lib/types';

/**
 * Personal and statutory details. HR saves directly (mode 'hr'); staff send
 * a change request to HR (mode 'self'). Only changed fields are sent.
 * HR sees identifiers masked, so those inputs start empty: typing replaces
 * the stored number, leaving them empty keeps it.
 */
const contactSchema = z.object({
  name: z.string().trim().max(120),
  relationship: z.string().trim().max(60),
  phone: z.string().trim().max(30),
});

const schema = z
  .object({
    dateOfBirth: z.string(),
    maritalStatus: z.string(),
    nationality: z.string().trim().max(80),
    stateOfOrigin: z.string().trim().max(80),
    personalEmail: z.union([
      z.literal(''),
      z.string().trim().email('Enter a valid email'),
    ]),
    addressLine: z.string().trim().max(200),
    city: z.string().trim().max(80),
    state: z.string().trim().max(80),
    contacts: z.array(contactSchema).max(3),
    kinName: z.string().trim().max(120),
    kinRelationship: z.string().trim().max(60),
    kinPhone: z.string().trim().max(30),
    kinAddress: z.string().trim().max(200),
    bankName: z.string().trim().max(80),
    accountName: z.string().trim().max(120),
    accountNumber: z
      .string()
      .transform((v) => v.replace(/\s+/g, ''))
      .refine((v) => v === '' || /^\d{10}$/.test(v), 'Account number must be 10 digits'),
    pfa: z.string().trim().max(120),
    rsaPin: z
      .string()
      .transform((v) => v.replace(/\s+/g, '').toUpperCase())
      .refine(
        (v) => v === '' || /^PEN\d{12}$/.test(v),
        'RSA PIN is PEN followed by 12 digits',
      ),
    taxId: z
      .string()
      .transform((v) => v.replace(/\s+/g, ''))
      .refine(
        (v) => v === '' || /^[A-Za-z0-9-]{6,20}$/.test(v),
        'Enter a valid tax ID (TIN)',
      ),
    nhfNumber: z
      .string()
      .transform((v) => v.replace(/\s+/g, ''))
      .refine(
        (v) => v === '' || /^[A-Za-z0-9-]{4,20}$/.test(v),
        'Enter a valid NHF number',
      ),
    note: z.string().trim().max(500),
  })
  .superRefine((v, ctx) => {
    v.contacts.forEach((c, i) => {
      const any = c.name || c.relationship || c.phone;
      if (any && !c.name)
        ctx.addIssue({
          code: 'custom',
          path: ['contacts', i, 'name'],
          message: 'Enter a name',
        });
      if (any && c.phone.length < 5)
        ctx.addIssue({
          code: 'custom',
          path: ['contacts', i, 'phone'],
          message: 'Enter a phone number',
        });
    });
    const kin = v.kinName || v.kinRelationship || v.kinPhone || v.kinAddress;
    if (kin && !v.kinName)
      ctx.addIssue({ code: 'custom', path: ['kinName'], message: 'Enter a name' });
    if (kin && v.kinPhone.length < 5)
      ctx.addIssue({
        code: 'custom',
        path: ['kinPhone'],
        message: 'Enter a phone number',
      });
  });
type Values = z.input<typeof schema>;
type Parsed = z.output<typeof schema>;

const toValues = (p: EmployeeProfile | undefined, masked: boolean): Values => {
  const secret = (v: string | null | undefined) => (masked ? '' : (v ?? ''));
  return {
    dateOfBirth: p?.dateOfBirth?.slice(0, 10) ?? '',
    maritalStatus: p?.maritalStatus ?? '',
    nationality: p?.nationality ?? '',
    stateOfOrigin: p?.stateOfOrigin ?? '',
    personalEmail: p?.personalEmail ?? '',
    addressLine: p?.address?.line ?? '',
    city: p?.address?.city ?? '',
    state: p?.address?.state ?? '',
    contacts: (p?.emergencyContacts ?? []).map((c) => ({
      name: c.name,
      relationship: c.relationship ?? '',
      phone: c.phone,
    })),
    kinName: p?.nextOfKin?.name ?? '',
    kinRelationship: p?.nextOfKin?.relationship ?? '',
    kinPhone: p?.nextOfKin?.phone ?? '',
    kinAddress: p?.nextOfKin?.address ?? '',
    bankName: p?.bank?.bankName ?? '',
    accountName: p?.bank?.accountName ?? '',
    accountNumber: secret(p?.bank?.accountNumber),
    pfa: p?.pension?.pfa ?? '',
    rsaPin: secret(p?.pension?.rsaPin),
    taxId: secret(p?.taxId),
    nhfNumber: secret(p?.nhfNumber),
    note: '',
  };
};

const orNull = (v: string) => (v === '' ? null : v);

/** Only what changed, in the API's shape. Masked secrets: sent only if typed. */
const buildPayload = (v: Parsed, initial: Values, masked: boolean) => {
  const out: Record<string, unknown> = {};
  const changed = (k: keyof Values) =>
    JSON.stringify(v[k]) !== JSON.stringify(initial[k]);
  const secretChanged = (k: 'accountNumber' | 'rsaPin' | 'taxId' | 'nhfNumber') =>
    masked ? v[k] !== '' : changed(k);

  for (const k of [
    'dateOfBirth',
    'maritalStatus',
    'nationality',
    'stateOfOrigin',
    'personalEmail',
  ] as const) {
    if (changed(k)) out[k] = orNull(v[k]);
  }
  const address: Record<string, unknown> = {};
  if (changed('addressLine')) address.line = orNull(v.addressLine);
  if (changed('city')) address.city = orNull(v.city);
  if (changed('state')) address.state = orNull(v.state);
  if (Object.keys(address).length) out.address = address;

  if (changed('contacts')) {
    out.emergencyContacts = v.contacts
      .filter((c) => c.name || c.phone)
      .map((c) => ({
        name: c.name,
        relationship: orNull(c.relationship),
        phone: c.phone,
      }));
  }
  if (
    ['kinName', 'kinRelationship', 'kinPhone', 'kinAddress'].some((k) =>
      changed(k as keyof Values),
    )
  ) {
    out.nextOfKin = v.kinName
      ? {
          name: v.kinName,
          relationship: orNull(v.kinRelationship),
          phone: v.kinPhone,
          address: orNull(v.kinAddress),
        }
      : null;
  }
  const bank: Record<string, unknown> = {};
  if (changed('bankName')) bank.bankName = orNull(v.bankName);
  if (changed('accountName')) bank.accountName = orNull(v.accountName);
  if (secretChanged('accountNumber')) bank.accountNumber = orNull(v.accountNumber);
  if (Object.keys(bank).length) out.bank = bank;

  const pension: Record<string, unknown> = {};
  if (changed('pfa')) pension.pfa = orNull(v.pfa);
  if (secretChanged('rsaPin')) pension.rsaPin = orNull(v.rsaPin);
  if (Object.keys(pension).length) out.pension = pension;

  if (secretChanged('taxId')) out.taxId = orNull(v.taxId);
  if (secretChanged('nhfNumber')) out.nhfNumber = orNull(v.nhfNumber);
  return out;
};

export const ProfileDialog = ({
  mode,
  staffId,
  profile,
  open,
  onOpenChange,
}: {
  mode: 'hr' | 'self';
  staffId?: string;
  profile: EmployeeProfile | undefined;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const masked = mode === 'hr' && !profile?.revealed;
  const initial = useMemo(() => toValues(profile, masked), [profile, masked]);
  const form = useForm<Values, unknown, Parsed>({ resolver: zodResolver(schema) });
  const contacts = useFieldArray({ control: form.control, name: 'contacts' });
  useEffect(() => {
    if (open) form.reset(initial);
  }, [open, initial, form]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      mode === 'hr'
        ? api.put(`/people/${staffId}/profile`, body)
        : api.post('/people/me/change-requests', body),
    onSuccess: () => {
      if (mode === 'hr') {
        qc.invalidateQueries({ queryKey: ['admin', 'people', staffId] });
        toast.success('Details saved');
      } else {
        qc.invalidateQueries({ queryKey: ['me', 'change-requests'] });
        toast.success('Sent to HR. You’ll see the change here once they approve it.');
      }
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const submit = form.handleSubmit((v) => {
    const body = buildPayload(v, initial, masked);
    if (Object.keys(body).length === 0) {
      toast.info('Nothing has changed');
      return;
    }
    if (mode === 'self' && v.note) body.note = v.note;
    save.mutate(body);
  });
  const { errors } = form.formState;
  const hint = (value: string | null | undefined) =>
    masked && value ? `Saved as ${value}. Leave empty to keep it.` : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        title={mode === 'hr' ? 'Edit personal details' : 'Request a change'}
        description={
          mode === 'hr'
            ? 'Changes are saved now and recorded in the audit log.'
            : 'HR checks the change before it’s saved. Bank and ID numbers are stored encrypted.'
        }
        footer={
          <Button
            variant="primary"
            type="submit"
            form="profile-form"
            loading={save.isPending}
          >
            {mode === 'hr' ? 'Save details' : 'Send to HR'}
          </Button>
        }
      >
        <form
          id="profile-form"
          className="flex flex-col gap-6"
          noValidate
          onSubmit={submit}
        >
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-[560]">About</legend>
            <Field label="Date of birth">
              {(p) => <Input {...p} type="date" {...form.register('dateOfBirth')} />}
            </Field>
            <Field label="Marital status">
              {(p) => (
                <Select {...p} {...form.register('maritalStatus')}>
                  <option value="">Not recorded</option>
                  <option value="single">Single</option>
                  <option value="married">Married</option>
                  <option value="divorced">Divorced</option>
                  <option value="widowed">Widowed</option>
                </Select>
              )}
            </Field>
            <Field label="Nationality">
              {(p) => <Input {...p} {...form.register('nationality')} />}
            </Field>
            <Field label="State of origin">
              {(p) => <Input {...p} {...form.register('stateOfOrigin')} />}
            </Field>
            <Field
              label="Personal email"
              error={errors.personalEmail?.message}
              className="sm:col-span-2"
            >
              {(p) => <Input {...p} type="email" {...form.register('personalEmail')} />}
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-[560]">Home address</legend>
            <Field label="Street address" className="sm:col-span-2">
              {(p) => (
                <Input
                  {...p}
                  autoComplete="street-address"
                  {...form.register('addressLine')}
                />
              )}
            </Field>
            <Field label="City or town">
              {(p) => <Input {...p} {...form.register('city')} />}
            </Field>
            <Field label="State">
              {(p) => <Input {...p} {...form.register('state')} />}
            </Field>
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 font-[560]">Emergency contacts</legend>
            {contacts.fields.length === 0 ? (
              <p className="text-sm text-muted">None added.</p>
            ) : null}
            {contacts.fields.map((f, i) => (
              <div
                key={f.id}
                className="grid items-end gap-3 sm:grid-cols-[1fr_9rem_9rem_auto]"
              >
                <Field label="Name" error={errors.contacts?.[i]?.name?.message}>
                  {(p) => <Input {...p} {...form.register(`contacts.${i}.name`)} />}
                </Field>
                <Field label="Relationship">
                  {(p) => (
                    <Input {...p} {...form.register(`contacts.${i}.relationship`)} />
                  )}
                </Field>
                <Field label="Phone" error={errors.contacts?.[i]?.phone?.message}>
                  {(p) => (
                    <Input {...p} type="tel" {...form.register(`contacts.${i}.phone`)} />
                  )}
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove contact ${i + 1}`}
                  onClick={() => contacts.remove(i)}
                >
                  <X />
                </Button>
              </div>
            ))}
            {contacts.fields.length < 3 ? (
              <div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    contacts.append({ name: '', relationship: '', phone: '' })
                  }
                >
                  <Plus />
                  Add a contact
                </Button>
              </div>
            ) : null}
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-[560]">Next of kin</legend>
            <Field label="Name" error={errors.kinName?.message}>
              {(p) => <Input {...p} {...form.register('kinName')} />}
            </Field>
            <Field label="Relationship">
              {(p) => <Input {...p} {...form.register('kinRelationship')} />}
            </Field>
            <Field label="Phone" error={errors.kinPhone?.message}>
              {(p) => <Input {...p} type="tel" {...form.register('kinPhone')} />}
            </Field>
            <Field label="Address">
              {(p) => <Input {...p} {...form.register('kinAddress')} />}
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-[560]">Salary account</legend>
            <Field label="Bank">
              {(p) => <Input {...p} {...form.register('bankName')} />}
            </Field>
            <Field label="Account name">
              {(p) => <Input {...p} {...form.register('accountName')} />}
            </Field>
            <Field
              label="Account number (NUBAN)"
              hint={hint(profile?.bank?.accountNumber)}
              error={errors.accountNumber?.message}
            >
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  autoComplete="off"
                  {...form.register('accountNumber')}
                />
              )}
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-[560]">Pension and tax</legend>
            <Field label="Pension fund administrator">
              {(p) => <Input {...p} {...form.register('pfa')} />}
            </Field>
            <Field
              label="RSA PIN"
              hint={hint(profile?.pension?.rsaPin)}
              error={errors.rsaPin?.message}
            >
              {(p) => <Input {...p} autoComplete="off" {...form.register('rsaPin')} />}
            </Field>
            <Field
              label="Tax ID (TIN)"
              hint={hint(profile?.taxId)}
              error={errors.taxId?.message}
            >
              {(p) => <Input {...p} autoComplete="off" {...form.register('taxId')} />}
            </Field>
            <Field
              label="NHF number"
              hint={hint(profile?.nhfNumber)}
              error={errors.nhfNumber?.message}
            >
              {(p) => <Input {...p} autoComplete="off" {...form.register('nhfNumber')} />}
            </Field>
          </fieldset>

          {mode === 'self' ? (
            <Field
              label="Note to HR"
              hint="Optional. For example, why the change is needed."
            >
              {(p) => <Textarea {...p} rows={2} {...form.register('note')} />}
            </Field>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
};
