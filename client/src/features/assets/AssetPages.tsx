import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Download, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { DetailList, FilterBar, PageHeader } from '@/components/ui/page';
import { formatDate, formatNaira, formatWorkDate } from '@/lib/format';
import { downloadBlob } from '@/features/admin/hooks';
import { usePeopleAndDepartments } from '@/features/hiring/hooks';

/** Asset register [3.8]. */

type Status = 'in_stock' | 'assigned' | 'in_repair' | 'lost' | 'retired';
interface Asset {
  _id: string;
  tag: string;
  name: string;
  category: string;
  make?: string;
  model?: string;
  serialNumber?: string;
  purchaseDate?: string;
  cost?: number;
  supplier?: string;
  warrantyUntil?: string;
  condition: string;
  status: Status;
  location?: string;
  notes?: string;
  assignedTo?: { _id: string; name: string } | string | null;
  assignedAt?: string;
  receivedAt?: string;
  history?: Array<{
    event: string;
    staff?: { name?: string } | string;
    condition?: string;
    note?: string;
    by?: { name?: string };
    at: string;
  }>;
}

const CATEGORY: Record<string, string> = {
  laptop: 'Laptop',
  phone: 'Phone',
  tablet: 'Tablet',
  monitor: 'Monitor',
  accessory: 'Accessory',
  id_card: 'ID card',
  vehicle: 'Vehicle',
  furniture: 'Furniture',
  other: 'Other',
};
const STATUS: Record<Status, [string, Tone]> = {
  in_stock: ['In stock', 'ontime'],
  assigned: ['Assigned', 'adire'],
  in_repair: ['In repair', 'late'],
  lost: ['Lost', 'absent'],
  retired: ['Retired', 'neutral'],
};
const CONDITION: Record<string, string> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  damaged: 'Damaged',
};
const EVENT: Record<string, string> = {
  added: 'Added to the register',
  assigned: 'Assigned to',
  received: 'Receipt confirmed by',
  returned: 'Returned by',
  repair: 'Sent for repair',
  repaired: 'Back from repair',
  lost: 'Reported lost',
  found: 'Found',
  retired: 'Retired',
  updated: 'Details updated',
};
const nameOf = (v: unknown) =>
  typeof v === 'object' && v && 'name' in v ? String((v as { name: string }).name) : '';
export const StatusBadge = ({ s }: { s: Status }) => (
  <Badge tone={STATUS[s][1]}>{STATUS[s][0]}</Badge>
);

const useAssetMutation = <V,>(
  fn: (v: V) => Promise<unknown>,
  success: string,
  onDone?: () => void,
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assets'] });
      qc.invalidateQueries({ queryKey: ['hiring'] });
      toast.success(success);
      onDone?.();
    },
    onError: (e) => toast.error(e.message),
  });
};

// ======================= what someone holds =======================

