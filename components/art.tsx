/** Drawings only: the feast on the opening screens, one small plate per kind of dish, and the delivery scooter. */

const round = Math.round;
/** Grains and sprinkles: evenly spread inside a circle, in a fixed pattern. */
const scatter = (n: number, cx: number, cy: number, r: number) =>
  Array.from({ length: n }, (_, i) => {
    const d = r * Math.sqrt((i + 0.5) / n), a = i * 2.4;
    return { x: round(cx + d * Math.cos(a)), y: round(cy + d * Math.sin(a)), turn: (i * 67) % 180, i };
  });

function Bowl({ x, y, r, fill, shade, children }: { x: number; y: number; r: number; fill: string; shade: string; children?: React.ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cx={r * 0.12} cy={r * 0.2} r={r * 1.02} fill="#0b3d27" opacity=".35" />
      <circle r={r} fill="#e9eef0" /><circle r={r * 0.9} fill="#a9b8bd" /><circle r={r * 0.82} fill={shade} />
      <circle cx={r * 0.04} cy={r * 0.06} r={r * 0.76} fill={fill} />
      {children}
      <path d={`M${-r * 0.92} ${-r * 0.2}A${r * 0.94} ${r * 0.94} 0 0 1 ${-r * 0.1} ${-r * 0.94}`} fill="none" stroke="#fff" strokeWidth={r * 0.07} strokeLinecap="round" />
    </g>
  );
}
const Coriander = ({ x, y, turn = 0, size = 1 }: { x: number; y: number; turn?: number; size?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}>
    <path d="M0 14C-2 6-14 6-13-3-7-4-9-12 0-13 9-12 7-4 13-3 14 6 2 6 0 14Z" fill="#3f9b3a" /><path d="M0 12V-8M0 2l-7-5M0 2l7-5" stroke="#a8d96c" strokeWidth="1.6" fill="none" />
  </g>
);

