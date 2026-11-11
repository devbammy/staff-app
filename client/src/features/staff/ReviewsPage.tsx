import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatDate, periodLabel } from '@/lib/format';
import { Rating } from '@/components/ui/rating';

export interface Review {
  _id: string;
  rating: number;
  comments?: string;
  period: string;
  reviewer?: string;
  createdAt: string;
  staff?: { _id: string; name: string; department?: { name: string } | null } | string;
}

export const ReviewsPage = () => {
  const reviews = useQuery({
    queryKey: ['reviews', 'mine'],
    queryFn: async () =>
      (await api.get<{ reviews: Review[] }>('/review/my-reviews')).reviews,
  });

  return (
    <>
      <PageHeader
        title="Reviews"
        description="Performance reviews from HR, newest first."
      />
      <Surface>
        {reviews.isPending ? (
          <div className="p-5">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : reviews.isError ? (
          <ErrorNote error={reviews.error} onRetry={() => reviews.refetch()} />
        ) : !reviews.data.length ? (
          <EmptyState title="No reviews yet">
            Your reviews appear here after each review period.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {reviews.data.map((r) => (
              <li key={r._id} className="flex flex-col gap-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-[560]">{periodLabel(r.period)}</p>
                  <Rating value={r.rating} />
                </div>
                {r.comments ? (
                  <p className="max-w-prose whitespace-pre-line">{r.comments}</p>
                ) : null}
                <p className="text-xs text-muted">Reviewed {formatDate(r.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Surface>
    </>
  );
};
