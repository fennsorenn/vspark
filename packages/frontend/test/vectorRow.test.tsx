import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithProviders, screen } from './helpers/render';
import { useOverridesStore } from '../src/store/overridesStore';
import { MixedValuesProvider } from '../src/components/editor/mixedValues';

const recorder = vi.hoisted(() => ({
  canRecord: false,
  recordKeyframe: vi.fn(() => Promise.resolve()),
  recordKeyframes: vi.fn(() => Promise.resolve()),
}));
vi.mock('../src/hooks/useTrackClipRecorder', () => ({
  useTrackClipRecorder: () => recorder,
}));

import { VectorRow } from '../src/components/editor/properties/VectorRow';

const inputs = (c: HTMLElement) =>
  Array.from(c.querySelectorAll<HTMLInputElement>('.vs-vec input'));

const RAD = Math.PI / 180;

describe('VectorRow', () => {
  beforeEach(() => {
    recorder.canRecord = false;
    recorder.recordKeyframe.mockClear();
    recorder.recordKeyframes.mockClear();
  });

  it('shows the label above one input per component', () => {
    const { container } = renderWithProviders(
      <>
        <VectorRow className="vs-vec" label="Position" values={[1, 2, 3]} />
        <VectorRow
          className="vs-two"
          label="Size"
          values={[10, 20]}
          axisLabels={['W', 'H']}
        />
      </>
    );
    expect(screen.getByText('Position')).toBeTruthy();
    expect(inputs(container).map((i) => i.value)).toEqual(['1', '2', '3']);
    const two = container.querySelector('.vs-two')!;
    expect(two.querySelectorAll('input')).toHaveLength(2);
    expect(two.textContent).toContain('W');
    expect(two.textContent).toContain('H');
  });

  it('commits the edited component and suppresses its clip override', () => {
    const onCommit = vi.fn();
    const suppress = vi.spyOn(useOverridesStore.getState(), 'suppressOverride');
    const { container } = renderWithProviders(
      <VectorRow
        className="vs-vec"
        label="Position"
        values={[1, 2, 3]}
        target={{ kind: 'scene_node', id: 'n1' }}
        paths={['position.x', 'position.y', 'position.z']}
        onCommit={onCommit}
      />
    );
    const y = inputs(container)[1]!;
    fireEvent.focus(y);
    fireEvent.change(y, { target: { value: '5' } });
    fireEvent.blur(y);
    expect(onCommit).toHaveBeenCalledWith([1, 5, 3], 1);
    expect(suppress).toHaveBeenCalledWith('scene_node', 'n1', 'position.y');
    suppress.mockRestore();
  });

  it('has no keyframe buttons outside timeline mode', () => {
    const { container } = renderWithProviders(
      <VectorRow
        className="vs-vec"
        label="Position"
        values={[1, 2, 3]}
        target={{ kind: 'scene_node', id: 'n1' }}
        paths={['position.x', 'position.y', 'position.z']}
      />
    );
    expect(container.querySelector('.vs-vector-keyframe')).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('keyframes the whole vector and one component in stored units', () => {
    recorder.canRecord = true;
    const { container } = renderWithProviders(
      <VectorRow
        className="vs-vec"
        label="Rotation"
        values={[90, 0, 45]}
        target={{ kind: 'scene_node', id: 'n1' }}
        paths={['rotation.x', 'rotation.y', 'rotation.z']}
        toStored={(v) => v * RAD}
      />
    );
    fireEvent.click(container.querySelector('.vs-vector-keyframe')!);
    expect(recorder.recordKeyframes).toHaveBeenCalledWith([
      {
        targetKind: 'scene_node',
        targetId: 'n1',
        paramPath: 'rotation.x',
        value: 90 * RAD,
      },
      {
        targetKind: 'scene_node',
        targetId: 'n1',
        paramPath: 'rotation.y',
        value: 0,
      },
      {
        targetKind: 'scene_node',
        targetId: 'n1',
        paramPath: 'rotation.z',
        value: 45 * RAD,
      },
    ]);
    // One ◆ per component, after the whole-vector one.
    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(4);
    fireEvent.click(buttons[3]!);
    expect(recorder.recordKeyframe).toHaveBeenCalledWith({
      targetKind: 'scene_node',
      targetId: 'n1',
      paramPath: 'rotation.z',
      value: 45 * RAD,
    });
  });

  it('records nothing without a target or with noKeyframes', () => {
    recorder.canRecord = true;
    const { container } = renderWithProviders(
      <>
        <VectorRow label="Offset" values={[0, 0, 0]} />
        <VectorRow
          label="Size"
          values={[1, 2]}
          target={{ kind: 'compose_layer', id: 'l1' }}
          paths={['width', 'height']}
          noKeyframes
        />
      </>
    );
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('shows "mixed" for components that differ across the selection', () => {
    const { container } = renderWithProviders(
      <MixedValuesProvider
        docs={[{ p: { x: 1, y: 2 } }, { p: { x: 1, y: 3 } }]}
      >
        <VectorRow
          className="vs-vec"
          label="Position"
          values={[1, 2]}
          mixedPaths={['p.x', 'p.y']}
        />
      </MixedValuesProvider>
    );
    const [x, y] = inputs(container);
    expect(x!.value).toBe('1');
    expect(y!.value).toBe('');
    expect(y!.placeholder).toBe('mixed');
  });
});
