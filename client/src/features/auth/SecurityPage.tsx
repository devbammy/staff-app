import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatDate } from '@/lib/format';

interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

const STATUS_KEY = ['two-factor'] as const;

const useTwoFactorStatus = () =>
  useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => api.get<TwoFactorStatus & { success: boolean }>('/auth/2fa'),
  });

const useRefresh = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: STATUS_KEY });
    qc.invalidateQueries({ queryKey: ['session'] });
  };
};

/** Two-step sign-in with an authenticator app [Phase 4]. */
export const SecurityPage = () => {
  const [params] = useSearchParams();
  const q = useTwoFactorStatus();
  return (
    <>
      <PageHeader
        title="Sign-in security"
        description="Two-step sign-in asks for a code from your phone after your password, so a stolen password isn’t enough."
      />
      {params.get('required') && !q.data?.enabled ? (
        <p
          role="alert"
          className="mb-6 max-w-prose rounded-control bg-late-soft px-4 py-3 text-sm"
        >
          Your company requires two-step sign-in for admin pages. Set it up below to
          continue.
        </p>
      ) : null}
      <div className="flex max-w-2xl flex-col gap-6">
        {q.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : q.error ? (
          <Surface>
            <ErrorNote error={q.error} onRetry={() => q.refetch()} />
          </Surface>
        ) : q.data.enabled ? (
          <EnabledPanel status={q.data} />
        ) : (
          <SetupPanel />
        )}
      </div>
    </>
  );
};

const RecoveryCodes = ({ codes, onDone }: { codes: string[]; onDone: () => void }) => {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      toast.success('Recovery codes copied');
    } catch {
      toast.error('Couldn’t copy. Select the codes and copy them yourself.');
    }
  };
  return (
    <Surface aria-labelledby="recovery-title">
      <SurfaceHeader id="recovery-title" title="Save your recovery codes">
        If you lose your phone, each code signs you in once. They won’t be shown again.
      </SurfaceHeader>
      <div className="flex flex-col gap-4 px-5 py-4">
        <ul
          className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-sm tabular-nums"
          aria-label="Recovery codes"
        >
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button onClick={copy}>Copy codes</Button>
          <Button variant="primary" onClick={onDone}>
            I’ve saved them
          </Button>
        </div>
      </div>
    </Surface>
  );
};

const SetupPanel = () => {
  const refresh = useRefresh();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [svg, setSvg] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);

  const begin = useMutation({
    mutationFn: () => api.post<{ secret: string; uri: string }>('/auth/2fa/setup'),
    onSuccess: setSetup,
  });
  const enable = useMutation({
    mutationFn: () =>
      api.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code: code.trim() }),
    onSuccess: (r) => setCodes(r.recoveryCodes),
  });

  useEffect(() => {
    if (!setup) return;
    let cancelled = false;
    QRCode.toString(setup.uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      .then((s) => !cancelled && setSvg(s))
      .catch(() => setSvg(''));
    return () => {
      cancelled = true;
    };
  }, [setup]);

  if (codes)
    return (
      <RecoveryCodes
        codes={codes}
        onDone={() => {
          toast.success('Two-step sign-in is on');
          refresh();
        }}
      />
    );

  if (!setup)
    return (
      <Surface>
        <div className="flex flex-col items-start gap-3 px-5 py-5">
          <p className="font-[560]">Two-step sign-in is off</p>
          <p className="max-w-prose text-sm text-muted">
            You’ll need an authenticator app such as Google Authenticator, Microsoft
            Authenticator or 1Password.
          </p>
          {begin.error ? <ErrorNote error={begin.error} /> : null}
          <Button
            variant="primary"
            loading={begin.isPending}
            onClick={() => begin.mutate()}
          >
            Set up two-step sign-in
          </Button>
        </div>
      </Surface>
    );

  return (
    <Surface aria-labelledby="setup-title">
      <SurfaceHeader id="setup-title" title="Scan with your authenticator app" />
      <form
        className="flex flex-col gap-5 px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault();
          enable.mutate();
        }}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          {svg ? (
            <div
              className="size-44 shrink-0 rounded-control bg-white p-2"
              role="img"
              aria-label="QR code for your authenticator app"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <Skeleton className="size-44" />
          )}
          <div className="flex min-w-0 flex-col gap-2 text-sm">
            <p>Can’t scan? Add an account in the app and type this key:</p>
            <code className="break-all rounded-control bg-ink/5 px-2.5 py-2 font-mono tracking-wider">
              {setup.secret.match(/.{1,4}/g)?.join(' ')}
            </code>
          </div>
        </div>
        <Field
          label="Code from the app"
          hint="Six digits. It changes every 30 seconds."
          error={enable.error?.message}
        >
          {(p) => (
            <Input
              {...p}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              className="max-w-40"
            />
          )}
        </Field>
        <div>
          <Button
            type="submit"
            variant="primary"
            loading={enable.isPending}
            disabled={code.trim().length < 6}
          >
            Turn on
          </Button>
        </div>
      </form>
    </Surface>
  );
};

