// Pure conversion from an Open Fixture Library fixture JSON to a Kinelight profile.
// Shared by the bridge (server/ofl-index.mjs) and the browser (single-file import).

const colorRoles = { red: 'red', green: 'green', blue: 'blue', white: 'white', 'warm white': 'white', 'cold white': 'white', amber: 'amber', uv: 'uv', cyan: 'cyan', magenta: 'magenta', yellow: 'yellow', lime: 'lime', indigo: 'blue' };

function capabilityList(channel) {
  if (!channel) return [];
  if (channel.capability) return [channel.capability];
  return channel.capabilities || [];
}

function dmxValue(value, fine) {
  if (value == null) return null;
  const max = fine ? 65535 : 255;
  if (typeof value === 'string' && value.endsWith('%')) return Math.round((parseFloat(value) / 100) * max);
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roleFor(channel) {
  const caps = capabilityList(channel);
  const types = caps.map((c) => c.type);
  const first = caps[0] || {};
  if (types.includes('Intensity')) return 'intensity';
  if (first.type === 'ColorIntensity') return colorRoles[String(first.color || '').toLowerCase()] || null;
  if (types.includes('PanContinuous') || types.includes('TiltContinuous')) return 'spin';
  if (types.includes('Pan')) return 'pan';
  if (types.includes('Tilt')) return 'tilt';
  if (types.includes('ShutterStrobe')) return 'strobe';
  if (types.includes('Zoom')) return 'zoom';
  if (types.includes('Focus')) return 'focus';
  if (types.includes('Iris')) return 'iris';
  if (types.includes('Frost')) return 'frost';
  if (types.includes('Prism') || types.includes('PrismRotation')) return 'prism';
  if (types.includes('ColorTemperature')) return 'cto';
  if (types.includes('PanTiltSpeed')) return 'speed';
  if (types.includes('Maintenance')) return 'control';
  if (types.includes('WheelSlot') || types.includes('WheelRotation') || types.includes('WheelSlotRotation')) {
    const wheel = String(caps.find((c) => c.wheel)?.wheel || '').toLowerCase();
    if (wheel.includes('gobo')) return types.includes('WheelSlotRotation') ? 'goboRotation' : 'gobo';
    if (wheel.includes('colo')) return 'colorWheel';
  }
  return null;
}

const rangeTypes = new Set(['WheelSlot', 'WheelShake', 'WheelRotation', 'WheelSlotRotation', 'Prism', 'PrismRotation', 'ShutterStrobe', 'Frost', 'Effect', 'ColorPreset']);

function slotLabel(fixture, wheelName, slotNumber) {
  const wheel = fixture.wheels?.[wheelName];
  if (!wheel || slotNumber == null) return { label: `Slot ${slotNumber}` };
  const slot = wheel.slots?.[Math.floor(slotNumber) - 1];
  if (!slot) return { label: `Slot ${slotNumber}` };
  const idx = Math.floor(slotNumber);
  const half = slotNumber % 1 ? ' (split)' : '';
  if (slot.type === 'Open') return { label: 'Open', type: 'open' };
  if (slot.type === 'Color') return { label: (slot.name || `Colour ${idx}`) + half, color: slot.colors?.[0] };
  if (slot.type === 'Gobo') return { label: (slot.name || `Gobo ${idx}`) + half, resource: typeof slot.resource === 'string' ? slot.resource.replace(/^gobos\//, '') : undefined };
  if (slot.type === 'Prism') return { label: slot.name || `Prism ${slot.facets ? slot.facets + '-facet' : ''}`.trim(), type: 'prism' };
  return { label: (slot.name || `${slot.type} ${idx}`) + half };
}

/**
 * A rotation speed as a signed number: + clockwise, − anticlockwise, 0 stopped. "fast"/"slow" become 1 / 0.1;
 * rpm, Hz and % stay as numbers (scaled to −1…1 across the channel afterwards).
 */
function speedNum(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  if (s === 'stop') return 0;
  const ccw = /ccw/.test(s), sign = ccw ? -1 : 1;
  if (/^fast/.test(s)) return sign;
  if (/^slow/.test(s)) return sign * 0.1;
  const m = s.match(/^(-?[\d.]+)\s*(rpm|hz|%|bpm)?/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return (m[2] === '%' ? n / 100 : n) * (ccw ? -1 : 1);
}
/** An angle in degrees ("90deg", or "50%" of a turn). */
function angleNum(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase(), m = s.match(/^(-?[\d.]+)\s*(deg|%)?/);
  if (!m) return null;
  return m[2] === '%' ? (parseFloat(m[1]) / 100) * 360 : parseFloat(m[1]);
}

/** DMX ranges worth showing as buttons: wheel slots, gobo/prism rotation, shake and shutter modes. */
function rangesFor(fixture, channelKey, channel) {
  const caps = capabilityList(channel).filter((c) => c.dmxRange && rangeTypes.has(c.type));
  if (caps.length < 2) return null;
  const out = [];
  for (const c of caps) {
    const [from, to] = c.dmxRange;
    const wheel = c.wheel || channelKey;
    let t = 'other', l = c.comment || c.type, color, gobo;
    const extra = {};
    if (c.type === 'WheelSlot' && c.slotNumber == null) {
      // A range that scrolls between two slots (e.g. half colours): "Red → Blue".
      const a = c.slotNumberStart != null ? slotLabel(fixture, wheel, c.slotNumberStart).label : null, z = c.slotNumberEnd != null ? slotLabel(fixture, wheel, c.slotNumberEnd).label : null;
      t = 'slot'; l = c.comment || (a && z ? `${a} → ${z}` : 'Wheel scroll');
    }
    else if (c.type === 'WheelSlot') { const s = slotLabel(fixture, wheel, c.slotNumber); t = s.type || 'slot'; l = s.label; color = s.color; if (s.resource) gobo = s.resource; }
    else if (c.type === 'WheelShake') {
      t = 'shake';
      const speed = c.shakeSpeed || (c.shakeSpeedStart ? `${c.shakeSpeedStart}${c.shakeSpeedEnd ? '→' + c.shakeSpeedEnd : ''}` : '');
      const a = speedNum(c.shakeSpeedStart ?? c.shakeSpeed), z = speedNum(c.shakeSpeedEnd ?? c.shakeSpeed);
      if (a != null && z != null) extra.s = [Math.abs(a), Math.abs(z)];
      if (c.slotNumber != null) extra.n = c.slotNumber;
      if (c.slotNumber == null) l = c.comment || `Shake ${speed}`.trim();
      else { const s = slotLabel(fixture, wheel, c.slotNumber); l = `${s.label} shake${speed && !c.comment ? ' ' + speed : ''}`; color = s.color; }
    }
    else if (c.type === 'WheelRotation' || c.type === 'WheelSlotRotation' || c.type === 'PrismRotation' || c.type === 'Rotation') {
      const what = c.type === 'PrismRotation' ? 'Prism ' : '';
      if (c.angle != null || c.angleStart != null) {
        // Indexed: turned to a fixed angle.
        t = 'index'; extra.a = [angleNum(c.angleStart ?? c.angle), angleNum(c.angleEnd ?? c.angle)];
        l = c.comment || `${what}Index ${c.angleStart ?? c.angle}${c.angleEnd ? '→' + c.angleEnd : ''}`;
      } else {
        t = 'rotate';
        const a = speedNum(c.speedStart ?? c.speed), z = speedNum(c.speedEnd ?? c.speed);
        if (a != null && z != null) extra.s = [a, z];
        l = c.comment || (c.speedStart || c.speed ? `${what}Rotate ${c.speedStart || c.speed}${c.speedEnd ? '→' + c.speedEnd : ''}` : `${what}Rotate`);
      }
      if (c.slotNumber != null) extra.n = c.slotNumber;
    }
    else if (c.type === 'Prism') { t = 'prism'; l = c.comment || 'Prism on'; }
    else if (c.type === 'ShutterStrobe') { t = c.shutterEffect === 'Open' && !/puls|strob|random|rnd|ramp|burst|lightning|effect/i.test(c.comment || '') ? 'open' : c.shutterEffect === 'Closed' ? 'closed' : 'strobe'; l = c.comment || (c.shutterEffect === 'Strobe' ? 'Strobe' : c.shutterEffect || 'Shutter'); if (c.randomTiming) l += ' (random)'; }
    const r = { d: [from, to], t, l: String(l).slice(0, 40) };
    if (color) r.c = color;
    if (gobo) r.g = gobo;
    if (c.type === 'WheelSlot' && c.slotNumber != null) r.n = c.slotNumber;
    Object.assign(r, extra);
    out.push(r);
  }
  // Speeds in rpm / Hz / bpm: scale to −1…1 across the channel (fastest = 1), keeping the direction.
  const sp = out.filter((r) => r.s), mx = Math.max(0, ...sp.flatMap((r) => r.s.map(Math.abs)));
  if (mx > 1) for (const r of sp) r.s = r.s.map((v) => Math.round((v / mx) * 1000) / 1000);
  for (const r of out) if (r.a && r.a.some((v) => v == null)) delete r.a;
  return out;
}

function homeFor(channel, role) {
  if (!channel) return 0;
  if (role === 'pan' || role === 'tilt') return 128;
  if (role === 'strobe') {
    const open = capabilityList(channel).find((c) => c.type === 'ShutterStrobe' && c.shutterEffect === 'Open');
    if (open?.dmxRange) return open.dmxRange[0];
  }
  if (role === 'intensity') return 0;
  if (role === 'spin') {
    const stop = capabilityList(channel).find((c) => c.type === 'NoFunction' || /stop/i.test(String(c.speed || c.speedStart || '')) || String(c.speed) === '0');
    if (stop?.dmxRange) return Math.round((stop.dmxRange[0] + stop.dmxRange[1]) / 2);
  }
  const value = dmxValue(channel.defaultValue, false);
  return value == null ? 0 : Math.max(0, Math.min(255, value));
}

function pixelKeys(fixture) {
  const matrix = fixture.matrix;
  if (!matrix) return [];
  if (matrix.pixelKeys) return matrix.pixelKeys.flat(3).filter(Boolean);
  const [x = 1, y = 1, z = 1] = matrix.pixelCount || [];
  const keys = [];
  for (let k = 1; k <= z; k++) for (let j = 1; j <= y; j++) for (let i = 1; i <= x; i++) {
    keys.push(y === 1 && z === 1 ? String(i) : x === 1 && z === 1 ? String(j) : z === 1 ? `(${i}, ${j})` : `(${i}, ${j}, ${k})`);
  }
  return keys;
}

function expandMode(fixture, mode) {
  const out = [];
  const pixels = pixelKeys(fixture);
  for (const entry of mode.channels || []) {
    if (entry === null) { out.push(null); continue; }
    if (typeof entry === 'string') { out.push(entry); continue; }
    if (entry.insert === 'matrixChannels') {
      const repeat = Array.isArray(entry.repeatFor) ? entry.repeatFor : entry.repeatFor === 'eachPixelGroup' ? Object.keys(fixture.matrix?.pixelGroups || {}) : pixels;
      const templates = entry.templateChannels || [];
      if (entry.channelOrder === 'perChannel') { for (const t of templates) for (const key of repeat) out.push(t ? t.replace(/\$pixelKey/g, key) : null); }
      else { for (const key of repeat) for (const t of templates) out.push(t ? t.replace(/\$pixelKey/g, key) : null); }
    }
  }
  return out;
}

export function profileFromOfl(fixture, manufacturerKey, fixtureKey, manufacturerName) {
  const available = fixture.availableChannels || {};
  const templates = fixture.templateChannels || {};
  // Map every channel key (including fine aliases and template instances) to its definition.
  const lookup = (name) => {
    if (!name) return { channel: null, fine: false };
    if (available[name]) return { channel: available[name], fine: false, base: name };
    for (const [key, ch] of Object.entries(available)) if ((ch.fineChannelAliases || []).includes(name)) return { channel: ch, fine: true, base: key };
    for (const [key, ch] of Object.entries(templates)) {
      const pattern = new RegExp('^' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\$pixelKey', '(.+)') + '$');
      if (pattern.test(name)) return { channel: ch, fine: false, base: key };
      for (const alias of ch.fineChannelAliases || []) {
        const fp = new RegExp('^' + alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\$pixelKey', '(.+)') + '$');
        if (fp.test(name)) return { channel: ch, fine: true, base: key };
      }
    }
    return { channel: null, fine: false };
  };
  const roles = {};
  const ranges = {};
  const modes = (fixture.modes || []).map((mode) => {
    const names = expandMode(fixture, mode);
    const channelNames = names.map((n, i) => n || `Unused ${i + 1}`);
    const homeValues = names.map((n) => {
      const { channel, fine } = lookup(n);
      let role = roleFor(channel);
      if (fine && role) role = role === 'pan' ? 'panFine' : role === 'tilt' ? 'tiltFine' : role === 'intensity' ? 'intensityFine' : 'fine';
      if (n && role) roles[n] = role;
      if (n && !fine && channel && !ranges[n]) { const r = rangesFor(fixture, lookup(n).base || n, channel); if (r) ranges[n] = r; }
      return fine ? 0 : homeFor(channel, role);
    });
    return { name: mode.name, shortName: mode.shortName || mode.name, channels: channelNames.length, channelNames, homeValues };
  });
  const focus = fixture.physical?.focus || {};
  const lens = fixture.physical?.lens || {};
  const physical = {};
  if (focus.panMax) physical.panMax = focus.panMax === 'infinite' ? 540 : focus.panMax;
  if (focus.tiltMax) physical.tiltMax = focus.tiltMax === 'infinite' ? 270 : focus.tiltMax;
  if (lens.degreesMinMax) physical.beam = lens.degreesMinMax;
  if (fixture.physical?.weight) physical.weight = fixture.physical.weight;
  return {
    manufacturerKey, fixtureKey, manufacturer: manufacturerName || manufacturerKey,
    name: fixture.name, shortName: fixture.shortName || fixture.name, categories: fixture.categories || [],
    modes, channels: Object.keys(available), roles, ...(Object.keys(ranges).length ? { ranges } : {}), ...(Object.keys(physical).length ? { physical } : {}), source: 'OFL',
  };
}
