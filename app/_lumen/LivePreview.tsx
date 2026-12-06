'use client';
import { Box, ChevronDown, ChevronUp, CircleDot, Maximize2 } from 'lucide-react';
import { useState } from 'react';
import { useGroupColorMap } from './ControlPage';
import { useLumen } from './context';
import StageView from './StageView';

/** Small live 3D render (or plan) of the stage in the top-right corner of every screen except Control and Stage. */
export default function LivePreview() {
  const L = useLumen();
  const groupColor = useGroupColorMap();
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('lumen-preview') !== '0'; } catch { return true; } });
  const [mode, setMode] = useState<'3d' | 'plan'>(() => { try { return localStorage.getItem('lumen-preview-view') === 'plan' ? 'plan' : '3d'; } catch { return '3d'; } });
  const flip = () => { const v = mode === '3d' ? 'plan' : '3d'; setMode(v); try { localStorage.setItem('lumen-preview-view', v); } catch { /* ignore */ } };
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem('lumen-preview', v ? '1' : '0'); } catch { /* ignore */ } };
  return (
    <div className={'live-preview' + (open ? '' : ' closed')}>
      <div className="lp-head">
        <span className="pulse" /><strong>Live</strong>
        {L.blackout && <em>BLACKOUT</em>}
        <button onClick={flip} title={mode === '3d' ? 'Show the plan' : 'Show the 3D render'}>{mode === '3d' ? <CircleDot size={12} /> : <Box size={12} />}</button>
        <button onClick={() => L.go('control')} title="Open Control"><Maximize2 size={12} /></button>
        <button onClick={toggle} title={open ? 'Hide the preview' : 'Show the preview'}>{open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</button>
      </div>
      {open && <div className="lp-body" onDoubleClick={() => L.go('control')}>
        <StageView mini show={L.show} engine={L.stageEngine} selection={L.selection} view={mode} editable={false} groupColor={groupColor} onSelect={() => {}} />
      </div>}
    </div>
  );
}
