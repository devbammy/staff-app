/**
 * A monthly check-in (quick 1–5 rating from HR). The staff screen moved to
 * features/performance (MyPerformancePage) in [3.5]; the type stays here
 * for the admin check-ins tab.
 */
export interface Review {
  _id: string;
  rating: number;
  comments?: string;
  period: string;
  reviewer?: string;
  createdAt: string;
  staff?: { _id: string; name: string; department?: { name: string } | null } | string;
}
