/**
 * projectStore unit tests: the open project and active scene. Actions are
 * called and state read through getState(), outside React; the store is reset
 * before each test. (Split from the former editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useProjectStore } from '../src/store/projectStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useProjectStore.setState({
    projectId: null,
    projectName: '',
    activeSceneId: null,
  });
});

describe('setProject', () => {
  test('writes projectId and projectName', () => {
    useProjectStore.getState().setProject('proj-42', 'My Project');
    const { projectId, projectName } = useProjectStore.getState();
    expect(projectId).toBe('proj-42');
    expect(projectName).toBe('My Project');
  });
});
