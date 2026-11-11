// TEMPORARY (Phase 2B): stands in for screens not yet rebuilt. Removed when
// the last screen lands; see TASKS.md.
export const Placeholder = ({ title }: { title: string }) => (
  <div className="flex flex-col gap-2">
    <h1 className="text-2xl font-bold">{title}</h1>
    <p className="text-muted">This screen is being rebuilt.</p>
  </div>
);
