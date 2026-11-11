/** Five fixed marks; filled marks are the score. Text gives the number for screen readers. */
export const Rating = ({ value }: { value: number }) => (
  <span className="inline-flex items-center gap-2">
    <span className="flex gap-1" aria-hidden>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`h-2 w-5 rounded-full ${i <= value ? 'bg-adire' : 'bg-ink/10'}`}
        />
      ))}
    </span>
    <span className="text-sm tabular">{value} of 5</span>
  </span>
);
