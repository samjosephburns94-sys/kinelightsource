/**
 * Generated looks with Claude. The Kinelight window sends a few words ("moody blue ballad") and a summary of the rig;
 * this asks Claude for looks in a fixed shape and hands them back. The API key is kept on this Mac only
 * (~/Library/Application Support/Kinelight/ai.json) and never sent to the page.
 */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';

const MODEL = 'claude-haiku-5-5';
export function aiLooks(supportDir) {
  const file = join(supportDir, 'ai.json');
  let key = '';
  const load = async () => { try { key = JSON.parse(await fs.readFile(file, 'utf8')).key || ''; } catch { key = ''; } };
  const ready = load();
  const tool = {
    name: 'make_looks',
    description: 'Return lighting looks for the rig, in the order given.',
    input_schema: {
      type: 'object', required: ['looks'],
      properties: {
        looks: {
          type: 'array', minItems: 1, maxItems: 6,
          items: {
            type: 'object', required: ['name', 'parts'],
            properties: {
              name: { type: 'string', description: 'Two or three words, evocative (e.g. "Midnight tide").' },
              vibe: { type: 'string', description: 'One short line on how it feels.' },
              parts: {
                type: 'array', minItems: 1, maxItems: 6,
                items: {
                  type: 'object', required: ['target'],
                  properties: {
                    target: { type: 'string', description: 'Which lights: "all", "movers", "colour", "odd", "even", "left", "right", or "group:<exact group name>".' },
                    colour: { type: 'string', description: 'Static colour as #rrggbb.' },
                    level: { type: 'number', minimum: 0, maximum: 1, description: 'Intensity 0..1.' },
                    position: { type: 'string', enum: ['centre', 'dsl', 'dsr', 'upstage', 'audience', 'fan', 'cross', 'home'], description: 'Where movers point.' },
                    gobo: { type: 'integer', minimum: 0, maximum: 12, description: 'Gobo on the lights that have a gobo wheel: 0 = open (no gobo), 1..n = that gobo on the wheel (see gobosPerWheel).' },
                    goboSpin: { type: 'number', minimum: 0, maximum: 1, description: 'Gobo rotation: 0 = still, 1 = fast.' },
                    prism: { type: 'boolean', description: 'Prism in (true) or out (false), on the lights that have one.' },
                    effects: {
                      type: 'array', maxItems: 3,
                      items: {
                        type: 'object', required: ['kind', 'shape'],
                        properties: {
                          kind: { type: 'string', enum: ['intensity', 'colour', 'panTilt', 'pan', 'tilt', 'zoom', 'focus', 'iris', 'frost'] },
                          shape: { type: 'string', description: 'intensity: wave:sine|wave:pulse|wave:square|wave:saw|chase|bounce|build|randomStep|strobe|flicker. colour: rainbow|twoColor|colorChase|colorFlicker. panTilt: circle|figure8|ballyhoo. pan/tilt/zoom/focus/iris/frost: wave:sine|wave:pulse|wave:square|wave:saw|wave:triangle|wave:random.' },
                          beats: { type: 'number', enum: [0.25, 0.5, 1, 2, 4, 8, 16], description: 'One cycle lasts this many beats.' },
                          size: { type: 'number', minimum: 0, maximum: 1 },
                          spread: { type: 'number', minimum: 0, maximum: 1, description: '0 = all together, 1 = one full cycle across the lights.' },
                          pattern: { type: 'string', enum: ['together', 'ltr', 'rtl', 'centre', 'edges', 'oddEven', 'pairs', 'random'] },
                          colors: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2, description: 'Colour A and B as #rrggbb for twoColor / colorChase / colorFlicker.' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
  return {
    async status() { await ready; return { hasKey: !!key, model: MODEL }; },
    async setKey(k) { await ready; key = String(k || '').trim(); try { await fs.mkdir(supportDir, { recursive: true }); await fs.writeFile(file, JSON.stringify({ key }), { mode: 0o600 }); } catch {} return { hasKey: !!key }; },
    async looks({ prompt, rig, count = 4 }) {
      await ready;
      if (!key) return { status: 400, body: { error: 'No AI key yet', noKey: true } };
      const system = `You are a lighting designer busking a live show. Make ${Math.max(1, Math.min(6, count))} distinct looks for the request, using only what this rig can do. A look is colour, effects, and texture in the air: decide for every look what the gobos and prisms do (a gobo with a slow spin and the prism in for texture, open and no prism for a clean punchy stage, and so on) and vary that between looks. Prefer bold, musical choices: colour contrast between groups, effects synced to the beat. Where the lights point is the operator's — it is kept as it is — so do not rely on position or movement to make a look work. Keep each look to 1–4 parts. Rig: ${JSON.stringify(rig).slice(0, 6000)}`;
      try {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: MODEL, max_tokens: 2500, system, tools: [tool], tool_choice: { type: 'tool', name: 'make_looks' }, messages: [{ role: 'user', content: String(prompt || 'Surprise me').slice(0, 500) }] }),
          signal: AbortSignal.timeout(30000),
        });
        const d = await r.json();
        if (!r.ok) return { status: 502, body: { error: d?.error?.message || `Claude said ${r.status}`, badKey: r.status === 401 } };
        const use = (d.content || []).find((c) => c.type === 'tool_use');
        return { status: 200, body: { looks: use?.input?.looks || [], model: MODEL } };
      } catch (e) { return { status: 502, body: { error: `Couldn't reach Claude (${e.message || e}) — check the internet connection` } }; }
    },
  };
}
