/**
 * A compose scene's rename carried over to OBS (obs/sceneRename.ts): window
 * captures point at the new title, default-named sources and the "Add to OBS"
 * scene follow, names the user changed in OBS stay.
 */
import { withParent } from '@fennsorenn/mesh';
import { describe, expect, it, vi } from 'vitest';
import {
  composeSceneRenameWatcher,
  followComposeSceneRename,
} from '../src/obs/sceneRename.js';

const capture = (title: string) => ({
  capture_window: `0\r\n${title}\r\nvspark-output`,
  show_cursor: false,
});
const viewer = (sceneId: string) => ({
  url: `http://localhost:5173/viewer/p1/compose/${sceneId}`,
});

interface Input {
  kind: string;
  settings: Record<string, unknown>;
}

/** An OBS that keeps its inputs and scenes, so renames show in the state. */
function fakeObs(
  inputs: Record<string, Input>,
  scenes: Record<string, string[]>
) {
  const request = vi.fn(
    async (type: string, d: Record<string, unknown> = {}) => {
      const name = String(d.inputName ?? '');
      switch (type) {
        case 'GetInputList':
          return {
            inputs: Object.entries(inputs).map(([inputName, i]) => ({
              inputName,
              inputKind: i.kind,
            })),
          };
        case 'GetInputSettings':
          return { inputSettings: inputs[name].settings };
        case 'SetInputSettings':
          inputs[name].settings = {
            ...inputs[name].settings,
            ...(d.inputSettings as object),
          };
          return {};
        case 'SetInputName': {
          inputs[String(d.newInputName)] = inputs[name];
          delete inputs[name];
          for (const items of Object.values(scenes))
            items.forEach((s, i) => {
              if (s === name) items[i] = String(d.newInputName);
            });
          return {};
        }
        case 'GetSceneList':
          return {
            scenes: Object.keys(scenes).map((sceneName) => ({ sceneName })),
          };
        case 'GetSceneItemList':
          return {
            sceneItems: scenes[String(d.sceneName)].map((sourceName) => ({
              sourceName,
            })),
          };
        case 'SetSceneName':
          scenes[String(d.newSceneName)] = scenes[String(d.sceneName)];
          delete scenes[String(d.sceneName)];
          return {};
      }
      return {};
    }
  );
  return { request, inputs, scenes };
}

const rename = {
  projectId: 'p1',
  sceneId: 's1',
  oldName: 'Main',
  newName: 'Gameplay',
};

describe('followComposeSceneRename', () => {
  it('points the capture at the new title and renames source and scene', async () => {
    const obs = fakeObs(
      {
        'vspark – Main (window)': {
          kind: 'xcomposite_input',
          settings: capture('vspark – Main'),
        },
        'vspark – Other (window)': {
          kind: 'xcomposite_input',
          settings: capture('vspark – Other'),
        },
      },
      { Main: ['vspark – Main (window)'], Other: ['vspark – Other (window)'] }
    );
    const res = await followComposeSceneRename(obs.request, rename);
    expect(res).toEqual({
      retargeted: ['vspark – Main (window)'],
      sources: [['vspark – Main (window)', 'vspark – Gameplay (window)']],
      scenes: [['Main', 'Gameplay']],
    });
    expect(obs.inputs['vspark – Gameplay (window)'].settings).toEqual(
      capture('vspark – Gameplay')
    );
    expect(obs.inputs['vspark – Other (window)'].settings).toEqual(
      capture('vspark – Other')
    );
    expect(Object.keys(obs.scenes).sort()).toEqual(['Gameplay', 'Other']);
  });

  it('renames a browser source showing the scene', async () => {
    const obs = fakeObs(
      { 'vspark – Main': { kind: 'browser_source', settings: viewer('s1') } },
      { Main: ['vspark – Main'] }
    );
    const res = await followComposeSceneRename(obs.request, rename);
    expect(res.sources).toEqual([['vspark – Main', 'vspark – Gameplay']]);
    expect(res.scenes).toEqual([['Main', 'Gameplay']]);
  });

  it('keeps names the user changed in OBS', async () => {
    const obs = fakeObs(
      {
        'My capture': {
          kind: 'xcomposite_input',
          settings: capture('vspark – Main'),
        },
      },
      { Stream: ['My capture'] }
    );
    const res = await followComposeSceneRename(obs.request, rename);
    expect(res).toEqual({
      retargeted: ['My capture'],
      sources: [],
      scenes: [],
    });
    expect(obs.inputs['My capture'].settings).toEqual(
      capture('vspark – Gameplay')
    );
  });

  it('leaves an OBS scene of that name that does not show the compose scene', async () => {
    const obs = fakeObs(
      {
        'vspark – Main (window)': {
          kind: 'xcomposite_input',
          settings: capture('vspark – Main'),
        },
      },
      { Main: ['Webcam'], Live: ['vspark – Main (window)'] }
    );
    const res = await followComposeSceneRename(obs.request, rename);
    expect(res.scenes).toEqual([]);
    expect(obs.scenes.Main).toEqual(['Webcam']);
  });

  it('does not rename onto a name OBS already uses', async () => {
    const obs = fakeObs(
      {
        'vspark – Main (window)': {
          kind: 'xcomposite_input',
          settings: capture('vspark – Main'),
        },
        'vspark – Gameplay (window)': {
          kind: 'xcomposite_input',
          settings: capture('vspark – Elsewhere'),
        },
      },
      { Main: ['vspark – Main (window)'], Gameplay: [] }
    );
    const res = await followComposeSceneRename(obs.request, rename);
    expect(res.sources).toEqual([]);
    expect(res.scenes).toEqual([]);
    expect(res.retargeted).toEqual(['vspark – Main (window)']);
  });

  it('ignores a browser source of another compose scene', async () => {
    const obs = fakeObs(
      { 'vspark – Main': { kind: 'browser_source', settings: viewer('s2') } },
      { Main: ['vspark – Main'] }
    );
    const res = await followComposeSceneRename(obs.request, rename);
    expect(res).toEqual({ retargeted: [], sources: [], scenes: [] });
  });
});

describe('composeSceneRenameWatcher', () => {
  it('reports compose scenes whose name changed, not the first sighting', () => {
    const onRename = vi.fn();
    const check = composeSceneRenameWatcher(onRename);
    const scene = (id: string, name: string) =>
      withParent(
        { id, kind: 'compose_scene', name },
        { rtype: 'project', id: 'p1' }
      );
    check([scene('s1', 'Main'), { id: 'l1', kind: 'image', name: 'Logo' }]);
    expect(onRename).not.toHaveBeenCalled();
    check([
      scene('s1', 'Gameplay'),
      scene('s2', 'New'),
      { id: 'l1', kind: 'image', name: 'Logo 2' },
    ]);
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith({
      projectId: 'p1',
      sceneId: 's1',
      oldName: 'Main',
      newName: 'Gameplay',
    });
  });
});
