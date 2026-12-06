/**
 * LEE and Rosco (Roscolux) colour filters by number and name, with an RGB to mix them on LED lights.
 * The colours are approximations for LEDs (a gel's look depends on the lamp behind it), so they're a starting point.
 */
export type Gel = { maker: 'LEE' | 'Rosco'; code: string; name: string; hex: string };

const lee: [string, string, string][] = [
  ['002', 'Rose Pink', '#ff4fa3'], ['003', 'Lavender Tint', '#efe3f4'], ['004', 'Medium Bastard Amber', '#ffc29a'], ['007', 'Pale Yellow', '#fffbc2'],
  ['008', 'Dark Salmon', '#ff8a66'], ['009', 'Pale Amber Gold', '#ffd8a0'], ['010', 'Medium Yellow', '#ffe600'], ['013', 'Straw Tint', '#ffe9b8'],
  ['015', 'Deep Straw', '#ffc800'], ['017', 'Surprise Peach', '#e8a080'], ['019', 'Fire', '#ff3d0a'], ['020', 'Medium Amber', '#ffa64d'],
  ['021', 'Gold Amber', '#ff8c1a'], ['022', 'Dark Amber', '#ff6a00'], ['024', 'Scarlet', '#f5193a'], ['025', 'Sunset Red', '#ff5a3c'],
  ['026', 'Bright Red', '#e0102e'], ['027', 'Medium Red', '#c51d34'], ['029', 'Plasa Red', '#b5102a'], ['035', 'Light Pink', '#ffc4d2'],
  ['036', 'Medium Pink', '#ff9ec0'], ['046', 'Dark Magenta', '#c8007a'], ['048', 'Rose Purple', '#d07ae0'], ['049', 'Medium Red Purple', '#b0207a'],
  ['052', 'Light Lavender', '#d8b8f0'], ['053', 'Paler Lavender', '#e4ddf3'], ['058', 'Lavender', '#9070d8'], ['061', 'Mist Blue', '#dbeef8'],
  ['063', 'Pale Blue', '#c5e2f5'], ['068', 'Sky Blue', '#3a8fe0'], ['071', 'Tokyo Blue', '#1a1270'], ['075', 'Evening Blue', '#4f87d6'],
  ['079', 'Just Blue', '#1e56c8'], ['085', 'Deeper Blue', '#183ca8'], ['088', 'Lime Green', '#c8f060'], ['089', 'Moss Green', '#38c06a'],
  ['090', 'Dark Yellow Green', '#209040'], ['101', 'Yellow', '#ffd400'], ['102', 'Light Amber', '#ffc860'], ['103', 'Straw', '#ffe8a8'],
  ['104', 'Deep Amber', '#ffb000'], ['105', 'Orange', '#ff6a13'], ['106', 'Primary Red', '#d71920'], ['107', 'Light Rose', '#ff8fa8'],
  ['109', 'Light Salmon', '#ff9a9a'], ['110', 'Middle Rose', '#ff8cb8'], ['111', 'Dark Pink', '#ff5e9a'], ['113', 'Magenta', '#e0007a'],
  ['115', 'Peacock Blue', '#00b0b0'], ['116', 'Medium Blue-Green', '#00a39a'], ['117', 'Steel Blue', '#b8e0f0'], ['118', 'Light Blue', '#00b5e2'],
  ['119', 'Dark Blue', '#173f8a'], ['120', 'Deep Blue', '#0b2f9a'], ['121', 'LEE Green', '#7ce04a'], ['122', 'Fern Green', '#40c040'],
  ['124', 'Dark Green', '#0f8a4a'], ['126', 'Mauve', '#a4246a'], ['127', 'Smokey Pink', '#c06080'], ['128', 'Bright Pink', '#e9468f'],
  ['132', 'Medium Blue', '#2a6ad8'], ['134', 'Golden Amber', '#ff9a50'], ['135', 'Deep Golden Amber', '#ff5a10'], ['136', 'Pale Lavender', '#e0c8f0'],
  ['137', 'Special Lavender', '#c8b0f0'], ['138', 'Pale Green', '#e0f8a8'], ['139', 'Primary Green', '#008c45'], ['141', 'Bright Blue', '#2aa0e8'],
  ['142', 'Pale Violet', '#a898f0'], ['143', 'Pale Navy Blue', '#5a8ab8'], ['144', 'No Colour Blue', '#a8d8f0'], ['147', 'Apricot', '#f8a36f'],
  ['148', 'Bright Rose', '#ff2a7a'], ['151', 'Gold Tint', '#ffcaa8'], ['152', 'Pale Gold', '#ffd2a8'], ['153', 'Pale Salmon', '#ffb8b8'],
  ['154', 'Pale Rose', '#ffd2cc'], ['156', 'Chocolate', '#c09070'], ['157', 'Pink', '#ff6a8a'], ['158', 'Deep Orange', '#ff7a00'],
  ['159', 'No Colour Straw', '#fff6dc'], ['161', 'Slate Blue', '#6aa8e0'], ['162', 'Bastard Amber', '#ffd2b4'], ['164', 'Flame Red', '#ff3010'],
  ['165', 'Daylight Blue', '#50a0e8'], ['166', 'Pale Red', '#ff4a5a'], ['169', 'Lilac Tint', '#f0e2f2'], ['170', 'Deep Lavender', '#c890e8'],
  ['172', 'Lagoon Blue', '#20b0c8'], ['174', 'Dark Steel Blue', '#7ab8e8'], ['176', 'Loving Amber', '#ffa8a0'], ['179', 'Chrome Orange', '#ffaa20'],
  ['180', 'Dark Lavender', '#8050d0'], ['181', 'Congo Blue', '#24135f'], ['182', 'Light Red', '#ff2020'], ['183', 'Moonlight Blue', '#2898e0'],
  ['184', 'Cosmetic Peach', '#ffe0d0'], ['186', 'Cosmetic Silver Rose', '#f8d8e0'], ['187', 'Cosmetic Rouge', '#ffc8c8'], ['188', 'Cosmetic Highlight', '#fff0e0'],
  ['189', 'Cosmetic Silver Moss', '#e8f0d8'], ['191', 'Cosmetic Aqua Blue', '#d8f0f0'], ['192', 'Flesh Pink', '#ff8aa8'], ['194', 'Surprise Pink', '#b8a0e8'],
  ['195', 'Zenith Blue', '#2050c0'], ['196', 'True Blue', '#68b0e8'], ['197', 'Alice Blue', '#5a78d0'], ['198', 'Palace Blue', '#4040b8'],
  ['199', 'Regal Blue', '#4a3ab0'], ['200', 'Double CT Blue', '#6a9ce8'], ['201', 'Full CT Blue', '#a7c7e7'], ['202', 'Half CT Blue', '#cfe0f2'],
  ['203', 'Quarter CT Blue', '#e4eef8'], ['218', 'Eighth CT Blue', '#f0f5fb'], ['204', 'Full CT Orange', '#f7a35c'], ['205', 'Half CT Orange', '#ffc890'],
  ['206', 'Quarter CT Orange', '#ffe0c0'], ['223', 'Eighth CT Orange', '#fff0e0'], ['285', 'Three Quarter CT Orange', '#ffb478'], ['286', 'One and a Half CT Orange', '#f08c3c'],
  ['287', 'Double CT Orange', '#e87828'], ['281', 'Three Quarter CT Blue', '#b8d2ee'], ['283', 'One and a Half CT Blue', '#88b4e8'],
  ['244', 'LEE Plus Green', '#d8f0b0'], ['245', 'Half Plus Green', '#e8f6d0'], ['246', 'Quarter Plus Green', '#f2fae6'],
  ['247', 'LEE Minus Green', '#f8c8e8'], ['248', 'Half Minus Green', '#fbe0f0'], ['249', 'Quarter Minus Green', '#fdeef6'],
  ['700', 'Perfect Lavender', '#b070e0'], ['701', 'Provence', '#c090e8'], ['702', 'Special Pale Lavender', '#e0d0f4'], ['703', 'Cold Lavender', '#b8a8f0'],
  ['704', 'Lily', '#e0b0f0'], ['706', 'King Fals Lavender', '#7a40d0'], ['707', 'Ultimate Violet', '#7020c0'], ['708', 'Cool Lavender', '#d8d0f8'],
  ['709', 'Electric Lilac', '#9898f0'], ['710', 'Spir Special Blue', '#6a8ae8'], ['711', 'Cold Blue', '#90b8e8'], ['712', 'Bedford Blue', '#6a98e0'],
  ['713', 'J. Winter Blue', '#2040a8'], ['714', 'Elysian Blue', '#2860d0'], ['715', 'Cabana Blue', '#2a50c8'], ['716', 'Mikkel Blue', '#1838b0'],
  ['721', 'Berry Blue', '#2070d8'], ['722', 'Bray Blue', '#20a0d8'], ['723', 'Virgin Blue', '#30b0e8'], ['724', 'Ocean Blue', '#40b8e0'],
  ['725', 'Old Steel Blue', '#a8d0e8'], ['727', 'QFD Blue', '#0070c8'], ['728', 'Steel Green', '#b8e8d0'], ['729', 'Scuba Blue', '#00a0b0'],
  ['730', 'Liberty Green', '#c0f0d8'], ['731', 'Dirty Ice', '#d8f0e0'], ['733', 'Damp Squib', '#b0d8c0'], ['735', 'Velvet Green', '#20a070'],
  ['736', 'Twickenham Green', '#108040'], ['738', 'JAS Green', '#a0e040'], ['740', 'Aurora Borealis Green', '#40a050'], ['741', 'Mustard Yellow', '#e0c040'],
  ['742', 'Bram Brown', '#e0a060'], ['744', 'Dirty White', '#f8e8c0'], ['746', 'Brown', '#b06030'], ['747', 'Easy White', '#fff2e0'],
  ['748', 'Seedy Pink', '#e05a8a'], ['749', 'Hampshire Rose', '#f8c0d0'], ['765', 'LEE Yellow', '#ffe040'], ['767', 'Oklahoma Yellow', '#fff060'],
  ['768', 'Egg Yolk Yellow', '#ffc020'], ['770', 'Burnt Yellow', '#ffb030'], ['773', 'Cardbox Amber', '#ffc080'], ['774', 'Soft Amber Key 1', '#ffe0c0'],
  ['775', 'Soft Amber Key 2', '#ffd0a0'], ['776', 'Nectarine', '#ffa070'], ['777', 'Rust', '#e05010'], ['778', 'Millennium Gold', '#ff8a20'],
  ['779', 'Bastard Pink', '#ffb090'], ['780', 'AS Golden Amber', '#ff7a20'], ['781', 'Terry Red', '#ff4010'], ['787', 'Marius Red', '#c01020'],
  ['789', 'Blood Red', '#a00818'], ['790', 'Moroccan Pink', '#ffb8c0'], ['793', 'Vanity Fair', '#e0408a'], ['794', 'Pretty n Pink', '#ff70a8'],
  ['795', 'Magical Magenta', '#d02090'], ['797', 'Deep Purple', '#6010a0'], ['798', 'Chrysalis Pink', '#b070d0'], ['799', 'Special KH Lavender', '#5030b0'],
];