/** Equipment held (person page, leaving checklist). */
export const HeldAssets = ({
  staffId,
  title = 'Company equipment',
  emptyText,
}: {
  staffId: string;
  title?: string;
  emptyText?: string;
}) => {
  const q = useQuery({
    queryKey: ['assets', 'held', staffId],
    queryFn: async () =>
      (await api.get<{ assets: Asset[] }>(`/assets/staff/${staffId}`)).assets,
  });
  if (q.isPending || q.isError) return null;
  return (
    <Surface>
      <SurfaceHeader title={title} />
      {q.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.map((a) => (
            <li
              key={a._id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
            >
              <span>
                <span className="font-[560]">{a.name}</span>
                <span className="text-muted">
                  {' '}
                  · {a.tag}
                  {a.serialNumber ? ` · ${a.serialNumber}` : ''}
                </span>
              </span>
              <span className="text-xs text-muted">
                Since {formatDate(a.assignedAt)}
                {a.receivedAt ? '' : ' · not confirmed'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 pb-5 text-sm text-muted">{emptyText ?? 'Nothing assigned.'}</p>
      )}
    </Surface>
  );
};

export const MyAssetsPage = () => {
  const q = useQuery({
    queryKey: ['assets', 'mine'],
    queryFn: async () => (await api.get<{ assets: Asset[] }>('/assets/mine')).assets,
  });
  const confirm = useAssetMutation(
    (id: string) => api.post(`/assets/${id}/received`),
    'Thanks, confirmed',
  );
  return (
    <>
      <PageHeader
        title="My equipment"
        description="Company equipment assigned to you. Hand it back to HR when you leave."
      />
      <Surface>
        {q.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.length ? (
          <ul className="divide-y divide-line">
            {q.data.map((a) => (
              <li
                key={a._id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-[560]">{a.name}</span>
                  <span className="text-sm text-muted">
                    {CATEGORY[a.category]} · {a.tag}
                    {a.serialNumber ? ` · serial ${a.serialNumber}` : ''} · since{' '}
                    {formatDate(a.assignedAt)}
                  </span>
                </div>
                {a.receivedAt ? (
                  <span className="text-sm text-muted">
                    Confirmed {formatDate(a.receivedAt)}
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={confirm.isPending && confirm.variables === a._id}
                    onClick={() => confirm.mutate(a._id)}
                  >
                    I have it
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No equipment assigned to you" />
        )}
      </Surface>
    </>
  );
};

// ======================= register =======================

export const AssetsAdminPage = () => {
  const [f, setF] = useState({ status: 'all', category: '', q: '' });
  const [adding, setAdding] = useState(false);
  const q = useQuery({
    queryKey: ['assets', 'list', f],
    queryFn: () =>
      api.get<{
        assets: Asset[];
        summary: Record<string, { count: number; cost: number }>;
        unconfirmed: number;
      }>('/assets', {
        status: f.status,
        category: f.category || undefined,
        q: f.q || undefined,
      }),
  });
  const s = q.data?.summary ?? {};
  const active = ['in_stock', 'assigned', 'in_repair'].reduce(
    (sum, k) => sum + (s[k]?.cost ?? 0),
    0,
  );
  const exportCsv = async () => {
    try {
      downloadBlob(
        await api.blob('/assets/export', {
          status: f.status,
          category: f.category || undefined,
        }),
        'asset-register.csv',
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <>
      <PageHeader
        title="Assets"
        description="Company equipment: who has what, and its history."
        actions={
          <>
            <Button onClick={exportCsv}>
              <Download />
              Export
            </Button>
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus />
              Add equipment
            </Button>
          </>
        }
      />
      <Surface className="mb-6 grid grid-cols-2 gap-4 p-5 sm:grid-cols-5">
        {(['assigned', 'in_stock', 'in_repair', 'lost'] as Status[]).map((k) => (
          <div key={k} className="flex flex-col gap-0.5">
            <span className="text-sm text-muted">{STATUS[k][0]}</span>
            <span className="text-2xl font-bold tabular">{s[k]?.count ?? 0}</span>
          </div>
        ))}
        <div className="flex flex-col gap-0.5">
          <span className="text-sm text-muted">Value in use</span>
          <span className="text-xl font-bold tabular">{formatNaira(active)}</span>
          {q.data?.unconfirmed ? (
            <span className="text-xs text-muted">
              {q.data.unconfirmed} not yet confirmed by staff
            </span>
          ) : null}
        </div>
      </Surface>
      <FilterBar>
        <Field label="Search">
          {(p) => (
            <Input
              {...p}
              className="w-56"
              placeholder="Tag, name or serial"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
            />
          )}
        </Field>
        <Field label="Status">
          {(p) => (
            <Select
              {...p}
              className="w-40"
              value={f.status}
              onChange={(e) => setF({ ...f, status: e.target.value })}
            >
              <option value="all">All</option>
              {(Object.keys(STATUS) as Status[]).map((k) => (
                <option key={k} value={k}>
                  {STATUS[k][0]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Type">
          {(p) => (
            <Select
              {...p}
              className="w-40"
              value={f.category}
              onChange={(e) => setF({ ...f, category: e.target.value })}
            >
              <option value="">All</option>
              {Object.entries(CATEGORY).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </FilterBar>
      <Surface>
        {q.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.assets.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="px-5 py-2.5 font-normal">Tag</th>
                  <th className="px-3 py-2.5 font-normal">Item</th>
                  <th className="px-3 py-2.5 font-normal">Status</th>
                  <th className="px-3 py-2.5 font-normal">With</th>
                  <th className="px-3 py-2.5 text-right font-normal">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.assets.map((a) => (
                  <tr key={a._id}>
                    <td className="px-5 py-3 tabular">
                      <Link
                        to={`/admin/assets/${a._id}`}
                        className="font-[560] text-adire hover:underline"
                      >
                        {a.tag}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      {a.name}
                      <span className="block text-xs text-muted">
                        {CATEGORY[a.category]}
                        {a.serialNumber ? ` · ${a.serialNumber}` : ''}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge s={a.status} />
                    </td>
                    <td className="px-3 py-3">
                      {nameOf(a.assignedTo) || <span className="text-muted">—</span>}
                      {a.status === 'assigned' && !a.receivedAt ? (
                        <span className="block text-xs text-muted">Not confirmed</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-right tabular">
                      {a.cost != null ? formatNaira(a.cost) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No equipment here">
            Add laptops, phones, ID cards and other items to track who has them.
          </EmptyState>
        )}
      </Surface>
      {adding ? <AssetDialog onClose={() => setAdding(false)} /> : null}
    </>
  );
};

const AssetDialog = ({ asset, onClose }: { asset?: Asset; onClose: () => void }) => {
  const [f, setF] = useState({
    tag: asset?.tag ?? '',
    name: asset?.name ?? '',
    category: asset?.category ?? 'laptop',
    make: asset?.make ?? '',
    model: asset?.model ?? '',
    serialNumber: asset?.serialNumber ?? '',
    purchaseDate: asset?.purchaseDate?.slice(0, 10) ?? '',
    cost: asset?.cost != null ? String(asset.cost) : '',
    supplier: asset?.supplier ?? '',
    warrantyUntil: asset?.warrantyUntil?.slice(0, 10) ?? '',
    condition: asset?.condition ?? 'new',
    location: asset?.location ?? '',
    notes: asset?.notes ?? '',
  });
  const save = useAssetMutation(
    () => {
      const body = {
        ...f,
        tag: f.tag || null,
        cost: f.cost ? Number(f.cost.replace(/[,\s]/g, '')) : null,
        purchaseDate: f.purchaseDate || null,
        warrantyUntil: f.warrantyUntil || null,
      };
      return asset ? api.put(`/assets/${asset._id}`, body) : api.post('/assets', body);
    },
    asset ? 'Saved' : 'Added to the register',
    onClose,
  );
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={asset ? `Edit ${asset.tag}` : 'Add equipment'}
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!f.name.trim()}
              loading={save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              {asset ? 'Save' : 'Add'}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2">
            {(p) => (
              <Input
                {...p}
                value={f.name}
                placeholder="MacBook Air 13-inch M3"
                onChange={(e) => set({ name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Type">
            {(p) => (
              <Select
                {...p}
                value={f.category}
                onChange={(e) => set({ category: e.target.value })}
              >
                {Object.entries(CATEGORY).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Tag"
            hint={asset ? undefined : 'Leave empty to number it automatically.'}
          >
            {(p) => (
              <Input
                {...p}
                value={f.tag}
                onChange={(e) => set({ tag: e.target.value.toUpperCase() })}
              />
            )}
          </Field>
          <Field label="Make">
            {(p) => (
              <Input
                {...p}
                value={f.make}
                onChange={(e) => set({ make: e.target.value })}
              />
            )}
          </Field>
          <Field label="Model">
            {(p) => (
              <Input
                {...p}
                value={f.model}
                onChange={(e) => set({ model: e.target.value })}
              />
            )}
          </Field>
          <Field label="Serial number">
            {(p) => (
              <Input
                {...p}
                value={f.serialNumber}
                onChange={(e) => set({ serialNumber: e.target.value })}
              />
            )}
          </Field>
          <Field label="Condition">
            {(p) => (
              <Select
                {...p}
                value={f.condition}
                onChange={(e) => set({ condition: e.target.value })}
              >
                {Object.entries(CONDITION).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Bought on">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={f.purchaseDate}
                onChange={(e) => set({ purchaseDate: e.target.value })}
              />
            )}
          </Field>
          <Field label="Cost (₦)">
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={f.cost}
                onChange={(e) => set({ cost: e.target.value })}
              />
            )}
          </Field>
          <Field label="Supplier">
            {(p) => (
              <Input
                {...p}
                value={f.supplier}
                onChange={(e) => set({ supplier: e.target.value })}
              />
            )}
          </Field>
          <Field label="Warranty until">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={f.warrantyUntil}
                onChange={(e) => set({ warrantyUntil: e.target.value })}
              />
            )}
          </Field>
          <Field label="Location" className="sm:col-span-2">
            {(p) => (
              <Input
                {...p}
                value={f.location}
                placeholder="Store room, Lagos office"
                onChange={(e) => set({ location: e.target.value })}
              />
            )}
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={f.notes}
                onChange={(e) => set({ notes: e.target.value })}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= one asset =======================

export const AssetPage = () => {
  const { id = '' } = useParams();
  const q = useQuery({
    queryKey: ['assets', 'one', id],
    queryFn: async () => (await api.get<{ asset: Asset }>(`/assets/${id}`)).asset,
  });
  const { people } = usePeopleAndDepartments();
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<null | 'assign' | 'return' | 'status'>(null);
  const [staff, setStaff] = useState('');
  const [condition, setCondition] = useState('good');
  const [note, setNote] = useState('');
  const [to, setTo] = useState<string>('in_stock');
  const done = () => {
    setDialog(null);
    setNote('');
  };
  const assign = useAssetMutation(
    () => api.post(`/assets/${id}/assign`, { staff, note: note || null }),
    'Assigned. They’ve been asked to confirm.',
    done,
  );
  const giveBack = useAssetMutation(
    () =>
      api.post(`/assets/${id}/return`, {
        condition,
        note: note || null,
        to: to === 'in_repair' ? 'in_repair' : 'in_stock',
      }),
    'Returned',
    done,
  );
  const status = useAssetMutation(
    () => api.post(`/assets/${id}/status`, { to, note: note || null }),
    'Updated',
    done,
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  const moves: Array<[string, string]> =
    a.status === 'in_stock'
      ? [
          ['in_repair', 'Send for repair'],
          ['lost', 'Report lost'],
          ['retired', 'Retire'],
        ]
      : a.status === 'in_repair'
        ? [
            ['in_stock', 'Back from repair'],
            ['retired', 'Retire'],
          ]
        : a.status === 'lost'
          ? [
              ['in_stock', 'Found it'],
              ['retired', 'Retire'],
            ]
          : a.status === 'assigned'
            ? [['lost', 'Report lost']]
            : [];
  return (
    <>
      <PageHeader
        back={
          <Link
            to="/admin/assets"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Assets
          </Link>
        }
        title={`${a.tag} · ${a.name}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge s={a.status} />
            {CATEGORY[a.category]} · {CONDITION[a.condition]} condition
            {nameOf(a.assignedTo) ? ` · with ${nameOf(a.assignedTo)}` : ''}
          </span>
        }
        actions={
          <>
            {a.status !== 'retired' ? (
              <Button onClick={() => setEditing(true)}>Edit</Button>
            ) : null}
            {moves.length ? (
              <Button
                onClick={() => {
                  setTo(moves[0][0]);
                  setDialog('status');
                }}
              >
                Change status
              </Button>
            ) : null}
            {a.status === 'in_stock' ? (
              <Button variant="primary" onClick={() => setDialog('assign')}>
                Assign
              </Button>
            ) : null}
            {a.status === 'assigned' ? (
              <Button
                variant="primary"
                onClick={() => {
                  setCondition(a.condition);
                  setTo('in_stock');
                  setDialog('return');
                }}
              >
                Take it back
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Surface className="p-5">
          <h2 className="mb-3 font-[560]">History</h2>
          <ol className="flex flex-col gap-3 border-l-2 border-line pl-4 text-sm">
            {[...(a.history ?? [])].reverse().map((h, i) => (
              <li key={i}>
                <span className="font-[560]">
                  {EVENT[h.event] ?? h.event}
                  {['assigned', 'received', 'returned'].includes(h.event) &&
                  nameOf(h.staff)
                    ? ` ${nameOf(h.staff)}`
                    : ''}
                </span>
                <span className="text-muted">
                  {' '}
                  · {formatDate(h.at)}
                  {h.by?.name ? ` · ${h.by.name}` : ''}
                  {h.condition && h.event === 'returned'
                    ? ` · ${CONDITION[h.condition]} condition`
                    : ''}
                </span>
                {h.note ? <p className="text-muted">{h.note}</p> : null}
              </li>
            ))}
          </ol>
        </Surface>
        <Surface className="h-fit p-5">
          <DetailList
            items={[
              ['Make and model', [a.make, a.model].filter(Boolean).join(' ') || '—'],
              ['Serial number', a.serialNumber || '—'],
              ['Bought', a.purchaseDate ? formatWorkDate(a.purchaseDate) : '—'],
              ['Cost', a.cost != null ? formatNaira(a.cost) : '—'],
              ['Supplier', a.supplier || '—'],
              ['Warranty until', a.warrantyUntil ? formatWorkDate(a.warrantyUntil) : '—'],
              ['Location', a.location || '—'],
            ]}
          />
          {a.notes ? (
            <p className="mt-4 whitespace-pre-line text-sm text-muted">{a.notes}</p>
          ) : null}
        </Surface>
      </div>
      {editing ? <AssetDialog asset={a} onClose={() => setEditing(false)} /> : null}
      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent
          title={
            dialog === 'assign'
              ? `Assign ${a.name}`
              : dialog === 'return'
                ? `Take back ${a.name}`
                : 'Change status'
          }
          description={
            dialog === 'assign' ? 'They’ll be asked to confirm they have it.' : undefined
          }
          footer={
            <>
              <DialogClose asChild>
                <Button>Cancel</Button>
              </DialogClose>
              <Button
                variant="primary"
                disabled={dialog === 'assign' && !staff}
                loading={assign.isPending || giveBack.isPending || status.isPending}
                onClick={() =>
                  dialog === 'assign'
                    ? assign.mutate(undefined)
                    : dialog === 'return'
                      ? giveBack.mutate(undefined)
                      : status.mutate(undefined)
                }
              >
                {dialog === 'assign'
                  ? 'Assign'
                  : dialog === 'return'
                    ? 'Record return'
                    : 'Save'}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {dialog === 'assign' ? (
              <Field label="To">
                {(p) => (
                  <Select {...p} value={staff} onChange={(e) => setStaff(e.target.value)}>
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
            {dialog === 'return' ? (
              <>
                <Field label="Condition now">
                  {(p) => (
                    <Select
                      {...p}
                      value={condition}
                      onChange={(e) => setCondition(e.target.value)}
                    >
                      {Object.entries(CONDITION).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Then">
                  {(p) => (
                    <Select {...p} value={to} onChange={(e) => setTo(e.target.value)}>
                      <option value="in_stock">Back in stock</option>
                      <option value="in_repair">Send for repair</option>
                    </Select>
                  )}
                </Field>
              </>
            ) : null}
            {dialog === 'status' ? (
              <Field label="What happened">
                {(p) => (
                  <Select {...p} value={to} onChange={(e) => setTo(e.target.value)}>
                    {moves.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            <Field label="Note (optional)">
              {(p) => (
                <Textarea
                  {...p}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
