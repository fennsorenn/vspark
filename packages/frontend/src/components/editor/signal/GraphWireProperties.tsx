import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { useLogicViewStore } from '../../../store/logicViewStore';
import { commitGraphEdgeDelete } from '../../../mesh/logicWrites';
import { HelpButton } from '../../../help/HelpButton';
import { portLabel, type LabelT } from './portLabel';

/** The wire selected on the graph canvas, in the side panel: which output
 *  feeds which input, and Remove (Delete / Backspace on the canvas do the
 *  same). */
export function GraphWireProperties() {
  const { t } = useTranslation('signalGraph');
  const wire = useLogicViewStore((s) => s.selectedGraphWire);
  const { t: tn } = useTranslation('signalNodes');
  const setWire = useLogicViewStore((s) => s.setSelectedGraphWire);
  if (!wire) return null;
  const end = (label: string, port: string, side: 'input' | 'output') => (
    <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
      <span style={{ color: '#ddd', fontWeight: 600 }}>{label}</span>
      <span title={port} style={{ color: '#999', fontSize: 11 }}>
        {portLabel(
          tn as unknown as LabelT,
          (side === 'output' ? wire.fromKind : wire.toKind) ?? { kind: '' },
          port,
          side
        )}
      </span>
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span
          style={{
            fontSize: 11,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            color: '#888',
            flex: 1,
          }}
        >
          {t('wire.title')}
        </span>
        <HelpButton topic="logic" anchor="nodes" tip={t('help.nodes')} />
      </div>
      <div style={{ fontSize: 12, display: 'grid', gap: 4 }}>
        <div style={{ color: '#666', fontSize: 10 }}>{t('wire.from')}</div>
        {end(wire.fromLabel, wire.edge.fromPort, 'output')}
        <div style={{ color: '#666', fontSize: 10, marginTop: 4 }}>
          {t('wire.to')}
        </div>
        {end(wire.toLabel, wire.edge.toPort, 'input')}
      </div>
      {wire.writable ? (
        <>
          <button
            type="button"
            className="vs-graph-wire-remove"
            onClick={() => {
              commitGraphEdgeDelete(wire.graphId, wire.edge);
              setWire(null);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '6px 10px',
              background: '#3a1f1f',
              border: '1px solid #6a2a2a',
              borderRadius: 4,
              color: '#f0b0b0',
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            <Trash2 size={13} />
            {t('wire.remove')}
          </button>
          <div style={{ color: '#666', fontSize: 11 }}>{t('wire.hint')}</div>
        </>
      ) : (
        <div style={{ color: '#666', fontSize: 11 }}>{t('wire.readOnly')}</div>
      )}
    </div>
  );
}
