'use client';
import { MousePointerClick, Move, Usb, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLumen } from './context';
import { deck, defaultDeckLayout, defaultPressLabel, knobTurnLabel, type KnobTurn } from './deck';
import { targetLabel, type MidiTarget } from './midi';
import { TargetPicker } from './MidiPanels';
import { Button, Slider } from './ui';

type Spot = { at: 'key'; i: number } | { at: 'knob'; i: number };

/** Settings: the Elgato Stream Deck + — connect it, and choose what every key and dial does. */
export default function DeckPanel() {
  const L = useLumen();
  useSyncExternalStore(deck.subscribe, () => deck.version, () => 0);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [mode, setMode] = useState<'edit' | 'move'>('edit');
  // Not plugged in: just the line to connect it, until opened.
  const [open, setOpen] = useState(false);
  const lay = deck.layout;
  // Drag a key onto another: what they do swaps.
  const [dragOver, setDragOver] = useState<number | null>(null);
  const keyUnder = (e: PointerEvent) => { const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-deck-key]'); return el ? Number(el.dataset.deckKey) : null; };
  const startDrag = (from: number) => {
    const move = (e: PointerEvent) => { const t = keyUnder(e); setDragOver(t != null && t !== from ? t : null); };
    const end = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); setDragOver(null);
      const to = e.type === 'pointerup' ? keyUnder(e) : null; if (to == null || to === from) return;
      deck.setLayout((l) => { const keys = [...l.keys]; [keys[from], keys[to]] = [keys[to], keys[from]]; return { ...l, keys }; });
      L.notify(`Key ${from + 1} and key ${to + 1} swapped`);
      if (mode === 'edit') setSpot({ at: 'key', i: to });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  const keyName = (x: MidiTarget | null) => (x ? targetLabel(L, x).replace(/ on \/ off$/, '') : '—');
  return (
    <div className={'deck-panel' + (mode === 'move' ? ' moving' : '')}>
      <div className="apc-head">
        <div><strong>Elgato Stream Deck +</strong><small>{deck.connected ? `Connected · ${deck.device?.productName || 'Stream Deck +'}` : deck.supported ? 'Not connected' : 'Needs the Kinelight app (or Chrome) for USB'}</small></div>
        {(deck.connected || open) && <div className="apc-mode" role="group" aria-label="Clicking the picture">
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}><MousePointerClick size={13} />Click to change</button>
          <button className={mode === 'move' ? 'on' : ''} onClick={() => { setMode('move'); setSpot(null); }} title="Drag a key onto another to move it there"><Move size={13} />Move</button>
        </div>}
        {!deck.connected && <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? 'Hide the layout' : 'Show the layout'}</Button>}
        {deck.connected ? <Button variant="outline" onClick={() => void deck.disconnect()}>Disconnect</Button> : <Button onClick={() => void deck.connect()} disabled={!deck.supported}><Usb size={14} />Connect the Stream Deck</Button>}
      </div>
      {deck.error && <p className="muted-note">{deck.error}</p>}
      {(deck.connected || open) && <>
      {deck.connected ? <p className="midi-status">Last from the deck: {deck.last || 'nothing yet — press a key or turn a dial'} · <StripRate /></p>
        : <p className="muted-note">Quit Elgato&apos;s Stream Deck app first (menu bar → Quit), as only one program can drive the deck. Then plug it in and press Connect. Kinelight finds it by itself after that.</p>}
      <div className="apc-body">
        <div className="deck-device sd-plus" aria-label="Stream Deck +">
          <div className="deck-keys">
            {lay.keys.map((x, i) => <button key={i} data-deck-key={i} className={'deck-key' + (spot?.at === 'key' && spot.i === i ? ' editing' : '') + (deck.isKeyDown(i) ? ' down' : '') + (dragOver === i ? ' drop' : '')} onPointerDown={(e) => { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); startDrag(i); }} onClick={() => { if (mode === 'edit') setSpot({ at: 'key', i }); }} title={keyName(x)}><span>{keyName(x)}</span></button>)}
          </div>
          <div className="deck-strip">{lay.knobs.map((k, i) => <span key={i}>{knobTurnLabel(L, k.turn)}</span>)}</div>
          <div className="deck-knobs">{lay.knobs.map((k, i) => <button key={i} className={'deck-knob' + (spot?.at === 'knob' && spot.i === i ? ' editing' : '')} onClick={() => { if (mode === 'edit') setSpot({ at: 'knob', i }); }} title={`Dial ${i + 1}`}><i /><small>{k.press ? keyName(k.press) : defaultPressLabel(i)}</small></button>)}</div>
        </div>
        <div className="apc-side-panel">
          {spot ? <DeckEditor key={JSON.stringify(spot)} spot={spot} close={() => setSpot(null)} />
            : <div className="apc-help">
              <p>{mode === 'move' ? <><b>Drag a key onto another</b> to move what it does there — they swap. </> : <><b>Click a key or dial</b> to change what it does, or <b>drag a key</b> onto another to move it. </>} The touch strip shows the loaded piece (waveform, cues and playhead), with what each dial does along the bottom.</p>
              <ul>
                <li>{lay.touch !== false ? 'Tap the strip to jump there · swipe to move along · hold to follow the playhead again.' : 'The touch strip is off — it shows the track but ignores touches.'}</li>
                <li>Dial 1 zooms the track (press: follow the playhead) · dial 2 scrubs (press: play / pause).</li>
                <li>Dial 3 is the grand master (press: blackout) · dial 4 the sound level (press: mute).</li>
                <li>Keys show what they do and light up when it&apos;s on.</li>
              </ul>
              <label className="toggle-row"><input type="checkbox" checked={lay.touch !== false} onChange={(e) => deck.setLayout((l) => ({ ...l, touch: e.target.checked }))} /><span><strong>Touch strip</strong><small>Tap to jump, swipe to move along, hold to follow the playhead. Off: the strip only shows the track (the dials still work).</small></span></label>
              <Slider label="Deck brightness" value={lay.brightness / 100} onChange={(v) => void deck.setBrightness(Math.round(v * 100))} display={`${lay.brightness}%`} />
              <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Put every key and dial back to how it came?')) deck.setLayout(() => defaultDeckLayout()); }}>Reset the deck layout</Button>
            </div>}
        </div>
      </div>
      </>}
    </div>
  );
}