const rosco: [string, string, string][] = [
  ['R01', 'Light Bastard Amber', '#ffd8c0'], ['R02', 'Bastard Amber', '#ffc8a8'], ['R03', 'Dark Bastard Amber', '#ffb890'], ['R04', 'Medium Bastard Amber', '#ffc29a'],
  ['R05', 'Rose Tint', '#ffe0e4'], ['R06', 'No Color Straw', '#fff6dc'], ['R07', 'Pale Yellow', '#fffbc2'], ['R08', 'Pale Gold', '#ffd8b0'],
  ['R09', 'Pale Amber Gold', '#ffd0a0'], ['R10', 'Medium Yellow', '#ffe600'], ['R11', 'Light Straw', '#fff0b0'], ['R12', 'Straw', '#ffea80'],
  ['R13', 'Straw Tint', '#ffe9b8'], ['R14', 'Medium Straw', '#ffd060'], ['R15', 'Deep Straw', '#ffc800'], ['R16', 'Light Amber', '#ffc070'],
  ['R17', 'Light Flame', '#ffa080'], ['R18', 'Flame', '#ff8040'], ['R19', 'Fire', '#ff3d0a'], ['R20', 'Medium Amber', '#ffa64d'],
  ['R21', 'Golden Amber', '#ff8a30'], ['R22', 'Deep Amber', '#ff6a10'], ['R23', 'Orange', '#ff6a13'], ['R24', 'Scarlet', '#ff3030'],
  ['R25', 'Orange Red', '#ff4010'], ['R26', 'Light Red', '#e01020'], ['R27', 'Medium Red', '#c51d34'], ['R30', 'Light Salmon Pink', '#ffb0a0'],
  ['R31', 'Salmon Pink', '#ff9a8a'], ['R32', 'Medium Salmon Pink', '#ff7a6a'], ['R33', 'No Color Pink', '#ffd8e0'], ['R34', 'Flesh Pink', '#ffa0b0'],
  ['R35', 'Light Pink', '#ffc4d2'], ['R36', 'Medium Pink', '#ff9ec0'], ['R37', 'Pale Rose Pink', '#ffc8e0'], ['R38', 'Light Rose', '#ffa8c8'],
  ['R39', 'Skelton Exotic Sangria', '#c0108a'], ['R40', 'Light Salmon', '#ff8070'], ['R41', 'Salmon', '#ff6058'], ['R42', 'Deep Salmon', '#ff4048'],
  ['R43', 'Deep Pink', '#ff4a8a'], ['R44', 'Middle Rose', '#ff70b0'], ['R45', 'Rose', '#f03a8a'], ['R46', 'Magenta', '#d0007a'],
  ['R47', 'Light Rose Purple', '#d070d0'], ['R48', 'Rose Purple', '#c060d8'], ['R49', 'Medium Purple', '#9020b0'], ['R50', 'Mauve', '#a03a80'],
  ['R51', 'Surprise Pink', '#d8b8f0'], ['R52', 'Light Lavender', '#d0b0f0'], ['R53', 'Pale Lavender', '#e4ddf3'], ['R54', 'Special Lavender', '#e0c8f0'],
  ['R55', 'Lilac', '#c0a0f0'], ['R56', 'Gypsy Lavender', '#8030c0'], ['R57', 'Lavender', '#a080e0'], ['R58', 'Deep Lavender', '#8060d8'],
  ['R59', 'Indigo', '#4010a0'], ['R60', 'No Color Blue', '#d8ecf8'], ['R61', 'Mist Blue', '#dbeef8'], ['R62', 'Booster Blue', '#c0dcf4'],
  ['R63', 'Pale Blue', '#c5e2f5'], ['R64', 'Light Steel Blue', '#90c8f0'], ['R65', 'Daylight Blue', '#60a8e8'], ['R66', 'Cool Blue', '#b0e0f0'],
  ['R67', 'Light Sky Blue', '#40a0e8'], ['R68', 'Sky Blue', '#3a80e0'], ['R69', 'Brilliant Blue', '#2070d0'], ['R70', 'Nile Blue', '#a0e0f0'],
  ['R71', 'Sea Blue', '#40b8e0'], ['R72', 'Azure Blue', '#40a8e8'], ['R73', 'Peacock Blue', '#00a8b8'], ['R74', 'Night Blue', '#2030a0'],
  ['R76', 'Light Green Blue', '#3088c0'], ['R77', 'Green Blue', '#1060b0'], ['R78', 'Trudy Blue', '#6080d8'], ['R79', 'Bright Blue', '#1850c0'],
  ['R80', 'Primary Blue', '#1040c0'], ['R81', 'Urban Blue', '#3070d8'], ['R82', 'Surprise Blue', '#3030b0'], ['R83', 'Medium Blue', '#1a3aa8'],
  ['R84', 'Zephyr Blue', '#3a5ac0'], ['R85', 'Deep Blue', '#0b2f9a'], ['R86', 'Pea Green', '#90e040'], ['R87', 'Pale Yellow Green', '#e0f8a0'],
  ['R88', 'Light Green', '#a8f070'], ['R89', 'Moss Green', '#38c06a'], ['R90', 'Dark Yellow Green', '#209040'], ['R91', 'Primary Green', '#008c45'],
  ['R92', 'Turquoise', '#00c0b0'], ['R93', 'Blue Green', '#00a090'], ['R94', 'Kelly Green', '#00a050'], ['R95', 'Medium Blue Green', '#008a8a'],
  ['R96', 'Lime', '#e0f840'], ['R99', 'Chocolate', '#c09070'], ['R312', 'Canary', '#fff040'], ['R318', 'Mayan Sun', '#ffa040'],
  ['R321', 'Soft Golden Amber', '#ffa060'], ['R325', 'Henna Sky', '#ff7050'], ['R332', 'Cherry Rose', '#e0206a'], ['R333', 'Blush Pink', '#ffc0c0'],
  ['R336', 'Billington Pink', '#ffa0c0'], ['R337', 'True Pink', '#ff90b8'], ['R339', 'Broadway Pink', '#ff4090'], ['R342', 'Rose Pink', '#ff4fa3'],
  ['R344', 'Follies Pink', '#ff40b0'], ['R355', 'Pale Violet', '#b0a0f0'], ['R356', 'Middle Lavender', '#b090e8'], ['R357', 'Royal Lavender', '#9060d8'],
  ['R358', 'Rose Indigo', '#8040c0'], ['R359', 'Medium Violet', '#7040c8'], ['R364', 'Blue Bell', '#90a8e8'], ['R366', 'Cornflower', '#8ab0e8'],
  ['R368', 'Winkler Blue', '#2a70d8'], ['R370', 'Italian Blue', '#00a8c8'], ['R374', 'Sea Green', '#00a080'], ['R375', 'Cerulean Blue', '#00a0d8'],
  ['R376', 'Bermuda Blue', '#0090c0'], ['R377', 'Iris Purple', '#5030b8'], ['R378', 'Alice Blue', '#5a78d0'], ['R382', 'Congo Blue', '#24135f'],
  ['R383', 'Sapphire Blue', '#1830a0'], ['R385', 'Royal Blue', '#3020a8'], ['R388', 'Gaslight Green', '#c0f0a0'], ['R389', 'Chroma Green', '#20c040'],
  ['R3202', 'Full Blue (CTB)', '#a7c7e7'], ['R3204', 'Half Blue (1/2 CTB)', '#cfe0f2'], ['R3206', 'Third Blue (1/3 CTB)', '#dae7f5'], ['R3208', 'Quarter Blue (1/4 CTB)', '#e4eef8'],
  ['R3216', 'Eighth Blue (1/8 CTB)', '#f0f5fb'], ['R3407', 'Roscosun CTO', '#f7a35c'], ['R3408', 'Roscosun 1/2 CTO', '#ffc890'], ['R3409', 'Roscosun 1/4 CTO', '#ffe0c0'],
  ['R3410', 'Roscosun 1/8 CTO', '#fff0e0'], ['R3304', 'Tough Plusgreen', '#d8f0b0'], ['R3308', 'Tough Minusgreen', '#f8c8e8'],
];

