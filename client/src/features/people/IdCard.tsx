import { useEffect, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, Printer, RefreshCw } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { api, photoUrl } from '@/lib/api';
import logo from '@/assets/logo.png';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogClose,
  DialogContent,
  ConfirmDialog,
} from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { formatDate, plural } from '@/lib/format';
import type { IdCardView } from '@/lib/types';
import { downloadBlob } from '@/features/admin/hooks';

/**
 * Staff ID cards [ID cards]. The on-screen card mirrors the printed PDF
 * (server/services/idCardPdf.ts): portrait bank-card size, white, one brand
 * colour. It's always drawn light, like the physical card.
 */

// ---------- data ----------

const useMyIdCard = () =>
  useQuery({
    queryKey: ['idcard', 'me'],
    queryFn: () => api.get<IdCardView>('/people/me/id-card'),
  });

const usePersonIdCard = (id: string) =>
  useQuery({
    queryKey: ['idcard', id],
    queryFn: () => api.get<IdCardView>(`/people/${id}/id-card`),
  });

const fileName = (v: IdCardView) =>
  `ID card ${v.person.staffNumber ?? ''} ${v.person.name}.pdf`.replace(/\s+/g, ' ');

// ---------- the card ----------

const BRAND = '#07689F';
const INK = '#17203D';
const MUTED = '#5D6584';
// Points on the printed card (54 x 85.6 mm = 153 x 243 pt)
const CARD_W = 153.07;
const CARD_H = 242.65;

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

const Face = ({
  width,
  label,
  children,
}: {
  width: number;
  label: string;
  children: (pt: (n: number) => number) => React.ReactNode;
}) => {
  const k = width / CARD_W;
  const pt = (n: number) => n * k;
  return (
    <figure
      aria-label={label}
      className="relative shrink-0 overflow-hidden bg-white shadow-[0_1px_2px_rgb(23_32_61/0.08),0_8px_24px_rgb(23_32_61/0.10)] ring-1 ring-black/5"
      style={{ width, height: CARD_H * k, borderRadius: pt(9), color: INK }}
    >
      {children(pt)}
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0"
        style={{ height: pt(6), background: BRAND }}
      />
    </figure>
  );
};

export const CardFront = ({
  view,
  width = 216,
}: {
  view: IdCardView;
  width?: number;
}) => {
  const p = view.person;
  return (
    <Face width={width} label={`Front of ${p.name}’s ID card`}>
      {(pt) => {
        const text: CSSProperties = { position: 'absolute', left: pt(12), right: pt(12) };
        return (
          <>
            <img
              src={logo}
              alt="StarTech One"
              style={{ position: 'absolute', left: pt(12), top: pt(13), height: pt(12) }}
            />
            <div
              className="absolute overflow-hidden"
              style={{
                left: pt(12),
                right: pt(12),
                top: pt(36),
                height: pt(129),
                borderRadius: pt(8),
                background: '#EAF2F8',
              }}
            >
              {p.photoVersion ? (
                <img
                  src={photoUrl(p._id, p.photoVersion, 'm')}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                <span
                  className="flex size-full items-center justify-center font-bold"
                  style={{ color: BRAND, fontSize: pt(40) }}
                >
                  {initials(p.name)}
                </span>
              )}
            </div>
            <div style={{ ...text, top: pt(175) }}>
              <p
                className="font-bold"
                style={{
                  fontSize: pt(p.name.length > 22 ? 9.5 : 11.5),
                  lineHeight: 1.15,
                }}
              >
                {p.name}
              </p>
              {[p.jobTitle, p.department].filter(Boolean).map((line) => (
                <p
                  key={line}
                  className="truncate"
                  style={{ color: MUTED, fontSize: pt(7.5), marginTop: pt(1.5) }}
                >
                  {line}
                </p>
              ))}
            </div>
            {p.staffNumber ? (
              <p
                className="font-bold"
                style={{
                  ...text,
                  bottom: pt(14),
                  fontSize: pt(7.5),
                  letterSpacing: pt(0.6),
                }}
              >
                {p.staffNumber}
              </p>
            ) : null}
          </>
        );
      }}
    </Face>
  );
};

