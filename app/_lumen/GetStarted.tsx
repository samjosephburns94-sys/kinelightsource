'use client';
import { ArrowRight, Check, FilePlus2 } from 'lucide-react';
import { ImportPatchButton } from './ImportPatchDialog';
import { emptyShow } from './store';
import { Button } from './ui';
import { useLumen, type ViewKey } from './context';

/** A short checklist for a new show. Each step ticks itself off from what's already in the show. */
export default function GetStarted() {
  const L = useLumen();
  const { show } = L;
  const placed = show.fixtures.filter((f) => f.position).length;
  const looks = show.looks.filter((l) => l.showId === show.activeShow).length;
  const steps: { title: string; sub: string; done: boolean; go: ViewKey; cta: string }[] = [
    { title: 'Connect the lights', sub: L.outputOnline ? `Sending ${L.networkForm.protocol === 'sacn' ? 'sACN' : 'Art-Net'} to ${L.status?.interfaces[0]?.address || 'your network'}` : 'Restart Kinelight and choose where the lights are', done: L.outputOnline, go: 'network', cta: 'Set up output' },
    { title: 'Add your fixtures', sub: show.fixtures.length ? `${show.fixtures.length} light${show.fixtures.length > 1 ? 's' : ''} in the show` : 'Import a fixture list, or find your lights in the library', done: show.fixtures.length > 0, go: 'library', cta: 'Add fixtures' },
    { title: 'Place them on the stage', sub: show.fixtures.length ? `${placed} of ${show.fixtures.length} placed — drag each light to where it hangs` : 'Drag each light to where it hangs', done: show.fixtures.length > 0 && placed === show.fixtures.length, go: 'stage', cta: 'Place lights' },
    { title: 'Make groups', sub: show.groups.length ? `${show.groups.length} group${show.groups.length > 1 ? 's' : ''} — each gets a fader on Run show` : 'Front spots, washes, beams… so one fader moves many', done: show.groups.length > 0, go: 'groups', cta: 'Make groups' },
    { title: 'Save your first look', sub: looks ? `${looks} look${looks > 1 ? 's' : ''} saved` : 'Set a scene you like on Run show and press Record', done: looks > 0, go: 'control', cta: 'Go to Run show' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const newShow = () => {
    const name = window.prompt('Name for the new show', 'New show');
    if (name == null) return;
    if (show.fixtures.length && !window.confirm(`Start “${name || 'New show'}” from scratch? The current show is replaced (a backup is kept in the showcontrol folder).`)) return;
    L.setShow(() => ({ ...emptyShow(), shows: [{ id: 1, name: name || 'New show' }] }));
    L.setProg(() => ({ levels: {}, vdim: {} })); L.select([]);
    L.notify(`New show “${name || 'New show'}” started — add or import your fixtures next`);
  };
  const current = steps.findIndex((s) => !s.done);
  return (
    <div className="get-started">
      <div className="gs-head">
        <small>{doneCount === steps.length ? 'All set' : `${doneCount} of ${steps.length} done`}</small>
        <h1>{doneCount === steps.length ? 'Your show is ready to run' : "Let's get your lights on stage"}</h1>
        <p>Five steps. Each one ticks itself off when it's done — come back here any time from Setup.</p>
        <div className="gs-bar"><i style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
        <div className="gs-actions">
          <Button variant="outline" onClick={newShow}><FilePlus2 size={15} />Start a new show</Button>
          <ImportPatchButton label="Import a fixture list (CSV)" />
        </div>
      </div>
      <ol className="gs-steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : i === current ? 'current' : ''}>
            <span className="gs-dot">{s.done ? <Check size={16} strokeWidth={3} /> : i + 1}</span>
            <div><strong>{s.title}</strong><span>{s.sub}</span></div>
            <button className={i === current ? 'gs-cta' : 'gs-link'} onClick={() => L.go(s.go)}>{s.done ? 'Edit' : s.cta}{i === current && <ArrowRight size={16} />}</button>
          </li>
        ))}
      </ol>
      <div className="gs-foot"><button className="gs-link" onClick={() => L.go('control')}>Skip — go to Run show</button></div>
    </div>
  );
}
