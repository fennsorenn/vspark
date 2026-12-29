/**
 * "Edit look" beside an element's look chooser (ux-layout plan, LOOKS-1):
 * it opens the look editor on the element's look with the element as the
 * trail's start, and is not shown for Custom or None. The single-colours
 * toggle keeps its count while open (LOOKS-13).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, userEvent } from './helpers/render';
import { DialogProvider } from '../src/components/DialogProvider';
import { useLookEditStore } from '../src/store/lookEditStore';
import { useSelectionStore } from '../src/store/selectionStore';

let effLook: Record<string, unknown> | null = null;
vi.mock('../src/components/looks/LookView', () => ({
  useEffectiveLook: () => ({ look: effLook, resolved: [] }),
}));
vi.mock('../src/components/looks/LookPicker', async (orig) => ({
  ...(await orig<typeof import('../src/components/looks/LookPicker')>()),
  LookPicker: () => <span />,
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/looks')>()),
  useLooks: () => [],
  useThemes: () => [],
}));

const { LookSection } = await import('../src/components/looks/LookSection');
const { ColourSetSection } =
  await import('../src/components/looks/ColourSetSection');
const { useProjectStore } = await import('../src/store/projectStore');
const { resetFoldsForTests } = await import('../src/lib/folds');

const renderSection = (none = false) =>
  renderWithProviders(
    <DialogProvider>
      <LookSection
        kind="text"
        lookRef={effLook ? { id: 'outline' } : undefined}
        own={{}}
        name="Live Title"
        vsPrefix="vs-text"
        onPick={() => {}}
        onWrite={() => {}}
        onPreview={() => {}}
        onNone={none ? () => {} : undefined}
        origin={{ kind: 'compose_layer', id: 'title1' }}
      />
    </DialogProvider>
  );

describe('Edit look (LOOKS-1)', () => {
  beforeEach(() => {
    effLook = { id: 'outline', themeId: 't1', kind: 'text', name: 'Outline' };
    useSelectionStore.setState({ selectedComposeLayerId: 'title1' });
    useLookEditStore.setState({ lookEditing: null });
  });

  it('opens the look with the element as origin, keeping the selection', async () => {
    const { container } = renderSection();
    const btn = container.querySelector('.vs-text-edit-look')!;
    expect(btn.textContent).toBe('Edit look');
    await userEvent.setup().click(btn);
    expect(useLookEditStore.getState().lookEditing).toEqual({
      origin: { kind: 'compose_layer', id: 'title1' },
      trail: [{ kind: 'look', id: 'outline' }],
    });
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('title1');
  });

  it('is not shown for Custom (own code) or None', () => {
    effLook = null;
    expect(
      renderSection().container.querySelector('.vs-look-edit-look')
    ).toBeNull();
    expect(
      renderSection(true).container.querySelector('.vs-look-edit-look')
    ).toBeNull();
  });
});

describe('single colours toggle (LOOKS-13)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFoldsForTests();
  });

  it('keeps the count of changed colours while open', async () => {
    const layer = {
      id: 'l1',
      kind: 'text',
      name: 'L',
      config: { colours: { id: null, vars: { accent: '#ff0000' } } },
    } as never;
    const { container } = renderWithProviders(
      <ColourSetSection layer={layer} commit={() => {}} />
    );
    const toggle = container.querySelector('.vs-layer-colours-single')!;
    // Open by default when it has single colours.
    expect(toggle.textContent).toBe('Hide single colours (1 changed)');
    await userEvent.setup().click(toggle);
    expect(toggle.textContent).toBe('Change single colours (1 changed)');
  });
});