export const CardBack = ({ view, width = 216 }: { view: IdCardView; width?: number }) => {
  const [svg, setSvg] = useState('');
  const url = view.card?.verifyUrl;
  useEffect(() => {
    if (!url) return;
    let live = true;
    void QRCode.toString(url, {
      type: 'svg',
      margin: 0,
      errorCorrectionLevel: 'M',
      color: { dark: INK, light: '#ffffff' },
    }).then((s) => live && setSvg(s));
    return () => {
      live = false;
    };
  }, [url]);
  return (
    <Face width={width} label={`Back of ${view.person.name}’s ID card`}>
      {(pt) => (
        <div
          className="absolute flex flex-col items-center text-center"
          style={{ left: pt(12), right: pt(12), top: pt(26), fontSize: pt(6.5) }}
        >
          {svg ? (
            <div
              role="img"
              aria-label="QR code to check this card"
              style={{ width: pt(84), height: pt(84) }}
              // Generated locally from the card's own verify link
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <div style={{ width: pt(84), height: pt(84) }} />
          )}
          <p style={{ color: MUTED, marginTop: pt(7) }}>Scan to check this card</p>
          {[
            ['This card belongs to', view.company],
            ['If found, please return to', view.returnAddress],
          ].map(([label, value], i) => (
            <div key={label} style={{ marginTop: pt(i ? 7 : 16) }}>
              <p style={{ color: MUTED }}>{label}</p>
              <p className="font-bold" style={{ marginTop: pt(1.5) }}>
                {value}
              </p>
            </div>
          ))}
          {view.card ? (
            <p
              className="absolute inset-x-0"
              style={{ top: pt(CARD_H - 22 - 26), color: MUTED, fontSize: pt(6) }}
            >
              Issued {formatDate(view.card.issuedAt)}
            </p>
          ) : null}
        </div>
      )}
    </Face>
  );
};

const BothSides = ({ view }: { view: IdCardView }) => (
  <div className="flex flex-wrap justify-center gap-6 bg-surface-2 px-5 py-8 sm:justify-start">
    <CardFront view={view} />
    <CardBack view={view} />
  </div>
);

const OutOfDate = ({ changes, children }: { changes: string[]; children: string }) => (
  <p className="flex gap-2 border-b border-line bg-late-soft/50 px-5 py-3 text-sm">
    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-late" aria-hidden />
    <span>
      {changes.length === 1 && changes[0] === 'photo'
        ? 'The photo changed'
        : `The ${changes.join(', ')} changed`}{' '}
      since this card was issued. {children}
    </span>
  </p>
);

// ---------- staff: Profile ----------

