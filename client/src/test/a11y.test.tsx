import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';

/** A dialog opened from state, as most pages do (no DialogTrigger). */
const Opener = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Archive
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Archive this?"
        description="You can restore it later."
        confirmLabel="Archive it"
        onConfirm={() => setOpen(false)}
      />
    </>
  );
};

describe('accessibility [Phase 4]', () => {
  it('returns focus to the opener when a dialog closes (WCAG 2.4.3)', async () => {
    render(<Opener />);
    const user = userEvent.setup();
    const opener = screen.getByRole('button', { name: 'Archive' });
    await user.click(opener);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('keeps badges on one line so they never overflow their pill', () => {
    render(<Badge>Overtime 1 h 20 min, waiting</Badge>);
    expect(screen.getByText(/Overtime/)).toHaveClass('whitespace-nowrap');
  });
});