export const gelList: Gel[] = [
  ...lee.map(([code, name, hex]) => ({ maker: 'LEE' as const, code, name, hex })),
  ...rosco.map(([code, name, hex]) => ({ maker: 'Rosco' as const, code, name, hex })),
];

/** Gels matching what was typed: a number ("106", "R27", "L106"), a name ("congo") or a maker ("lee blue"). */
export function searchGels(query: string, limit = 40): Gel[] {
  const words = query.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = gelList.map((g) => {
    const code = g.code.toLowerCase(), hay = `${g.maker} ${g.code} ${g.name}${/ct orange|cto\b/i.test(g.name) ? ' cto' : ''}${/ct blue|ctb\b/i.test(g.name) ? ' ctb' : ''}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      const bare = w.replace(/^(l|r)(?=\d)/, '');
      if (w === code || bare === code.replace(/^r/, '')) score += 10;
      else if (code.replace(/^r/, '').startsWith(bare) && /\d/.test(bare)) score += 5;
      else if (w === 'lee' ? g.maker === 'LEE' : w === 'rosco' || w === 'roscolux' ? g.maker === 'Rosco' : hay.includes(w)) score += 2;
      else return null;
      if (/^r\d/.test(w) && g.maker !== 'Rosco') return null;
      if (/^l\d/.test(w) && g.maker !== 'LEE') return null;
    }
    return { g, score };
  }).filter((x): x is { g: Gel; score: number } => !!x);
  hits.sort((a, b) => b.score - a.score || a.g.maker.localeCompare(b.g.maker) || a.g.code.localeCompare(b.g.code, undefined, { numeric: true }));
  return hits.slice(0, limit).map((x) => x.g);
}