export const MyIdCard = () => {
  const q = useMyIdCard();
  const [asking, setAsking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const download = async (v: IdCardView) => {
    setDownloading(true);
    try {
      downloadBlob(await api.blob('/people/me/id-card.pdf'), fileName(v));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Surface aria-labelledby="idcard">
      <SurfaceHeader
        id="idcard"
        title="ID card"
        action={
          q.data?.card && !q.data.card.changes.length ? (
            <Button size="sm" loading={downloading} onClick={() => download(q.data)}>
              <Download />
              Download
            </Button>
          ) : null
        }
      >
        Show it at the office. HR prints and hands it to you.
      </SurfaceHeader>
      {q.isPending ? (
        <Skeleton className="m-5 h-72" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data.card ? (
        <EmptyState title="Your ID card isn’t ready yet">
          HR issues it when your account is set up. Ask HR if you need it now.
        </EmptyState>
      ) : (
        <>
          {q.data.card.changes.length ? (
            <OutOfDate changes={q.data.card.changes}>
              HR will issue an updated card.
            </OutOfDate>
          ) : null}
          <BothSides view={q.data} />
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
            <span className="text-muted">
              {q.data.card.printedAt
                ? `Printed ${formatDate(q.data.card.printedAt)}`
                : 'Not printed yet'}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
              Lost or damaged?
            </Button>
          </div>
        </>
      )}
      <ReplaceDialog open={asking} onOpenChange={setAsking} />
    </Surface>
  );
};

const ReplaceDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const [reason, setReason] = useState('lost');
  const [details, setDetails] = useState('');
  const send = useMutation({
    mutationFn: () =>
      api.post('/people/me/id-card/replace', { reason, details: details.trim() || null }),
    onSuccess: () => {
      toast.success('Sent to HR. You can follow it on the help desk.');
      setDetails('');
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Ask for a new ID card"
        description="HR gets a help desk ticket and issues you a new card. Your old card stops working once they do."
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              loading={send.isPending}
              onClick={() => send.mutate()}
            >
              Ask HR
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="What happened">
            {(p) => (
              <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="lost">I lost it</option>
                <option value="stolen">It was stolen</option>
                <option value="damaged">It’s damaged</option>
                <option value="other">Something else</option>
              </Select>
            )}
          </Field>
          <Field label="Anything HR should know" hint="Optional">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ---------- HR: person page ----------

const STATUS_LABEL = { active: 'Current', replaced: 'Replaced', revoked: 'Turned off' };

export const PersonIdCard = ({
  personId,
  canManage,
  onAddPhoto,
}: {
  personId: string;
  canManage: boolean;
  onAddPhoto?: () => void;
}) => {
  const qc = useQueryClient();
  const q = usePersonIdCard(personId);
  const [reissuing, setReissuing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const refresh = (data: IdCardView) => {
    qc.setQueryData(['idcard', personId], data);
    void qc.invalidateQueries({ queryKey: ['assets'] });
  };
  const reissue = useMutation({
    mutationFn: () => api.post<IdCardView>(`/people/${personId}/id-card/reissue`, {}),
    onSuccess: (d) => {
      refresh(d);
      setReissuing(false);
      toast.success('New card issued. The old one no longer works.');
    },
    onError: (e) => toast.error(e.message),
  });
  const printed = useMutation({
    mutationFn: () => api.post<IdCardView>(`/people/${personId}/id-card/printed`, {}),
    onSuccess: (d) => {
      refresh(d);
      toast.success('Marked as printed and added to their equipment');
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.isPending) return <Skeleton className="h-80 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const v = q.data;
  const card = v.card;
  const outdated = Boolean(card?.changes.length);
  const left = v.person.status === 'terminated';

  const download = async () => {
    setDownloading(true);
    try {
      downloadBlob(await api.blob(`/people/${personId}/id-card.pdf`), fileName(v));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Surface aria-labelledby="card">
        <SurfaceHeader
          id="card"
          title="ID card"
          action={
            canManage && card ? (
              <div className="flex flex-wrap justify-end gap-2">
                {outdated ? null : (
                  <Button size="sm" loading={downloading} onClick={download}>
                    <Download />
                    Download PDF
                  </Button>
                )}
                {outdated || card.printedAt ? null : (
                  <Button
                    size="sm"
                    loading={printed.isPending}
                    onClick={() => printed.mutate()}
                  >
                    <Printer />
                    Mark as printed
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={outdated ? 'primary' : 'ghost'}
                  onClick={() => setReissuing(true)}
                >
                  <RefreshCw />
                  Reissue
                </Button>
              </div>
            ) : null
          }
        >
          {card
            ? `Version ${card.version}, issued ${formatDate(card.issuedAt)}${card.issuedBy ? ` by ${card.issuedBy}` : ''}. ${card.printedAt ? `Printed ${formatDate(card.printedAt)}.` : 'Not printed yet.'}`
            : left
              ? 'This person has left, so their card is turned off.'
              : 'No card yet.'}
        </SurfaceHeader>
        {outdated ? (
          <OutOfDate changes={card!.changes}>
            Reissue it before printing; the old card stops working.
          </OutOfDate>
        ) : null}
        {!v.person.photoVersion && card ? (
          <p className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3 text-sm">
            <span>No photo yet. Add one before printing.</span>
            {canManage && onAddPhoto ? (
              <Button size="sm" variant="ghost" onClick={onAddPhoto}>
                Add photo
              </Button>
            ) : null}
          </p>
        ) : null}
        {card ? (
          <BothSides view={v} />
        ) : !left && canManage ? (
          <EmptyState
            title="No ID card yet"
            action={
              <Button variant="primary" onClick={() => reissue.mutate()}>
                Issue a card
              </Button>
            }
          >
            Cards are issued automatically for new people. This person was added before
            cards existed.
          </EmptyState>
        ) : null}
      </Surface>

      {v.history && v.history.length > 1 ? (
        <Surface aria-labelledby="card-history">
          <SurfaceHeader id="card-history" title="Card history" />
          <ul className="divide-y divide-line">
            {v.history.map((c) => (
              <li
                key={c._id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"
              >
                <span>
                  Version {c.version}, issued {formatDate(c.issuedAt)}
                  {c.endedAt
                    ? `. Ended ${formatDate(c.endedAt)}${c.endReason ? ` (${c.endReason.toLowerCase()})` : ''}`
                    : ''}
                </span>
                <Badge tone={c.status === 'active' ? 'ontime' : 'neutral'}>
                  {STATUS_LABEL[c.status]}
                </Badge>
              </li>
            ))}
          </ul>
        </Surface>
      ) : null}

      <ConfirmDialog
        open={reissuing}
        onOpenChange={setReissuing}
        title="Issue a new card?"
        description="The new card uses their current details and photo. The current card and its QR code stop working straight away."
        confirmLabel="Issue new card"
        loading={reissue.isPending}
        onConfirm={() => reissue.mutate()}
      />
    </div>
  );
};

// ---------- HR: batch printing ----------

interface ToPrint {
  staff: IdCardView['person'];
  card: { _id: string; version: number; issuedAt: string };
  changes: string[];
}

export const PrintCardsDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['idcard', 'to-print'],
    queryFn: async () => (await api.get<{ cards: ToPrint[] }>('/people/id-cards')).cards,
    enabled: open,
  });
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [downloaded, setDownloaded] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = q.data?.filter((c) => !c.changes.length) ?? [];
  const selected = chosen ?? new Set(ready.slice(0, 45).map((c) => c.staff._id));

  useEffect(() => {
    if (!open) {
      setChosen(null);
      setDownloaded(null);
    }
  }, [open]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else if (next.size < 45) next.add(id);
    setChosen(next);
  };

  const download = async () => {
    const ids = [...selected];
    setBusy(true);
    try {
      downloadBlob(
        await api.blob('/people/id-cards/sheet.pdf', { ids: ids.join(',') }),
        `ID cards (${ids.length}).pdf`,
      );
      setDownloaded(ids);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const markAll = async () => {
    if (!downloaded) return;
    setBusy(true);
    let done = 0;
    for (const id of downloaded) {
      try {
        await api.post(`/people/${id}/id-card/printed`, {});
        done += 1;
      } catch {
        // Keep going; the count says how many worked
      }
    }
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ['idcard'] });
    void qc.invalidateQueries({ queryKey: ['assets'] });
    toast.success(`${plural(done, 'card')} marked as printed`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Print ID cards"
        description="An A4 sheet with up to 9 cards per page and cut marks. Print it double-sided, flipping on the long edge; the backs line up behind the fronts."
        className="sm:w-[min(36rem,calc(100vw-2rem))]"
        footer={
          downloaded ? (
            <>
              <DialogClose asChild>
                <Button>Not yet</Button>
              </DialogClose>
              <Button variant="primary" loading={busy} onClick={markAll}>
                Mark {plural(downloaded.length, 'card')} as printed
              </Button>
            </>
          ) : (
            <>
              <DialogClose asChild>
                <Button>Cancel</Button>
              </DialogClose>
              <Button
                variant="primary"
                loading={busy}
                disabled={!selected.size}
                onClick={download}
              >
                <Download />
                Download sheet ({selected.size})
              </Button>
            </>
          )
        }
      >
        {downloaded ? (
          <p className="text-sm">
            Once the cards are printed and cut, mark them as printed. Each one is added to
            the person’s equipment.
          </p>
        ) : q.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data.length ? (
          <EmptyState title="Every card is printed" className="px-0">
            New people’s cards appear here until they’re printed.
          </EmptyState>
        ) : (
          <ul className="-mx-1 flex flex-col">
            {q.data.map((c) => {
              const out = c.changes.length > 0;
              return (
                <li key={c.card._id}>
                  <label
                    className={`flex items-center gap-3 rounded-md px-1 py-2 ${out ? 'opacity-60' : 'cursor-pointer hover:bg-ink/[0.03]'}`}
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--adire)]"
                      disabled={out}
                      checked={!out && selected.has(c.staff._id)}
                      onChange={() => toggle(c.staff._id)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-[560]">{c.staff.name}</span>
                      <span className="truncate text-xs text-muted">
                        {[c.staff.staffNumber, c.staff.department]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </span>
                    {out ? (
                      <Badge tone="late">Reissue first</Badge>
                    ) : !c.staff.photoVersion ? (
                      <Badge>No photo</Badge>
                    ) : null}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
};
