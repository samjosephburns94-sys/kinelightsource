'use client';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useLumen } from './context';
import { modeChannelNames, roleLabels, rolesFor } from './roles';
import { nextFid, nextFreeAddress, patchProfile } from './store';
import type { Profile } from './types';
import { Button, Modal } from './ui';

export default function PatchDialog({ profile, preset, onClose }: { profile: Profile; preset?: { quantity?: number; universe?: number; address?: number }; onClose: () => void }) {
  const L = useLumen();
  const { show } = L;
  const [modeIndex, setModeIndex] = useState(0);
  const [quantity, setQuantity] = useState(preset?.quantity || 1);
  const [universe, setUniverse] = useState(preset?.universe ?? show.universes[0]?.id ?? 0);
  const [manual, setManual] = useState<number | null>(preset?.address ?? null);
  const [prefix, setPrefix] = useState(profile.shortName || profile.name);
  const [fid, setFid] = useState(() => nextFid(show));
  const [group, setGroup] = useState<string>('none');
  const [truss, setTruss] = useState<string>('');
  const mode = profile.modes[modeIndex] || profile.modes[0];
  const names = mode ? modeChannelNames(profile, mode) : [];
  const roles = rolesFor(names, profile.roles);
  const total = names.length * quantity;
  const auto = nextFreeAddress(show, universe, total);
  const address = manual ?? auto ?? 1;
  const end = address + total - 1;
  const clash = show.fixtures.some((f) => f.universe === universe && address <= f.address + f.channels - 1 && end >= f.address);

  const patch = () => {
    const r = patchProfile(show, profile, modeIndex, { quantity, universe, address, namePrefix: prefix, fidStart: fid, groupId: group === 'none' ? null : group === 'new' ? 'new' : Number(group), trussId: truss || null, layout: 'alternate' });
    if ('error' in r) { L.notify(r.error); return; }
    L.setShow(() => r.show);
    L.select(r.added.map((f) => f.id), 'replace');
    L.notify(`${quantity} × ${profile.name} patched to ${show.universes.find((u) => u.id === universe)?.name} at ${address}${truss ? ` and hung on ${show.trusses.find((t) => t.id === truss)?.name}` : ''}`);
    onClose();
  };

  return (
    <Modal title={profile.name} eyebrow={profile.manufacturer} onClose={onClose} wide>
      <div className="detail-body">
        <div className="patch-options">
          <label>DMX mode<select value={modeIndex} onChange={(e) => { setModeIndex(Number(e.target.value)); setManual(null); }}>{profile.modes.map((m, i) => <option key={m.name + i} value={i}>{m.name} · {m.channelNames?.length || m.channels} ch</option>)}</select></label>
          <label>How many<input type="number" min={1} max={200} value={quantity} onChange={(e) => { setQuantity(Math.max(1, Math.min(200, Number(e.target.value)))); if (preset?.address == null) setManual(null); }} /></label>
          <label>Universe<select value={universe} onChange={(e) => { setUniverse(Number(e.target.value)); setManual(null); }}>{show.universes.map((u) => <option value={u.id} key={u.id}>{u.name}</option>)}</select></label>
          <label>Start address<input type="number" min={1} max={512} value={address} onChange={(e) => setManual(Number(e.target.value))} /></label>
          <label>Name<input value={prefix} onChange={(e) => setPrefix(e.target.value)} /></label>
          <label>First fixture number<input type="number" min={1} value={fid} onChange={(e) => setFid(Number(e.target.value))} /></label>
          <label>Group<select value={group} onChange={(e) => setGroup(e.target.value)}><option value="none">No group</option><option value="new">New group “{prefix}”</option>{show.groups.map((g) => <option key={g.id} value={g.id}>Add to {g.name}</option>)}</select></label>
          <label>Hang on<select value={truss} onChange={(e) => setTruss(e.target.value)}><option value="">Not on stage yet</option>{show.trusses.map((t) => <option key={t.id} value={t.id}>{t.name} (re-space the bar evenly)</option>)}</select></label>
        </div>
        <div className={'footprint-card ' + (end > 512 || clash ? 'error' : '')}>
          <span>FOOTPRINT</span>
          <strong>{quantity} × {names.length} = {total} channels</strong>
          <small>{end > 512 ? `Runs to ${end} — past the end of the universe` : clash ? `Addresses ${address}–${end} overlap something already patched` : `Addresses ${address}–${end} · fixture numbers ${fid}–${fid + quantity - 1}`}</small>
        </div>
        <div className="channel-preview">
          <h3>Channels in this mode</h3>
          <div>{names.map((c, i) => <span key={i} className={'role-' + roles[i]}><b>{i + 1}</b>{c}<em>{roleLabels[roles[i]]}</em></span>)}</div>
        </div>
        <div className="dip-panel">
          <div><h3>DIP switches</h3><p>First fixture at {address}</p></div>
          <div className="dips">{Array.from({ length: 9 }, (_, i) => <div className={'dip ' + (address & (2 ** i) ? 'on' : '')} key={i}><i /><b>{i + 1}</b><small>{2 ** i}</small></div>)}</div>
        </div>
      </div>
      <footer className="dialog-actions">
        <span>{quantity} fixture{quantity === 1 ? '' : 's'} · {total} channels</span>
        <Button disabled={end > 512 || clash} onClick={patch}><Plus size={15} />Patch {quantity > 1 ? quantity : ''}</Button>
      </footer>
    </Modal>
  );
}
