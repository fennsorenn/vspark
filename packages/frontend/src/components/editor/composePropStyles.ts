import type { CSSProperties } from 'react';

// Shared styles of the compose layer settings panels.

export const textInput: CSSProperties = {
  width: '100%',
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#e0e0e0',
  borderRadius: 4,
  padding: '5px 8px',
  fontSize: 13,
  outline: 'none',
  boxSizing: 'border-box',
};

/** The name at the top of the settings: reads as a heading, edits as a field
 *  (frame and background come from the `.title-input` rule in App.css, which
 *  adds them on hover/focus). */
export const titleInput: CSSProperties = {
  width: '100%',
  color: '#e0e0e0',
  borderRadius: 4,
  padding: '2px 4px',
  margin: '0 -5px',
  fontSize: 13,
  fontWeight: 600,
  outline: 'none',
  boxSizing: 'border-box',
};

export const sectionHeader: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: '#888',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  marginBottom: 8,
  marginTop: 16,
};

/** A VectorRow in place of a section header keeps the section's spacing. */
export const vectorGap: CSSProperties = { marginTop: 16 };

export const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  marginBottom: 6,
};

export const label: CSSProperties = {
  fontSize: 12,
  color: '#bbb',
  width: 56,
  flexShrink: 0,
};

export const select: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#e0e0e0',
  borderRadius: 4,
  padding: '3px 6px',
  fontSize: 12,
  outline: 'none',
  // Fill the control column so selects share consistent left/right edges with
  // the other fields instead of sizing to their text. In rows that hold two
  // selects (units, anchor) each one takes an equal half.
  flex: 1,
  minWidth: 0,
  boxSizing: 'border-box',
};