/** A banana-leaf meal seen from above. Light comes from the top left. */
export function Feast() {
  return (
    <svg className="feast" viewBox="0 0 800 600" aria-hidden="true">
      <defs>
        <linearGradient id="leaf-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8fd05a" /><stop offset="1" stopColor="#5cb046" /></linearGradient>
        <linearGradient id="leaf-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#55a942" /><stop offset="1" stopColor="#2f8440" /></linearGradient>
        <linearGradient id="dosa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd37a" /><stop offset=".55" stopColor="#eea13a" /><stop offset="1" stopColor="#bf6a1c" /></linearGradient>
        <clipPath id="leaf"><path d="M18 392C70 170 330 30 772 70c22 6 18 40 14 66C742 420 520 580 250 566 110 560 6 500 18 392Z" /></clipPath>
      </defs>
      <path d="M34 418C86 196 346 56 788 96c22 6 18 40 14 66C758 446 536 606 266 592 126 586 22 526 34 418Z" fill="#06301e" opacity=".45" />
      <g clipPath="url(#leaf)">
        <path d="M0 0h800v110C520 190 260 290 0 470Z" fill="url(#leaf-a)" /><path d="M800 90C520 190 260 290 0 450v150h800Z" fill="url(#leaf-b)" />
        {Array.from({ length: 15 }, (_, i) => {
          const x = 70 + i * 50, y = round(424 - i * 24 + i * i * 0.18);
          return <path key={i} d={`M${x} ${y}q60-110 150-190M${x} ${y}q90 70 110 220`} fill="none" stroke={i % 2 ? '#a9df74' : '#2c7a3a'} strokeWidth="3" opacity=".4" />;
        })}
        <path d="M0 462C260 290 520 190 800 98" fill="none" stroke="#d5f0a0" strokeWidth="11" /><path d="M0 467C260 295 520 195 800 103" fill="none" stroke="#2c7a3a" strokeWidth="3" opacity=".5" />
      </g>

      <g transform="translate(330 262) rotate(-24)">
        <path d="M-268 26C-270-40-240-52-190-50L236-34c40 4 44 74 2 82l-430 28c-46 2-74-10-76-50Z" fill="#0b3d27" opacity=".35" transform="translate(14 24)" />
        <path d="M-268 10C-270-56-240-68-190-66L236-50c40 4 44 74 2 82l-430 28c-46 2-74-10-76-50Z" fill="url(#dosa)" />
        <path d="M-196 60C-244 62-268 48-268 10-270-56-240-68-190-66c-30 14-38 96-6 126Z" fill="#8f4a14" /><path d="M-202 48c-34 2-52-10-52-38 0-40 16-60 44-62-22 24-20 78 8 100Z" fill="#f3c84b" />
        <circle cx="-236" cy="4" r="9" fill="#ffe08a" /><circle cx="-226" cy="24" r="7" fill="#d9a02c" /><circle cx="-228" cy="-20" r="6" fill="#4f9d3c" />
        <path d="M-170-54 230-39" stroke="#fff0bf" strokeWidth="8" strokeLinecap="round" opacity=".75" />
        {scatter(30, 20, -4, 100).map((p) => <ellipse key={p.i} cx={p.x * 2 - 20} cy={round(p.y * 0.36)} rx={9 + (p.i % 4) * 5} ry={3 + (p.i % 3)} fill="#b9641b" opacity=".38" />)}
      </g>

      <g transform="translate(560 372)">
        <circle cx="12" cy="20" r="122" fill="#0b3d27" opacity=".35" /><circle r="120" fill="#c8441f" /><circle r="110" fill="#8e2a12" /><circle cx="4" cy="6" r="102" fill="#eba62d" />
        {scatter(150, 2, 4, 98).map((p) => <rect key={p.i} x={p.x - 9} y={p.y - 2} width="19" height="5" rx="2.5" transform={`rotate(${p.turn} ${p.x} ${p.y})`} fill={['#fff6dc', '#ffe39a', '#fff', '#f7b500'][p.i % 4]} />)}
        <path d="M-52-20c10-30 58-34 70-6 8 22-10 44-36 42-26 0-42-14-34-36Z" fill="#a9481c" /><path d="M-44-20c10-22 46-24 54-4-14-8-34-8-54 4Z" fill="#dd7c35" />
        <path d="M14 34c14-20 52-14 54 10 0 20-24 30-42 22-14-6-20-20-12-32Z" fill="#a9481c" /><path d="M20 36c12-12 36-8 40 6-12-8-26-8-40-6Z" fill="#dd7c35" />
        <path d="M-70 40c20 24 46 32 74 26-22 14-66 6-74-26Z" fill="#d32f1c" /><path d="M-70 40q-10-4-12-12" stroke="#3f9b3a" strokeWidth="5" fill="none" strokeLinecap="round" />
        <Coriander x={36} y={-50} turn={30} size={1.3} /><Coriander x={-20} y={34} turn={-40} size={1.1} /><Coriander x={64} y={0} turn={100} />
        <path d="M-110-42A118 118 0 0 1-30-113" fill="none" stroke="#ff9a6b" strokeWidth="7" strokeLinecap="round" />
      </g>

      <Bowl x={218} y={458} r={70} fill="#e2742a" shade="#a8480f">
        {scatter(7, 0, 4, 40).map((p) => <circle key={p.i} cx={p.x} cy={p.y} r={6 + (p.i % 3) * 2} fill={['#f7b500', '#c8441f', '#ffcf6b'][p.i % 3]} />)}
        <Coriander x={-12} y={-14} turn={20} size={0.9} /><Coriander x={24} y={14} turn={-60} size={0.7} />
      </Bowl>
      <Bowl x={366} y={486} r={54} fill="#fffaf0" shade="#d9d2bd">
        {scatter(12, 2, 4, 32).map((p) => <circle key={p.i} cx={p.x} cy={p.y} r="2.6" fill="#4a2a1a" />)}<Coriander x={6} y={2} turn={-30} size={0.9} />
      </Bowl>
      <Bowl x={472} y={150} r={50} fill="#d32f1c" shade="#8e1a10"><circle cx="-8" cy="-10" r="8" fill="#ff7a5c" opacity=".7" /><Coriander x={12} y={10} turn={60} size={0.7} /></Bowl>
      <Bowl x={682} y={170} r={62} fill="#d98f3e" shade="#9a5a1c">
        {[[-16, -14], [20, -4], [-6, 22]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="19" fill="#6d2a10" /><circle cx={x - 5} cy={y - 6} r="8" fill="#b9602c" /></g>)}
      </Bowl>
      <g transform="translate(104 470) rotate(-18)"><path d="M-30 6A32 32 0 0 0 34 6Z" fill="#0b3d27" opacity=".35" transform="translate(5 8)" /><path d="M-32 0A32 32 0 0 0 32 0Z" fill="#7dbb2c" /><path d="M-26 0A26 26 0 0 0 26 0Z" fill="#eaf7a8" /><path d="M0 0v24M0 0l-17 17M0 0l17 17" stroke="#a9d14a" strokeWidth="3" /></g>
    </svg>
  );
}

