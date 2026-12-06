'use client';
import { Modal } from './ui';

export const shortcuts: [string, [string, string][]][] = [
  ['Screens', [['⌥1 – ⌥0', 'Control, Shows, Stage, Fixtures, Library, Groups, Looks, Pyro, Tracking, Output'], ['⌘ ,', 'Settings'], ['⌘K', 'Command palette — jump anywhere'], ['Tab / ⇧Tab', 'Move between buttons and fields; Enter or Space presses']]],
  ['Track (any screen)', [['P', 'Play / pause the loaded piece'], [', / .', 'Back / forward 1 s (⇧ 5 s) — the lights follow'], ['Home', 'Back to the start'], ['V', 'Video wall: video / black'], ['R', 'Record on / off — while playing, GO or Q drops a cue at the playhead; on Control, click the bar to add one there']]],
  ['Control show bar', [['+ / −', 'Zoom the bar in / out (or ⌘-scroll / pinch on it)'], ['Click', 'Scrub — or, with REC on, add a cue there'], ['Drag a cue', 'Move it along the timeline'], ['← →', 'Nudge the selected cue (or the playhead) one frame — ⇧ ten'], ['Enter', 'REC on: add a cue at the playhead'], ['Delete', 'Take the selected cue off the timeline']]],
  ['Programmer', [['[ / ]', 'Previous / next tab (Colour, Gobo, Position…)']]],
  ['Run the show', [['Space / G', 'GO — next cue (into the next piece too)'], ['⇧ Space', 'BACK — previous cue'], ['J', 'Go to a cue by its number'], ['B', 'Blackout on / off'], ['T', 'Tap the tempo'], ['L', 'Looks: pick one (or its number), R records a new one'], ['Q', 'Record a cue']]],
  ['Select', [['1 – 9', 'Select group 1–9 (⇧ adds)'], ['⌘A', 'Select everything on stage'], ['Esc', 'Clear the selection'], ['⌘G', 'Make a group from the selection'], ['⇧ click', 'Add to / remove from the selection']]],
  ['Selected lights', [['F', 'Full'], ['H', 'Half'], ['O', 'Out'], ['U', 'Highlight — full open white, press again to put back'], ['⌘C / ⌘V', 'Copy one light\'s settings / paste onto the selection'], ['← → ↑ ↓', 'Nudge pan / tilt (⇧ for bigger steps)'], ['Delete', 'Release them to home (Control)'], ['⇧ Delete', 'Release everything (Control)']]],
  ['Piece timeline (Shows)', [['Space / Q', 'GO / record a cue — dropped on the timeline when REC is on'], ['Delete', 'Delete the selected event'], ['Double-click', 'Add an event on that lane']]],
  ['Editing', [['⌘Z / ⇧⌘Z', 'Undo / redo changes to the show'], ['Delete ×2', 'Take off the stage (Stage) · delete from the show (Patch)'], ['⌥ drag', 'Move without snapping (Stage)'], ['Enter / ⌫', 'Finish a curtain / remove its last point'], ['⌘K', 'Command palette'], ['?', 'This list']]],
];

export default function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" eyebrow="LUMEN" onClose={onClose} className="shortcuts-dialog">
      <div className="shortcut-grid">{shortcuts.map(([title, list]) => (
        <section key={title}><h3>{title}</h3>{list.map(([k, what]) => <div className="shortcut" key={k}><kbd>{k}</kbd><span>{what}</span></div>)}</section>
      ))}</div>
    </Modal>
  );
}
