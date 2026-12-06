'use client';
import { useLumen } from './context';
import { ShowClock } from './CuesPage';
import { cueLabel } from './acts';
import StageView from './StageView';
import { useGroupColorMap } from './ControlPage';

/**
 * A second screen (another monitor, a TV in the wings): the stage or the cue list, full window, following the main
 * Kinelight window live. It never sends to the lights itself.
 */
export default function SecondScreen({ mode }: { mode: 'stage' | 'cues' }) {
  const L = useLumen();
  const groupColor = useGroupColorMap();
  const { list, current } = L.cues;
  const i = list.findIndex((c) => c.id === current);
  const live = list[i], next = list[i + 1];
  return (
    <div className={'second-screen ' + mode}>
      <header className="ss-bar">
        <div className="ss-live"><em>LIVE</em><strong>{live ? cueLabel(live, L.show) : 'Ready'}</strong>{live?.note && <span className="ss-note">✎ {live.note}</span>}</div>
        <div className="ss-next"><em>NEXT</em><strong>{next ? cueLabel(next, L.show) : 'End of the list'}</strong></div>
        <ShowClock />
        {L.blackout && <div className="ss-bo">BLACKOUT</div>}
      </header>
      {mode === 'stage'
        ? <div className="ss-stage"><StageView show={L.show} engine={L.engine} selection={[]} view={L.stageMode} editable={false} groupColor={groupColor} onSelect={() => {}} /></div>
        : <ol className="ss-cues">{list.map((c, k) => <li key={c.id} className={c.id === current ? 'live' : k === i + 1 ? 'next' : k < i ? 'done' : ''}><b>{c.number}</b><span>{cueLabel(c, L.show)}</span>{c.note && <small>✎ {c.note}</small>}<i>{c.fade}s</i></li>)}</ol>}
    </div>
  );
}