/** Which plate stands for a dish, by its name. The names come from the dataset; anything else gets the curry. */
const KINDS: [string, RegExp][] = [
  ['rice', /biryani|rice|khichdi|upma/i],
  ['noodles', /noodle|manchurian/i],
  ['dosa', /dosa|paratha|roll|south indian|breakfast/i],
  ['idli', /idli|vada\b(?! pav)|rasmalai/i],
  ['sweet', /jamun|brownie|chikki|custard|dessert/i],
  ['snack', /pav|puri|dabeli|bhature|chaat|snack|street/i],
  ['green', /salad|sprout|bowl|thali|healthy|light|halka/i],
  ['fish', /fish|prawn|crab/i],
  ['chai', /chai|garam|nashta/i],
];
export const dishKind = (name: string) => KINDS.find(([, words]) => words.test(name))?.[0] ?? 'curry';

const FOOD: Record<string, React.ReactNode> = {
  empty: <circle cx="32" cy="32" r="17" fill="none" stroke="#d3dcd2" strokeWidth="2" />,
  curry: <><circle cx="32" cy="32" r="21" fill="#a63410" /><circle cx="33" cy="33" r="19" fill="#e2621f" />{[[24, 25], [38, 28], [28, 40]].map(([x, y]) => <g key={x}><rect x={x - 5} y={y - 4} width="12" height="10" rx="3" fill="#e9c98f" /><rect x={x - 5} y={y - 5} width="11" height="8" rx="3" fill="#fff4d6" /></g>)}<Coriander x={40} y={40} turn={40} size={0.45} /></>,
  rice: <><circle cx="32" cy="32" r="21" fill="#e09a1f" />{scatter(44, 32, 32, 18).map((p) => <rect key={p.i} x={p.x - 3} y={p.y - 1} width="7" height="2.4" rx="1.2" transform={`rotate(${p.turn} ${p.x} ${p.y})`} fill={['#fff6dc', '#ffe39a', '#fff'][p.i % 3]} />)}<path d="M23 28c4-9 17-8 18 0 1 7-6 10-11 9-5 0-9-4-7-9Z" fill="#a9481c" /><path d="M26 27c4-5 10-5 13-1-4-2-9-2-13 1Z" fill="#dd7c35" /><Coriander x={40} y={42} turn={20} size={0.5} /></>,
  noodles: <><circle cx="32" cy="32" r="21" fill="#a8480f" />{[4, 8, 12, 16].map((r) => <circle key={r} cx={32 + (r % 3)} cy="32" r={r} fill="none" stroke={r % 8 ? '#ffd37a' : '#f0b244'} strokeWidth="3" />)}<path d="M20 24l10 5M42 38l-9 5" stroke="#3f9b3a" strokeWidth="3.4" strokeLinecap="round" /><path d="M40 21l4 8M22 40l5 5" stroke="#d32f1c" strokeWidth="3.4" strokeLinecap="round" /></>,
  dosa: <><g transform="rotate(-24 32 32)"><path d="M8 30c0-9 3-10 9-10l34 3c6 1 6 14 0 15l-34 5c-6 0-9-4-9-13Z" fill="#bf6a1c" /><path d="M8 28c0-9 3-10 9-10l34 3c6 1 6 12 0 13l-34 5c-6 0-9-2-9-11Z" fill="#f3b04c" /><path d="M17 21l33 3" stroke="#ffe3a0" strokeWidth="2.4" strokeLinecap="round" /><path d="M25 31h6M36 29h7M20 26h3" stroke="#c9782a" strokeWidth="2" strokeLinecap="round" /></g><circle cx="44" cy="45" r="7.5" fill="#d9d2bd" /><circle cx="44" cy="45" r="6" fill="#fffaf0" /></>,
  idli: <>{[[24, 27], [41, 27], [32, 41]].map(([x, y]) => <g key={x}><circle cx={x + 1} cy={y + 2} r="9.5" fill="#cfc6ab" /><circle cx={x} cy={y} r="9.5" fill="#fffaf0" /><circle cx={x - 2} cy={y - 2} r="4.5" fill="#fff" /></g>)}<Coriander x={33} y={31} size={0.4} /></>,
  sweet: <><circle cx="32" cy="32" r="20" fill="#d98f3e" />{[[25, 26], [40, 29], [30, 41]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="8" fill="#6d2a10" /><circle cx={x - 2} cy={y - 3} r="3" fill="#b9602c" /></g>)}</>,
  snack: <>{[[22, 24], [41, 24], [32, 42]].map(([x, y]) => <g key={x}><circle cx={x + 1} cy={y + 2} r="10" fill="#a9581a" /><circle cx={x} cy={y} r="10" fill="#efb04a" /><circle cx={x} cy={y} r="5.5" fill="#c8441f" /><circle cx={x - 1} cy={y - 1} r="2" fill="#5cb046" /></g>)}</>,
  green: <><circle cx="32" cy="32" r="21" fill="#2f8440" /><Coriander x={24} y={26} turn={-20} size={0.8} /><Coriander x={41} y={27} turn={50} size={0.8} /><Coriander x={31} y={42} turn={160} size={0.8} /><circle cx="39" cy="40" r="5" fill="#d32f1c" /><circle cx="24" cy="38" r="5" fill="#ffd45c" /><circle cx="33" cy="27" r="4" fill="#fff4d6" /></>,
  fish: <><path d="M12 33c8-14 26-15 34-3l8-7v20l-8-7c-8 11-26 10-34-3Z" fill="#a9481c" /><path d="M12 31c8-13 26-14 34-2l8-7v18l-8-7c-8 10-26 10-34-2Z" fill="#ee8c3a" /><circle cx="20" cy="29" r="2" fill="#3b1508" /><path d="M28 23q5 8 0 16M36 24q4 6 0 13" stroke="#b9541d" strokeWidth="2.4" fill="none" /></>,
  chai: <><circle cx="32" cy="32" r="18" fill="#fff" /><circle cx="32" cy="32" r="15" fill="#8f4a14" /><circle cx="31" cy="31" r="13" fill="#c98145" /><path d="M24 28q8-6 15 1" stroke="#ecc08f" strokeWidth="2.6" fill="none" strokeLinecap="round" /><path d="M50 26c8 0 8 12 0 12" fill="none" stroke="#fff" strokeWidth="4" /></>,
};
/** A small plate for a dish. Decoration only: the name is always written next to it. */
export const Plate = ({ name }: { name: string }) => (
  <svg className="plate" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="33" cy="34" r="29" fill="#0b3d27" opacity=".13" /><circle cx="32" cy="32" r="28.5" fill="#fbfcf8" stroke="#d3dfcb" /><circle cx="32" cy="32" r="24" fill="#eef1ea" />
    {FOOD[name && dishKind(name)] ?? FOOD.empty}
  </svg>
);

export const Scooter = () => (
  <svg className="scooter" viewBox="0 0 72 52" aria-hidden="true">
    <rect x="4" y="8" width="24" height="20" rx="3" fill="#f7b500" /><path d="M4 16h24" stroke="#d98a00" strokeWidth="3" />
    <path d="M8 38c0-8 6-10 14-10h16l8-2 6 14H10Z" fill="#d63a12" /><path d="M46 12l8 26" stroke="#3a4a42" strokeWidth="4" strokeLinecap="round" /><path d="M40 11h9" stroke="#3a4a42" strokeWidth="4" strokeLinecap="round" />
    <path d="M30 26c0-9 3-14 8-14s6 4 5 8l4 5" fill="none" stroke="#0d4a30" strokeWidth="7" strokeLinecap="round" /><circle cx="37" cy="5" r="5" fill="#0d4a30" />
    {[18, 56].map((x) => <g key={x}><circle cx={x} cy="42" r="8" fill="#17231c" /><circle cx={x} cy="42" r="3.4" fill="#dfe6df" /></g>)}
  </svg>
);
