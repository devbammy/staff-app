import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { homeFor } from '@/components/shell/nav';
import { useSession } from '@/features/auth/session';

export const NotFound = () => {
  const { data: session } = useSession();
  return (
    <div className="flex max-w-prose flex-col items-start gap-3 py-10">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-muted">
        This link doesn’t go anywhere. It may be from an older version of the app, or
        mistyped.
      </p>
      <Button asChild variant="primary">
        <Link to={session ? homeFor(session) : '/login'}>Go to your home page</Link>
      </Button>
    </div>
  );
};
