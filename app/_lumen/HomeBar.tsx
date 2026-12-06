'use client';
import { House } from 'lucide-react';
import { useLumen } from './context';
import { baseValues } from './engine';
import { atHome, homeChannels, homePartWord, libraryHome, ownHome, withHome, withStandardHome, type HomePart } from './home';
import type { Fixture } from './types';

const lights = (n: number) => `${n} light${n === 1 ? '' : 's'}`;
/** What the standard home of each part is, in a few words (for the button that puts it back). */
const standardIs: Record<HomePart, string> = {
  position: 'pan and tilt in the middle', color: 'white', gobo: 'no gobo, no prism', beam: 'zoom and focus halfway, iris, frost and blades out',
};

/**
 * One line at the top of a tab on Control: make what the selected lights have now (their position, colour, gobo or
 * beam) their home — where they go back to whenever no cue and nothing in the programmer has them — or put that home
 * back to Kinelight's standard.
 */
export default function HomeBar({ part, fixtures }: { part: HomePart; fixtures: Fixture[] }) {
  const L = useLumen();
  const list = fixtures.filter((f) => f.kind !== 'sfx' && homeChannels(f, part).length > 0);
  if (!list.length) return null;
  const word = homePartWord[part];
  const away = list.filter((f) => !atHome(f, baseValues(f, L.prog), part));
  const own = list.filter((f) => ownHome(f, part));
  const state = !own.length ? 'standard' : own.length === list.length ? 'yours' : `yours on ${own.length} of ${list.length}`;

  const set = () => {
    // What each light has now: its programmer values (the cue it's in, plus anything set by hand), not a running effect.
    const now = new Map(list.map((f) => [f.id, [...baseValues(f, L.prog)]]));
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => { const v = now.get(f.id); return v && v.length === f.channels ? withHome(f, part, v) : f; }) }));
    L.notify(`Home ${word} set on ${lights(list.length)} — where they go back to when released. Cues already recorded keep their own ${word}`);
  };
  const reset = () => {
    const ids = new Set(own.map((f) => f.id));
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (ids.has(f.id) ? withStandardHome(f, part, libraryHome(f, L.allProfiles)) : f)) }));
    L.notify(`Home ${word} back to standard on ${lights(own.length)}`);
  };

  return (
    <div className={'home-bar' + (own.length ? ' own' : '')} role="group" aria-label={`Home ${word}`}>
      <span className="home-state" title={`Home is where these lights sit whenever no cue and nothing in the programmer has them — where they go back to when they're released. Their dimmer is always out at home.`}><House size={13} />Home {word}<em>{state}</em></span>
      <button className="home-set" disabled={!away.length} onClick={set}
        title={away.length ? `Make the ${word} the selected lights have now their home ${word}: they go back to it whenever no cue and nothing in the programmer has them. Saved with the show; Undo puts it back.` : `The selected lights are at their home ${word} now — change it, then set it as home`}>
        {away.length ? 'Set as home' : 'At home'}
      </button>
      {own.length > 0 && <button className="home-std" onClick={reset} title={`Put the home ${word} of ${own.length === list.length ? 'these lights' : lights(own.length)} back to Kinelight's standard (${standardIs[part]})`}>Standard</button>}
    </div>
  );
}
