'use client';
import { SlidersVertical } from 'lucide-react';
import { useLumen } from './context';
import { Button } from './ui';

/** Settings: where the sound mixer is (feeds like the foyer, apps like Spotify). */
export default function AppAudioCard() {
  const L = useLumen();
  return (
    <section className="settings-card"><div className="settings-section">
      <h2><SlidersVertical size={16} /> Sound mixer</h2>
      <p>Send the show and apps like Spotify to more than one output — FOH and the foyer, say — each with its own faders.</p>
      <div className="button-row"><Button variant="outline" onClick={() => L.go('mixer')}>Open the Sound mixer</Button></div>
    </div></section>
  );
}
