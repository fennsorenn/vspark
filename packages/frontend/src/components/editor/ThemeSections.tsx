/**
 * Items listed by owner: one section per theme, then the project's (theme
 * assets plan, dev-notes/plans/theme-assets.md). Each section is a drop
 * target: dropping an item moves it there, holding Ctrl (⌘ on a Mac)
 * copies. Used by the file tabs of the asset manager and by the preset
 * library.
 */
import { useState, type ReactNode } from 'react';
import { Folder, Palette } from 'lucide-react';
import type { Section } from '../../mesh/themeAssets';
import { HelpButton } from '../../help/HelpButton';

export interface ThemeSectionsProps<T> {
  sections: Section<T>[];
  renderItem: (item: T) => ReactNode;
  /** Whether a drag carries something these sections take. */
  accepts: (types: readonly string[]) => boolean;
  /** An item dropped on a section: `to` is the theme's id, null the project. */
  onDrop: (to: string | null, copy: boolean, data: DataTransfer) => void;
  labels: {
    theme: (name: string) => string;
    project: string;
    /** Shown in a theme's section that has nothing yet. */
    emptyTheme: string;
    /** Shown in the project's section when it has nothing. */
    emptyProject?: string;
    help: string;
  };
  /** Shown between the theme sections and the project's (e.g. built-ins). */
  beforeProject?: ReactNode;
  /** Head the project's section even when no theme has a section. */
  alwaysHeaders?: boolean;
  /** The grid's column width. */
  minColumn?: number;
}

const isCopy = (e: React.DragEvent) => e.ctrlKey || e.metaKey;

export function ThemeSections<T>({
  sections,
  renderItem,
  accepts,
  onDrop,
  labels,
  minColumn = 150,
  beforeProject,
  alwaysHeaders = false,
}: ThemeSectionsProps<T>) {
  const [over, setOver] = useState<string | null | undefined>(undefined);
  const grid: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fill, minmax(${minColumn}px, 1fr))`,
    gap: 10,
  };
  // No theme has anything (and none is being edited): one plain list.
  if (!alwaysHeaders && !sections.some((s) => s.theme)) {
    const all = sections.flatMap((s) => s.items);
    return (
      <>
        {beforeProject}
        {all.length === 0 && labels.emptyProject ? (
          <EmptyHint text={labels.emptyProject} />
        ) : (
          <div style={grid}>{all.map(renderItem)}</div>
        )}
      </>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {sections.map((s) => {
        const key = s.theme?.id ?? null;
        const active = over === key;
        return (
          <div key={key ?? '__project'}>
            {!s.theme && beforeProject}
            <div
              className={s.theme ? 'vs-theme-section' : 'vs-project-section'}
              onDragOver={(e) => {
                if (!accepts(Array.from(e.dataTransfer.types))) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = isCopy(e) ? 'copy' : 'move';
                if (over !== key) setOver(key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setOver(undefined);
              }}
              onDrop={(e) => {
                if (!accepts(Array.from(e.dataTransfer.types))) return;
                e.preventDefault();
                e.stopPropagation();
                setOver(undefined);
                onDrop(key, isCopy(e), e.dataTransfer);
              }}
              style={{
                borderRadius: 6,
                padding: 6,
                margin: -6,
                outline: active ? '1px dashed #6a9' : '1px dashed transparent',
                background: active ? 'rgba(80,160,120,0.08)' : undefined,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: '#888',
                  textTransform: 'uppercase',
                  letterSpacing: 0.4,
                  marginBottom: 6,
                }}
              >
                {s.theme ? <Palette size={12} /> : <Folder size={12} />}
                <span style={{ flex: 1 }}>
                  {s.theme ? labels.theme(s.theme.name) : labels.project}
                </span>
                {s.theme && (
                  <HelpButton
                    topic="looks"
                    anchor="theme-assets"
                    tip={labels.help}
                  />
                )}
              </div>
              {s.items.length > 0 ? (
                <div style={grid}>{s.items.map(renderItem)}</div>
              ) : (
                <EmptyHint
                  text={
                    s.theme ? labels.emptyTheme : (labels.emptyProject ?? '')
                  }
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EmptyHint({ text }: { text: string }) {
  return (
    <div
      style={{
        fontSize: 11,
        color: '#555',
        padding: '10px 4px',
        textAlign: 'center',
        border: '1px dashed #2a2a2a',
        borderRadius: 6,
        minHeight: 14,
      }}
    >
      {text}
    </div>
  );
}
