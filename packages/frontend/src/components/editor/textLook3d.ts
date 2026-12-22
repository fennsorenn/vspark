/**
 * Text looks on 3D text (themes plan phase 7): the node's look
 * (`components.text.look`, its own colour as its `color` value) resolved to
 * plain values the renderers draw with — the rich text canvas draws font,
 * weight, outline, shadow, panel and case; troika text its colour, outline
 * and (without an outline) a shadow. Lengths are CSS px.
 */
import { useMemo } from 'react';
import { textLookRef, type VarValue } from '@vspark/shared/looks';
import type { StageObject } from '../../store/editorStore';
import { useEffectiveLook } from '../looks/LookView';

export interface TextLookValues {
  font: string;
  color: string;
  weight: string;
  letterSpacing: number;
  uppercase: boolean;
  outlineWidth: number;
  outlineColor: string;
  shadowX: number;
  shadowY: number;
  shadowBlur: number;
  shadowColor: string;
  background: string;
  radius: number;
}

/** The first number of a CSS length (`'4px 12px'` → 4); `normal` → 0. */
export function px(v: VarValue | undefined): number {
  const n = parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

/** `#rrggbbaa` / `#rgba` alpha in 0..1 (1 for other colours). */
export function colorAlpha(c: string): number {
  const m = /^#(?:[0-9a-f]{3}([0-9a-f])|[0-9a-f]{6}([0-9a-f]{2}))$/i.exec(c);
  if (!m) return 1;
  const h = m[1] ? m[1] + m[1] : m[2];
  return parseInt(h, 16) / 255;
}

/** Resolved look values by key → the values a 3D renderer draws with. */
export function textLookValues(
  vars: Record<string, VarValue | undefined>
): TextLookValues {
  const s = (k: string, d: string) => {
    const v = vars[k];
    return v === null || v === undefined || v === '' ? d : String(v);
  };
  return {
    font: s('font', 'inherit'),
    color: s('color', '#ffffff'),
    weight: s('weight', 'normal'),
    letterSpacing: px(vars['letter-spacing']),
    uppercase: vars.uppercase === true,
    outlineWidth: px(vars['outline-width']),
    outlineColor: s('outline-color', '#000000'),
    shadowX: px(vars['shadow-x']),
    shadowY: px(vars['shadow-y']),
    shadowBlur: px(vars['shadow-blur']),
    shadowColor: s('shadow-color', '#00000000'),
    background: s('background', '#00000000'),
    radius: px(vars.radius),
  };
}

/** The node's text look values; null: no look (drawn as before looks). */
export function useTextLook3d(node: StageObject): TextLookValues | null {
  const text = node.components?.text as Record<string, unknown> | undefined;
  const ref = useMemo(() => textLookRef(text), [text]);
  const own = useMemo(
    () => ({
      template: typeof text?.template === 'string' ? text.template : '',
      css: typeof text?.css === 'string' ? text.css : '',
    }),
    [text]
  );
  const eff = useEffectiveLook(ref, own, node.name);
  return useMemo(() => {
    if (!ref) return null;
    const vars: Record<string, VarValue> = {};
    for (const r of eff.resolved) vars[r.key] = r.value;
    return textLookValues(vars);
  }, [ref, eff.resolved]);
}
