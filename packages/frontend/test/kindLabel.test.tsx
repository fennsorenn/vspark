/**
 * A look kind's shown name: frames and widget types by their names; a widget
 * type nobody registered (a theme's look for a plugin that is not installed)
 * by its plugin, marked as not installed.
 */
import { describe, expect, it } from 'vitest';
import { renderWithProviders, screen } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { useKindLabel } from '../src/components/looks/LookPicker';

function Labels({ kinds }: { kinds: string[] }) {
  const label = useKindLabel();
  return (
    <ul>
      {kinds.map((k) => (
        <li key={k}>{label(k)}</li>
      ))}
    </ul>
  );
}

describe('look kind labels', () => {
  it('names built-in kinds and marks a missing plugin’s widget type', async () => {
    testPeer()
      .collection<Record<string, unknown>>('plugin_name')
      .put(
        {
          id: 'pn:p:weather',
          server: 'p',
          pluginId: 'weather',
          name: { en: 'Weather' },
        } as never,
        {
          v: { t: 1, c: 0, n: 'seed' },
        }
      );
    renderWithProviders(
      <Labels
        kinds={['frame', 'goal', 'acme_song_title', 'weather_now_card']}
      />
    );
    expect(screen.getByText('Frame')).toBeTruthy();
    expect(screen.getByText('Goal')).toBeTruthy();
    expect(
      screen.getByText('acme: song title (plugin not installed)')
    ).toBeTruthy();
    expect(
      await screen.findByText('Weather: now card (plugin not installed)')
    ).toBeTruthy();
  });
});
