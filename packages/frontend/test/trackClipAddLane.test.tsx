/**
 * Hand-adding a track-clip lane (AddLanePicker): the lane starts from the
 * target's current value — as a recorded lane does — so an empty scale or
 * opacity lane leaves the object as it is instead of driving it to 0.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, fireEvent } from './helpers/render';
import { AddLanePicker } from '../src/components/editor/TrackClipTimeline';

const node = {
  id: 'n1',
  name: 'Box',
  components: { transform: { sx: 2.5, y: 1.2 } },
};
const layer = { id: 'l1', name: 'Logo', x: 40, y: 0, config: {} };

function pick(selectedNodeId: string | null, selectedLayerId: string | null) {
  const onConfirm = vi.fn();
  const r = renderWithProviders(
    <AddLanePicker
      nodes={[node]}
      composeLayers={[layer]}
      selectedNodeId={selectedNodeId}
      selectedComposeLayerId={selectedLayerId}
      onCancel={() => {}}
      onConfirm={onConfirm}
    />
  );
  const selects = r.container.querySelectorAll('select');
  const setParam = (p: string) =>
    fireEvent.change(selects[2], { target: { value: p } });
  const add = () => fireEvent.click(r.getByRole('button', { name: 'Add' }));
  return { onConfirm, setParam, add };
}

describe('AddLanePicker', () => {
  it("seeds a scene-node lane with the node's current value", () => {
    const p = pick('n1', null);
    p.setParam('scale.x');
    p.add();
    expect(p.onConfirm).toHaveBeenLastCalledWith(
      'scene_node',
      'n1',
      'scale.x',
      2.5
    );
    p.setParam('position.y');
    p.add();
    expect(p.onConfirm).toHaveBeenLastCalledWith(
      'scene_node',
      'n1',
      'position.y',
      1.2
    );
    // Not stored on the node: the path's default (scale is 1, not 0).
    p.setParam('scale.z');
    p.add();
    expect(p.onConfirm).toHaveBeenLastCalledWith(
      'scene_node',
      'n1',
      'scale.z',
      1
    );
  });

  it("seeds a compose-layer lane with the layer's current value", () => {
    const p = pick(null, 'l1');
    p.add();
    expect(p.onConfirm).toHaveBeenLastCalledWith(
      'compose_layer',
      'l1',
      'x',
      40
    );
  });
});
