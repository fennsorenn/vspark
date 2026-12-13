/**
 * Project export / import UI on the Home page: the export panel's switches
 * (secrets off by default, only with data), saving the file, and the import
 * flow including the asset-pack target question.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  act,
  renderWithProviders,
  screen,
  fireEvent,
  i18n,
} from './helpers/render';

vi.mock('../src/mesh/projectArchive', () => ({
  exportProjectFile: vi.fn(async () => ({
    blob: new Blob(['zip']),
    filename: 'Main.vspark',
  })),
  offerFile: vi.fn(async () => ({ $blob: 'a'.repeat(64), mime: 'x', size: 3 })),
  importProjectFile: vi.fn(async () => ({
    ok: true,
    kind: 'project',
    projectId: 'p9',
    projectName: 'Main',
  })),
  saveBlob: vi.fn(),
}));

import {
  exportProjectFile,
  importProjectFile,
  offerFile,
  saveBlob,
} from '../src/mesh/projectArchive';
import {
  ExportProjectPanel,
  ImportProjectButton,
} from '../src/components/ProjectArchive';
import type { Project } from '../src/api/client';

const th = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'home', ...opts });
const q = <T extends Element>(sel: string) => document.querySelector(sel) as T;

const project = { id: 'p1', name: 'Main', createdAt: '' } as unknown as Project;
const other = { id: 'p2', name: 'Other', createdAt: '' } as unknown as Project;

describe('ExportProjectPanel', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts with data and assets on, secrets off', () => {
    renderWithProviders(
      <ExportProjectPanel project={project} onClose={() => {}} />
    );
    expect(q<HTMLInputElement>('.vs-project-export-data').checked).toBe(true);
    expect(q<HTMLInputElement>('.vs-project-export-assets').checked).toBe(true);
    expect(q<HTMLInputElement>('.vs-project-export-secrets').checked).toBe(
      false
    );
  });

  it('secrets need data; an asset pack is explained', () => {
    renderWithProviders(
      <ExportProjectPanel project={project} onClose={() => {}} />
    );
    fireEvent.click(q('.vs-project-export-secrets'));
    expect(q<HTMLInputElement>('.vs-project-export-secrets').checked).toBe(
      true
    );
    fireEvent.click(q('.vs-project-export-data'));
    const secrets = q<HTMLInputElement>('.vs-project-export-secrets');
    expect(secrets.checked).toBe(false);
    expect(secrets.disabled).toBe(true);
    expect(screen.getByText(th('archive.export.assetPackNote'))).toBeTruthy();
    // Nothing selected: Export is disabled.
    fireEvent.click(q('.vs-project-export-assets'));
    expect(q<HTMLButtonElement>('.vs-project-export-start').disabled).toBe(
      true
    );
  });

  it('exports with the chosen switches and saves the file', async () => {
    renderWithProviders(
      <ExportProjectPanel project={project} onClose={() => {}} />
    );
    fireEvent.click(q('.vs-project-export-secrets'));
    await act(async () => {
      fireEvent.click(q('.vs-project-export-start'));
    });
    expect(exportProjectFile).toHaveBeenCalledWith(
      'p1',
      { data: true, assets: true, secrets: true },
      expect.any(Function)
    );
    expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Main.vspark');
    expect(
      screen.getByText(th('archive.export.done', { filename: 'Main.vspark' }))
    ).toBeTruthy();
  });

  it('shows the server error in words', async () => {
    vi.mocked(exportProjectFile).mockResolvedValueOnce({
      ok: false,
      error: 'not_found',
    });
    renderWithProviders(
      <ExportProjectPanel project={project} onClose={() => {}} />
    );
    await act(async () => {
      fireEvent.click(q('.vs-project-export-start'));
    });
    expect(screen.getByText(th('archive.error.not_found'))).toBeTruthy();
  });
});

describe('ImportProjectButton', () => {
  beforeEach(() => vi.clearAllMocks());

  const pick = async () => {
    const input = q<HTMLInputElement>('.vs-project-import-file');
    const file = new File(['zip'], 'x.vspark');
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
  };

  it('offers the picked file and reports the imported project', async () => {
    const onImported = vi.fn();
    renderWithProviders(
      <ImportProjectButton projects={[project]} onImported={onImported} />
    );
    await pick();
    expect(offerFile).toHaveBeenCalled();
    expect(importProjectFile).toHaveBeenCalledWith(
      expect.objectContaining({ $blob: 'a'.repeat(64) }),
      undefined
    );
    expect(onImported).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p9' }),
      th('archive.import.done', { name: 'Main' })
    );
  });

  it('asks where an asset pack goes, then adds it there', async () => {
    vi.mocked(importProjectFile)
      .mockResolvedValueOnce({ ok: false, error: 'no_target_project' })
      .mockResolvedValueOnce({
        ok: true,
        kind: 'assets',
        projectId: 'p2',
        projectName: 'Other',
        assetCount: 3,
      });
    const onImported = vi.fn();
    renderWithProviders(
      <ImportProjectButton
        projects={[project, other]}
        onImported={onImported}
      />
    );
    await pick();
    expect(screen.getByText(th('archive.import.pickTarget'))).toBeTruthy();
    fireEvent.change(q('.vs-project-import-target'), {
      target: { value: 'p2' },
    });
    await act(async () => {
      fireEvent.click(q('.vs-project-import-add'));
    });
    expect(importProjectFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ $blob: 'a'.repeat(64) }),
      'p2'
    );
    expect(onImported).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'assets' }),
      th('archive.import.doneAssets', { count: 3, name: 'Other' })
    );
  });

  it('shows why a file was refused', async () => {
    vi.mocked(importProjectFile).mockResolvedValueOnce({
      ok: false,
      error: 'newer_version',
    });
    renderWithProviders(
      <ImportProjectButton projects={[project]} onImported={() => {}} />
    );
    await pick();
    expect(screen.getByText(th('archive.error.newer_version'))).toBeTruthy();
  });
});
