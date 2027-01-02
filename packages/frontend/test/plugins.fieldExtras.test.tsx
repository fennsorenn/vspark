/**
 * Plugin field controls in the editor: a status circle from a plugin_status
 * document, buttons that run the plugin's command with the form's values,
 * returned audio played in this tab (whatever the sound switch says), errors
 * as toasts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginCommandReply, PluginStatusDoc } from '@vspark/shared/types';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { useToastStore } from '../src/store/toastStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const sent: unknown[] = [];
let reply: PluginCommandReply = { ok: true };
vi.mock('../src/mesh/pluginCommands', () => ({
  runPluginCommand: vi.fn(async (cmd: unknown) => {
    sent.push(cmd);
    return reply;
  }),
}));
const played: unknown[] = [];
vi.mock('../src/mesh/soundCues', () => ({
  playSoundCue: vi.fn((cue: unknown) => {
    played.push(cue);
    return null;
  }),
}));

const { PluginFieldExtras } =
  await import('../src/components/editor/PluginFieldExtras');

const v = (n: number) => ({ v: { t: n, c: 0, n: 'seed' } });
const status = (doc: Omit<PluginStatusDoc, 'id' | 'pluginId'>, n = 1) =>
  loadDoc(
    typedCollection<Record<string, unknown>>(testPeer(), 'plugin_status'),
    { id: `demo:${doc.statusId}`, pluginId: 'demo', ...doc } as never,
    v(n)
  );

const values = { voice: 'anna', speed: 1 };
const render = (over: Partial<Parameters<typeof PluginFieldExtras>[0]> = {}) =>
  renderWithProviders(
    <PluginFieldExtras
      extras={{
        status: (read) => `voice:${String(read('voice'))}`,
        buttons: [
          { id: 'test', icon: 'play', label: 'button.test' },
          { id: 'hidden', icon: 'refresh', label: 'x', when: () => false },
        ],
      }}
      pluginId="demo"
      projectId="p1"
      read={(k) => values[k as keyof typeof values]}
      values={() => values}
      labelOf={(b) => `tip ${b.id}`}
      {...over}
    />
  );

beforeEach(() => {
  sent.length = 0;
  played.length = 0;
  reply = { ok: true };
  useToastStore.getState().clear();
});

describe('PluginFieldExtras', () => {
  it('shows nothing for a field without a plugin, project or extras', () => {
    expect(render({ pluginId: undefined }).container.innerHTML).toBe('');
    expect(render({ projectId: undefined }).container.innerHTML).toBe('');
    expect(render({ extras: {} }).container.innerHTML).toBe('');
  });

  it('shows the buttons that apply; the circle only once the status exists', () => {
    const { container } = render();
    expect(container.querySelector('.vs-plugin-field-status')).toBeNull();
    expect(container.querySelectorAll('.vs-plugin-field-button')).toHaveLength(
      1
    );
    expect(
      container
        .querySelector('.vs-plugin-field-button-test')!
        .getAttribute('title')
    ).toBe('tip test');
  });

  it('shows the status of the selected value, with its progress', async () => {
    status({ statusId: 'voice:anna', state: 'busy', progress: 0.42 });
    status({ statusId: 'voice:other', state: 'ready' }, 2);
    const { container } = render();
    const circle = container.querySelector('.vs-plugin-field-status')!;
    expect(circle.className).toContain('vs-plugin-field-status-busy');
    expect(circle.getAttribute('title')).toContain('42');
    expect((circle as HTMLButtonElement).disabled).toBe(true);
  });

  it('runs the status action on click (download now)', async () => {
    status({ statusId: 'voice:anna', state: 'missing', action: 'download' });
    const user = userEvent.setup();
    const { container } = render();
    await user.click(
      container.querySelector('.vs-plugin-field-status-missing')!
    );
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      pluginId: 'demo',
      command: 'download',
      projectId: 'p1',
      values,
    });
  });

  it('plays returned audio in this tab', async () => {
    reply = {
      ok: true,
      audio: { $blob: 'h', mime: 'audio/wav', size: 3 },
      volume: 0.5,
    };
    const user = userEvent.setup();
    const { container } = render();
    await user.click(container.querySelector('.vs-plugin-field-button-test')!);
    await waitFor(() => expect(played).toHaveLength(1));
    expect(sent[0]).toMatchObject({ command: 'test', values });
    expect(played[0]).toMatchObject({
      projectId: 'p1',
      audio: { $blob: 'h' },
      volume: 0.5,
    });
  });

  it('shows a refusal as an error toast', async () => {
    reply = { ok: false, error: 'unknown_command' };
    const user = userEvent.setup();
    const { container } = render();
    await user.click(container.querySelector('.vs-plugin-field-button-test')!);
    await waitFor(() =>
      expect(useToastStore.getState().toasts).toHaveLength(1)
    );
    expect(useToastStore.getState().toasts[0]).toMatchObject({ kind: 'error' });
    expect(useToastStore.getState().toasts[0]!.message).toContain('up to date');
    expect(played).toHaveLength(0);
  });
});
