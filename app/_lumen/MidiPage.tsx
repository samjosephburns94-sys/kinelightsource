'use client';
import { useLumen } from './context';
import { MidiOscCard } from './RemoteSettings';
import { PageHead } from './ui';

/** MIDI & controllers on a page of its own: the controller, what each control does (edit it here), Stream Deck, OSC. */
export default function MidiPage() {
  const L = useLumen();
  return (
    <div className="page midi-page">
      <PageHead eyebrow={(L.show.shows.find((s) => s.id === L.show.activeShow)?.name || 'SHOW').toUpperCase()} title="MIDI & controllers" text="Your controller, and what every fader, button and dial on it does. Click a pad in the picture or Edit in the list to change it; Learn maps a new control." />
      <MidiOscCard />
    </div>
  );
}
