/**
 * A widget's look (themes plan phase 4): the look picker, the look's values
 * with their source icons, and own code (Custom) — in place of the Template
 * setting and the look settings once the widget keeps `<prefix>.look`.
 */
import { useTranslation } from 'react-i18next';
import {
  getPath,
  partDoc,
  type CompositeTypeDef,
  type CompositeView,
  type FieldWrite,
} from '@vspark/shared/composites';
import { widgetLookSite, type LookRef } from '@vspark/shared/looks';
import { LookSection } from '../../looks/LookSection';
import type { LookOrigin } from '../../../store/lookEditStore';
import { useLooks } from '../../../mesh/looks';
import { saveAsLook } from '../../../mesh/lookActions';
import { pickedLook } from '../composeFrame';
import { commitSettingWrites, previewSettingWrites } from './compositeModel';

/** The widget's look ref and own code, or undefined when the widget has no
 *  look (a widget from before looks keeps its Template setting). */
export function widgetLookOf(
  view: CompositeView,
  def: CompositeTypeDef
):
  | {
      ref: LookRef;
      own: { template?: string; css?: string };
      part: { rtype: FieldWrite['rtype']; id: string };
      prefix: string;
    }
  | undefined {
  const site = widgetLookSite(def);
  if (!site) return undefined;
  const p = partDoc(view, def, site.part);
  if (!p) return undefined;
  const ref = getPath(p.doc, site.lookPath);
  if (!ref || typeof ref !== 'object') return undefined;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    ref: ref as LookRef,
    own: {
      template: str(getPath(p.doc, site.templatePath)),
      css: str(getPath(p.doc, site.cssPath)),
    },
    part: { rtype: p.rtype, id: p.id },
    prefix: site.prefix,
  };
}

export function WidgetLookSection({
  view,
  def,
  name,
  origin,
}: {
  view: CompositeView;
  def: CompositeTypeDef;
  /** The widget's name (`{name}` in text values). */
  name: string;
  /** The widget's root, where "Edit look" leads back to. */
  origin?: LookOrigin;
}) {
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  const w = widgetLookOf(view, def);
  if (!w) return null;
  const write = (path: string, value: unknown): FieldWrite => ({
    ...w.part,
    path: `${w.prefix}.${path}`,
    value,
  });
  return (
    <LookSection
      kind={def.type}
      lookRef={w.ref}
      own={w.own}
      name={name}
      vsPrefix="vs-widget"
      origin={origin}
      onPick={(id) => {
        const r = pickedLook(w.ref, w.own, id, looks);
        commitSettingWrites([
          write('look', r.ref),
          ...(r.template !== undefined
            ? [write('template', r.template), write('css', r.css ?? '')]
            : []),
        ]);
      }}
      onWrite={(path, v) => commitSettingWrites([write(path, v)])}
      onPreview={(path, v) => previewSettingWrites([write(path, v)])}
      onSaveAsLook={async () => {
        const id = await saveAsLook({
          kind: def.type,
          name,
          ref: w.ref,
          own: w.own,
          ownThemeName: tl('dock.ownThemeName'),
        });
        commitSettingWrites([write('look', { id, vars: {} })]);
      }}
    />
  );
}
