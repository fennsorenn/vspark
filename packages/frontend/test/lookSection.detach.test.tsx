/**
 * Leaving a look for own code ("Detach and edit code…", or Custom in the
 * chooser) asks first, because the element stops following the look (U115).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';
import { DialogProvider } from '../src/components/DialogProvider';

let effLook: Record<string, unknown> | null = null;
vi.mock('../src/components/looks/LookView', () => ({
  useEffectiveLook: () => ({ look: effLook, resolved: [] }),
}));
vi.mock('../src/components/looks/LookPicker', async (orig) => ({
  ...(await orig<typeof import('../src/components/looks/LookPicker')>()),
  LookPicker: ({ onPick }: { onPick: (id: string | null) => void }) => (
    <button className="pick-custom" onClick={() => onPick(null)}>
      custom
    </button>
  ),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));

const { LookSection } = await import('../src/components/looks/LookSection');

const onPick = vi.fn();
const renderSection = () =>
  renderWithProviders(
    <DialogProvider>
      <LookSection
        kind="frame"
        lookRef={effLook ? { id: 'wood' } : undefined}
        own={{}}
        name="Box"
        vsPrefix="vs-frame"
        onPick={onPick}
        onWrite={() => {}}
        onPreview={() => {}}
      />
    </DialogProvider>
  );

describe('LookSection detach (U115)', () => {
  beforeEach(() => {
    onPick.mockClear();
    effLook = { id: 'wood', themeId: 't1', kind: 'frame', name: 'Wood' };
  });

  it('Detach and edit code asks first; Cancel keeps the look', async () => {
    const user = userEvent.setup();
    const { container } = renderSection();
    const btn = container.querySelector('.vs-frame-edit-code')!;
    expect(btn.textContent).toBe('Detach and edit code…');
    await user.click(btn);
    expect(document.body.textContent).toContain('stops following “Wood”');
    await user.click(document.querySelector('.vs-dialog-cancel')!);
    expect(onPick).not.toHaveBeenCalled();
    await user.click(btn);
    await user.click(document.querySelector('.vs-dialog-confirm')!);
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(null));
  });

  it('picking Custom in the chooser asks the same', async () => {
    const user = userEvent.setup();
    const { container } = renderSection();
    await user.click(container.querySelector('.pick-custom')!);
    expect(document.querySelector('[role="alertdialog"]')).toBeTruthy();
    await user.click(document.querySelector('.vs-dialog-confirm')!);
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(null));
  });

  it('already custom: no question', async () => {
    effLook = null;
    const user = userEvent.setup();
    const { container } = renderSection();
    await user.click(container.querySelector('.pick-custom')!);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(onPick).toHaveBeenCalledWith(null);
  });
});