function DeckEditor({ spot, close }: { spot: Spot; close: () => void }) {
  const L = useLumen();
  const lay = deck.layout;
  const [draft, setDraft] = useState<MidiTarget | null>(null);
  const [pressDraft, setPressDraft] = useState<MidiTarget | null>(null);
  const knob = spot.at === 'knob' ? lay.knobs[spot.i] : null;
  const [turnKind, setTurnKind] = useState<'stripZoom' | 'scrub' | 'fader' | 'none'>(knob?.turn?.t ?? 'none');
  const [pressKind, setPressKind] = useState<'default' | 'own' | 'none'>(knob ? (knob.press ? 'own' : 'default') : 'own');
  if (spot.at === 'key') {
    const cur = lay.keys[spot.i];
    return (
      <div className="apc-editor">
        <div className="apc-ed-head"><strong>Key {spot.i + 1} ({spot.i < 4 ? 'top' : 'bottom'} row)</strong><button className="icon-btn" onClick={close} aria-label="Close"><X size={13} /></button></div>
        <p className="apc-ed-now">Now: <b>{cur ? targetLabel(L, cur) : 'Nothing'}</b></p>
        <div className="apc-ed-picker"><TargetPicker value={cur} onChange={setDraft} buttonsOnly /></div>
        <div className="apc-ed-actions">
          <Button size="sm" onClick={() => { deck.setLayout((l) => ({ ...l, keys: l.keys.map((x, i) => (i === spot.i ? draft : x)) })); close(); }} disabled={!draft}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => { deck.setLayout((l) => ({ ...l, keys: l.keys.map((x, i) => (i === spot.i ? null : x)) })); close(); }}>Nothing</Button>
        </div>
      </div>
    );
  }
  const save = () => {
    const turn: KnobTurn | null = turnKind === 'none' ? null : turnKind === 'fader' ? (draft ? { t: 'fader', target: draft } : null) : { t: turnKind };
    const press = pressKind === 'own' ? pressDraft : null;
    deck.setLayout((l) => ({ ...l, knobs: l.knobs.map((k, i) => (i === spot.i ? { turn, press } : k)) }));
    close();
  };
  return (
    <div className="apc-editor">
      <div className="apc-ed-head"><strong>Dial {spot.i + 1}</strong><button className="icon-btn" onClick={close} aria-label="Close"><X size={13} /></button></div>
      <p className="apc-ed-now">Turning: <b>{knobTurnLabel(L, knob!.turn)}</b></p>
      <div className="apc-ed-choices">
        <label className="check"><input type="radio" checked={turnKind === 'stripZoom'} onChange={() => setTurnKind('stripZoom')} />Zoom the track on the strip</label>
        <label className="check"><input type="radio" checked={turnKind === 'scrub'} onChange={() => setTurnKind('scrub')} />Scrub through the track</label>
        <label className="check"><input type="radio" checked={turnKind === 'fader'} onChange={() => setTurnKind('fader')} />A fader (grand master, group, sound, screen, tempo…)</label>
        <label className="check"><input type="radio" checked={turnKind === 'none'} onChange={() => setTurnKind('none')} />Nothing</label>
      </div>
      {turnKind === 'fader' && <div className="apc-ed-picker"><TargetPicker value={knob!.turn?.t === 'fader' ? knob!.turn.target : { t: 'grandMaster' }} onChange={setDraft} /></div>}
      <p className="apc-ed-now">Pressing: <b>{knob!.press ? targetLabel(L, knob!.press) : defaultPressLabel(spot.i)}</b></p>
      <div className="apc-ed-choices">
        <label className="check"><input type="radio" checked={pressKind === 'default'} onChange={() => setPressKind('default')} />{defaultPressLabel(spot.i)}</label>
        <label className="check"><input type="radio" checked={pressKind === 'own'} onChange={() => setPressKind('own')} />Do this:</label>
      </div>
      {pressKind === 'own' && <div className="apc-ed-picker"><TargetPicker value={knob!.press} onChange={setPressDraft} buttonsOnly /></div>}
      <div className="apc-ed-actions"><Button size="sm" onClick={save} disabled={(turnKind === 'fader' && !draft) || (pressKind === 'own' && !pressDraft)}>Save</Button></div>
    </div>
  );
}

/** How many times a second the touch strip is being updated right now. */
function StripRate() {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN(deck.stripRate), 500); return () => clearInterval(t); }, []);
  return <span title="How often the touch strip's picture is updated">strip {n} updates a second</span>;
}