const EnabledPanel = ({ status }: { status: TwoFactorStatus }) => {
  const refresh = useRefresh();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [newCode, setNewCode] = useState('');
  const [password, setPassword] = useState('');
  const [offCode, setOffCode] = useState('');

  const regenerate = useMutation({
    mutationFn: () =>
      api.post<{ recoveryCodes: string[] }>('/auth/2fa/recovery-codes', {
        code: newCode.trim(),
      }),
    onSuccess: (r) => {
      setNewCode('');
      setCodes(r.recoveryCodes);
    },
  });
  const disable = useMutation({
    mutationFn: () => api.post('/auth/2fa/disable', { password, code: offCode.trim() }),
    onSuccess: () => {
      toast.success('Two-step sign-in is off');
      refresh();
    },
  });

  if (codes)
    return (
      <RecoveryCodes
        codes={codes}
        onDone={() => {
          setCodes(null);
          refresh();
        }}
      />
    );

  return (
    <>
      <Surface>
        <div className="flex items-start gap-3 px-5 py-5">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-present" aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="font-[560]">Two-step sign-in is on</p>
            <p className="text-sm text-muted">
              {status.enabledAt ? `Since ${formatDate(status.enabledAt)}. ` : ''}
              {status.recoveryCodesLeft} recovery code
              {status.recoveryCodesLeft === 1 ? '' : 's'} left.
            </p>
          </div>
        </div>
      </Surface>

      <Surface aria-labelledby="regen-title">
        <SurfaceHeader id="regen-title" title="New recovery codes">
          Your old codes stop working.
        </SurfaceHeader>
        <form
          className="flex flex-wrap items-end gap-3 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            regenerate.mutate();
          }}
        >
          <Field label="Code from the app" error={regenerate.error?.message}>
            {(p) => (
              <Input
                {...p}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="max-w-40"
              />
            )}
          </Field>
          <Button
            type="submit"
            loading={regenerate.isPending}
            disabled={newCode.trim().length < 6}
          >
            Make new codes
          </Button>
        </form>
      </Surface>

      <Surface aria-labelledby="off-title">
        <SurfaceHeader id="off-title" title="Turn off two-step sign-in">
          Your account will be protected by your password alone.
        </SurfaceHeader>
        <form
          className="flex flex-col gap-4 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            disable.mutate();
          }}
        >
          {disable.error ? (
            <p role="alert" className="text-sm text-absent">
              {disable.error.message}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Password">
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
            <Field label="Code from the app or a recovery code">
              {(p) => (
                <Input
                  {...p}
                  autoComplete="one-time-code"
                  value={offCode}
                  onChange={(e) => setOffCode(e.target.value)}
                  maxLength={20}
                />
              )}
            </Field>
          </div>
          <div>
            <Button
              type="submit"
              variant="danger"
              loading={disable.isPending}
              disabled={!password || offCode.trim().length < 6}
            >
              Turn off
            </Button>
          </div>
        </form>
      </Surface>
    </>
  );
};
