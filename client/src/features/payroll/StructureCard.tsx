import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { DetailList } from '@/components/ui/page';
import { formatNaira } from '@/lib/format';
import type { PayStructure } from '@/lib/types';
import { payrollKeys, useStructure } from './hooks';

const total = (s: PayStructure) =>
  s.basic +
  s.housing +
  s.transport +
  s.allowances.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);

const StructureDialog = ({
  staffId,
  initial,
  open,
  onOpenChange,
}: {
  staffId: string;
  initial: PayStructure;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const [v, setV] = useState<PayStructure>(initial);
  useEffect(() => {
    if (open) setV({ ...initial, allowances: initial.allowances.map((a) => ({ ...a })) });
  }, [open, initial]);
  const save = useMutation({
    mutationFn: () =>
      api.put<{ message: string }>(`/payroll/structure/${staffId}`, {
        basic: Number(v.basic),
        housing: Number(v.housing),
        transport: Number(v.transport),
        allowances: v.allowances
          .filter((a) => a.name.trim())
          .map((a) => ({
            name: a.name.trim(),
            amount: Number(a.amount),
            taxable: a.taxable !== false,
          })),
        annualRent: Number(v.annualRent ?? 0),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: payrollKeys.structure(staffId) });
      qc.invalidateQueries({ queryKey: ['admin'] });
      toast.success(r.message);
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const num = (
    k: 'basic' | 'housing' | 'transport' | 'annualRent',
    label: string,
    hint?: string,
  ) => (
    <Field label={label} hint={hint}>
      {(p) => (
        <Input
          {...p}
          type="number"
          min={0}
          value={v[k] ?? 0}
          onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}
        />
      )}
    </Field>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        title="Salary structure"
        description={`Monthly amounts. Gross pay becomes ${formatNaira(total(v))}. Pension is worked out on basic, housing and transport; NHF on basic.`}
        footer={
          <Button
            variant="primary"
            disabled={total(v) <= 0}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save structure
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-3">
            {num('basic', 'Basic (₦)')}
            {num('housing', 'Housing (₦)')}
            {num('transport', 'Transport (₦)')}
          </div>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 font-[560]">Other allowances</legend>
            {v.allowances.map((a, i) => (
              <div
                key={i}
                className="grid items-end gap-3 sm:grid-cols-[1fr_9rem_auto_auto]"
              >
                <Field label="Name">
                  {(p) => (
                    <Input
                      {...p}
                      value={a.name}
                      onChange={(e) =>
                        setV({
                          ...v,
                          allowances: v.allowances.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  )}
                </Field>
                <Field label="Amount (₦)">
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={0}
                      value={a.amount}
                      onChange={(e) =>
                        setV({
                          ...v,
                          allowances: v.allowances.map((x, j) =>
                            j === i ? { ...x, amount: Number(e.target.value) } : x,
                          ),
                        })
                      }
                    />
                  )}
                </Field>
                <label className="flex h-10 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-adire"
                    checked={a.taxable !== false}
                    onChange={(e) =>
                      setV({
                        ...v,
                        allowances: v.allowances.map((x, j) =>
                          j === i ? { ...x, taxable: e.target.checked } : x,
                        ),
                      })
                    }
                  />
                  Taxed
                </label>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${a.name || 'allowance'}`}
                  onClick={() =>
                    setV({ ...v, allowances: v.allowances.filter((_, j) => j !== i) })
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              className="self-start"
              onClick={() =>
                setV({
                  ...v,
                  allowances: [...v.allowances, { name: '', amount: 0, taxable: true }],
                })
              }
            >
              <Plus />
              Add an allowance
            </Button>
          </fieldset>
          {num(
            'annualRent',
            'Yearly rent they pay (₦)',
            'Optional. Gives PAYE rent relief: 20% of rent, up to ₦500,000 a year.',
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Salary structure on the person page (payroll:read to see; finance or HR to edit). */
export const StructureCard = ({
  staffId,
  canEdit,
}: {
  staffId: string;
  canEdit: boolean;
}) => {
  const q = useStructure(staffId);
  const [open, setOpen] = useState(false);
  if (q.isPending) return <Skeleton className="h-40" />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const { structure: s, derived } = q.data;
  return (
    <Surface aria-labelledby="pay">
      <SurfaceHeader
        id="pay"
        title="Pay"
        action={
          canEdit ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              {derived ? 'Set structure' : 'Edit'}
            </Button>
          ) : null
        }
      >
        {derived
          ? 'No structure yet: payroll splits the monthly salary using the default split.'
          : 'Monthly salary structure.'}
      </SurfaceHeader>
      <div className="p-5">
        <DetailList
          items={[
            ['Basic', formatNaira(s.basic)],
            ['Housing', formatNaira(s.housing)],
            ['Transport', formatNaira(s.transport)],
            ...s.allowances.map(
              (a) =>
                [
                  a.name,
                  `${formatNaira(a.amount)}${a.taxable === false ? ' (not taxed)' : ''}`,
                ] as [string, string],
            ),
            ...(s.annualRent
              ? ([['Yearly rent', formatNaira(s.annualRent)]] as Array<[string, string]>)
              : []),
            [
              'Gross',
              <span key="g" className="font-[560]">
                {formatNaira(q.data.total)}
              </span>,
            ],
          ]}
        />
      </div>
      <StructureDialog staffId={staffId} initial={s} open={open} onOpenChange={setOpen} />
    </Surface>
  );
};
