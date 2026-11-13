import { useEffect, useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { AuthLayout } from './AuthLayout';
import { useChangePassword, useSession, useSignIn, useVerifyTwoFactor } from './session';
import type { Session } from '@/lib/types';
import { homeFor } from '@/components/shell/nav';

// Mirrors the server rule (validation/authSchemas.ts)
const newPassword = z
  .string()
  .min(8, 'Use at least 8 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

const PasswordInput = (props: React.ComponentProps<typeof Input>) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className="pr-11" />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-ink"
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
};

const FormError = ({ message }: { message?: string }) =>
  message ? (
    <p
      role="alert"
      className="rounded-control bg-absent-soft px-3 py-2.5 text-sm text-absent"
    >
      {message}
    </p>
  ) : null;

// ---------- Sign in ----------
const signInSchema = z.object({
  email: z.string().trim().min(1, 'Enter your work email').email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

export const SignInPage = () => {
  const { data: session } = useSession();
  const signIn = useSignIn();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const form = useForm<z.infer<typeof signInSchema>>({
    resolver: zodResolver(signInSchema),
  });
  const [needsCode, setNeedsCode] = useState(false);

  useEffect(() => {
    if (params.get('expired'))
      toast.info('Your session ended. Sign in again to continue.');
  }, [params]);

  if (session) {
    const from = (location.state as { from?: string } | null)?.from;
    return (
      <Navigate
        to={session.mustChangePassword ? '/change-password' : from || homeFor(session)}
        replace
      />
    );
  }

  const arrive = (s: Session) => {
    toast.success(`Welcome, ${s.user.name.split(' ')[0]}`);
    navigate(s.mustChangePassword ? '/change-password' : homeFor(s), {
      replace: true,
    });
  };

  const onSubmit = form.handleSubmit((values) =>
    signIn.mutate(values, {
      onSuccess: (res) => {
        if (res.twoFactorRequired) setNeedsCode(true);
        else arrive(res);
      },
    }),
  );

  if (needsCode)
    return (
      <CodeStep
        onDone={arrive}
        onRestart={() => {
          setNeedsCode(false);
          signIn.reset();
          form.setValue('password', '');
        }}
      />
    );

  const { errors } = form.formState;
  return (
    <AuthLayout title="Sign in" description="Use your StarTech work email.">
      <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
        <FormError message={signIn.error?.message} />
        <Field label="Work email" error={errors.email?.message}>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="username"
              inputMode="email"
              {...form.register('email')}
            />
          )}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {(p) => (
            <PasswordInput
              {...p}
              autoComplete="current-password"
              {...form.register('password')}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={signIn.isPending}>
          Sign in
        </Button>
        <Link to="/forgot-password" className="text-sm text-adire hover:underline">
          Forgot your password?
        </Link>
      </form>
    </AuthLayout>
  );
};

/** Second step: a code from the authenticator app, or a recovery code. */
const CodeStep = ({
  onDone,
  onRestart,
}: {
  onDone: (s: Session) => void;
  onRestart: () => void;
}) => {
  const verify = useVerifyTwoFactor();
  const [recovery, setRecovery] = useState(false);
  const form = useForm<{ code: string }>({
    resolver: zodResolver(z.object({ code: z.string().trim().min(6, 'Enter the code') })),
  });
  const timedOut =
    verify.error instanceof ApiError &&
    verify.error.status === 401 &&
    /timed out/i.test(verify.error.message);
  const onSubmit = form.handleSubmit((v) => verify.mutate(v, { onSuccess: onDone }));
  return (
    <AuthLayout
      title="Enter your code"
      description={
        recovery
          ? 'Type one of the recovery codes you saved when you set up two-step sign-in. Each works once.'
          : 'Open your authenticator app and type the 6-digit code for StarTech Staff.'
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
        <FormError message={verify.error?.message} />
        <Field
          label={recovery ? 'Recovery code' : 'Code'}
          error={form.formState.errors.code?.message}
        >
          {(p) => (
            <Input
              {...p}
              autoFocus
              autoComplete="one-time-code"
              inputMode={recovery ? 'text' : 'numeric'}
              placeholder={recovery ? 'XXXXX-XXXXX' : '123456'}
              maxLength={recovery ? 20 : 6}
              {...form.register('code')}
            />
          )}
        </Field>
        {timedOut ? (
          <Button type="button" variant="primary" size="lg" onClick={onRestart}>
            Enter your password again
          </Button>
        ) : (
          <Button type="submit" variant="primary" size="lg" loading={verify.isPending}>
            Continue
          </Button>
        )}
        <div className="flex flex-wrap justify-between gap-3 text-sm">
          <button
            type="button"
            className="text-adire hover:underline"
            onClick={() => {
              setRecovery((r) => !r);
              form.reset({ code: '' });
              verify.reset();
            }}
          >
            {recovery ? 'Use a code from the app' : 'Use a recovery code'}
          </button>
          <button
            type="button"
            className="text-muted hover:underline"
            onClick={onRestart}
          >
            Back to sign in
          </button>
        </div>
      </form>
    </AuthLayout>
  );
};

// ---------- Forgot password ----------
export const ForgotPasswordPage = () => {
  const [sent, setSent] = useState(false);
  const form = useForm<{ email: string }>({
    resolver: zodResolver(
      z.object({ email: z.string().trim().email('Enter a valid email') }),
    ),
  });
  const onSubmit = form.handleSubmit(async ({ email }) => {
    try {
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    } catch (error) {
      form.setError('root', { message: (error as Error).message });
    }
  });

  if (sent) {
    return (
      <AuthLayout
        title="Check your email"
        description="If that email belongs to a StarTech account, a reset link is on its way. It works for one hour."
      >
        <Link to="/login" className="text-sm text-adire hover:underline">
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout
      title="Reset your password"
      description="We'll email you a link to set a new one."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
        <FormError message={form.formState.errors.root?.message} />
        <Field label="Work email" error={form.formState.errors.email?.message}>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="username"
              {...form.register('email')}
            />
          )}
        </Field>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={form.formState.isSubmitting}
        >
          Email me a reset link
        </Button>
        <Link to="/login" className="text-sm text-adire hover:underline">
          Back to sign in
        </Link>
      </form>
    </AuthLayout>
  );
};

// ---------- Reset password (from the email link) ----------
export const ResetPasswordPage = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const schema = z
    .object({ newPassword, confirm: z.string() })
    .refine((v) => v.newPassword === v.confirm, {
      path: ['confirm'],
      message: "Passwords don't match",
    });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const onSubmit = form.handleSubmit(async ({ newPassword: pw }) => {
    try {
      await api.post('/auth/reset-password', { token, newPassword: pw });
      toast.success('Password updated. Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (error) {
      form.setError('root', { message: (error as Error).message });
    }
  });
  const { errors } = form.formState;
  return (
    <AuthLayout
      title="Set a new password"
      description="At least 8 characters, with a letter and a number."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
        <FormError
          message={
            !token
              ? 'This reset link is incomplete. Request a new one.'
              : errors.root?.message
          }
        />
        <Field label="New password" error={errors.newPassword?.message}>
          {(p) => (
            <PasswordInput
              {...p}
              autoComplete="new-password"
              {...form.register('newPassword')}
            />
          )}
        </Field>
        <Field label="Confirm new password" error={errors.confirm?.message}>
          {(p) => (
            <PasswordInput
              {...p}
              autoComplete="new-password"
              {...form.register('confirm')}
            />
          )}
        </Field>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={form.formState.isSubmitting}
          disabled={!token}
        >
          Set password
        </Button>
        <Link to="/forgot-password" className="text-sm text-adire hover:underline">
          Request a new link
        </Link>
      </form>
    </AuthLayout>
  );
};

// ---------- Change password (forced on first sign-in, or by choice) ----------
export const ChangePasswordPage = () => {
  const { data: session } = useSession();
  const change = useChangePassword();
  const navigate = useNavigate();
  const schema = z
    .object({
      currentPassword: z.string().min(1, 'Enter your current password'),
      newPassword,
      confirm: z.string(),
    })
    .refine((v) => v.newPassword === v.confirm, {
      path: ['confirm'],
      message: "Passwords don't match",
    });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  if (!session) return <Navigate to="/login" replace />;
  const forced = session.mustChangePassword;

  const onSubmit = form.handleSubmit(({ currentPassword, newPassword: pw }) =>
    change.mutate(
      { currentPassword, newPassword: pw },
      {
        onSuccess: (s) => {
          toast.success('Password changed');
          navigate(homeFor(s), { replace: true });
        },
      },
    ),
  );
  const { errors } = form.formState;
  return (
    <AuthLayout
      title={forced ? 'Choose your own password' : 'Change password'}
      description={
        forced
          ? 'Your account was set up with a temporary password. Replace it to continue.'
          : 'At least 8 characters, with a letter and a number.'
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
        <FormError
          message={change.error instanceof ApiError ? change.error.message : undefined}
        />
        <Field
          label={forced ? 'Temporary password' : 'Current password'}
          error={errors.currentPassword?.message}
        >
          {(p) => (
            <PasswordInput
              {...p}
              autoComplete="current-password"
              {...form.register('currentPassword')}
            />
          )}
        </Field>
        <Field
          label="New password"
          hint="At least 8 characters, with a letter and a number."
          error={errors.newPassword?.message}
        >
          {(p) => (
            <PasswordInput
              {...p}
              autoComplete="new-password"
              {...form.register('newPassword')}
            />
          )}
        </Field>
        <Field label="Confirm new password" error={errors.confirm?.message}>
          {(p) => (
            <PasswordInput
              {...p}
              autoComplete="new-password"
              {...form.register('confirm')}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={change.isPending}>
          Save new password
        </Button>
      </form>
    </AuthLayout>
  );
};
