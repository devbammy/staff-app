import { cn } from '@/lib/cn';
import logo from '@/assets/logo.png';

/** Company logo (already includes "StarTechOne") + the product name. */
export const Brand = ({
  className,
  onDark,
}: {
  className?: string;
  onDark?: boolean;
}) => (
  <span className={cn('flex items-center gap-3', className)}>
    <img
      src={logo}
      alt="StarTech One"
      className={cn('h-7 w-auto', onDark && 'rounded bg-white/95 p-0.5')}
    />
    <span
      className={cn(
        'border-l pl-3 font-bold',
        onDark ? 'border-white/30' : 'border-line',
      )}
    >
      Staff
    </span>
  </span>
);
