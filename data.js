// Universes: one colour each. Doomsday is the gravity well everything falls toward.
export const UNIVERSES = [
  { id: 'u616',  name: 'Main MCU',        code: 'Earth-616',     color: '#FFC257' },
  { id: 'tva',   name: 'TVA & Loki',      code: 'Outside time',  color: '#FF7A45' },
  { id: 'fox',   name: 'Fox X-Men',       code: 'Earth-10005',   color: '#6E9BFF' },
  { id: 'e828',  name: 'Fantastic Four',  code: 'Earth-828',     color: '#8FE3FF' },
  { id: 'sony',  name: 'Sony Spider-Man', code: 'Spider-Verse',  color: '#FF5C7A' },
  { id: 'whatif',name: 'What If…?',       code: 'Alternates',    color: '#B48CFA' },
];
export const DOOM = { color: '#5EEBB5', date: '2026-12-18' };

// rel: how much it matters for Doomsday, 0–5 (our editorial call).
// d: true when that actor is announced for Avengers: Doomsday.
// disney: true when the title is a Disney+ title (availability still varies by region).
export const TITLES = [
  { id: 'im',   t: 'Iron Man', y: 2008, u: 'u616', rel: 2, disney: true, why: 'Tony Stark builds the suit and starts it all. Robert Downey Jr. comes back for Doomsday, this time as Doctor Doom.', cast: [['Tony Stark', 'Robert Downey Jr.', 'as Doctor Doom'], ['Pepper Potts', 'Gwyneth Paltrow']] },
  { id: 'av',   t: 'The Avengers', y: 2012, u: 'u616', rel: 3, disney: true, why: 'The team assembles against Loki. The 2012 Loki from this battle is the one who escapes in Endgame.', cast: [['Loki', 'Tom Hiddleston', 1], ['Thor', 'Chris Hemsworth', 1], ['Black Widow', 'Scarlett Johansson']] },
  { id: 'cw',   t: 'Captain America: Civil War', y: 2016, u: 'u616', rel: 3, disney: true, why: 'The Avengers split down the middle. Bucky and Sam, both back for Doomsday, start their story together here.', cast: [['Bucky Barnes', 'Sebastian Stan', 1], ['Sam Wilson', 'Anthony Mackie', 1], ['Ant-Man', 'Paul Rudd', 1]] },
  { id: 'iw',   t: 'Avengers: Infinity War', y: 2018, u: 'u616', rel: 4, disney: true, why: 'Thanos gathers the Infinity Stones and wipes out half of all life. The heroes lose.', cast: [['Thor', 'Chris Hemsworth', 1], ['Shuri', 'Letitia Wright', 1], ["M'Baku", 'Winston Duke', 1]] },
  { id: 'eg',   t: 'Avengers: Endgame', y: 2019, u: 'u616', rel: 5, disney: true, why: 'Time travel undoes the Snap, but a 2012 Loki slips away with the Tesseract, and the Sacred Timeline starts to break.', cast: [['Thor', 'Chris Hemsworth', 1], ['Loki (2012)', 'Tom Hiddleston', 1], ['Ant-Man', 'Paul Rudd', 1], ['Sam Wilson', 'Anthony Mackie', 1]] },
  { id: 'lk1',  t: 'Loki · Season 1', y: 2021, u: 'tva', rel: 5, disney: true, why: 'The TVA, the Sacred Timeline and He Who Remains. The season ends with the timeline branching into a multiverse.', cast: [['Loki', 'Tom Hiddleston', 1], ['Sylvie', 'Sophia Di Martino'], ['Mobius', 'Owen Wilson']] },
  { id: 'lk2',  t: 'Loki · Season 2', y: 2023, u: 'tva', rel: 5, disney: true, why: 'Loki takes his place at the end of time and holds every branch of the timeline together himself.', cast: [['Loki', 'Tom Hiddleston', 1], ['Mobius', 'Owen Wilson'], ['Ouroboros', 'Ke Huy Quan']] },
  { id: 'wi',   t: 'What If…?', y: 2021, u: 'whatif', rel: 2, disney: true, why: 'An animated tour of alternate realities, watched over by the Watcher. A primer on how wild the multiverse gets.', cast: [['The Watcher', 'Jeffrey Wright'], ['Captain Carter', 'Hayley Atwell']] },
  { id: 'nwh',  t: 'Spider-Man: No Way Home', y: 2021, u: 'u616', rel: 4, disney: false, why: 'A spell goes wrong and pulls villains and Spider-Men in from the Sony films: proof that other universes are real.', cast: [['Peter Parker', 'Tom Holland'], ['Doctor Strange', 'Benedict Cumberbatch']] },
  { id: 'mom',  t: 'Doctor Strange in the Multiverse of Madness', y: 2022, u: 'u616', rel: 4, disney: true, why: 'Strange crosses universes and learns about incursions: two universes colliding and destroying each other.', cast: [['Doctor Strange', 'Benedict Cumberbatch'], ['Wanda Maximoff', 'Elizabeth Olsen'], ['Professor X (variant)', 'Patrick Stewart', 1]] },
  { id: 'tb',   t: 'Thunderbolts*', y: 2025, u: 'u616', rel: 4, disney: true, why: 'A team of misfits becomes the New Avengers. Its end-credits scene shows the Fantastic Four arriving in their universe.', cast: [['Yelena Belova', 'Florence Pugh', 1], ['Bucky Barnes', 'Sebastian Stan', 1], ['Red Guardian', 'David Harbour', 1], ['Ghost', 'Hannah John-Kamen', 1]] },
  { id: 'xm',   t: 'X-Men', y: 2000, u: 'fox', rel: 3, disney: true, why: 'The film that started the Fox X-Men. Its Professor X, Magneto, Cyclops and Mystique all return in Doomsday.', cast: [['Professor X', 'Patrick Stewart', 1], ['Magneto', 'Ian McKellen', 1], ['Cyclops', 'James Marsden', 1], ['Mystique', 'Rebecca Romijn', 1]] },
  { id: 'dofp', t: 'X-Men: Days of Future Past', y: 2014, u: 'fox', rel: 3, disney: true, why: 'Two generations of X-Men rewrite their own timeline, years before the TVA made that a crime.', cast: [['Professor X', 'Patrick Stewart', 1], ['Magneto', 'Ian McKellen', 1], ['Beast', 'Kelsey Grammer', 1]] },
  { id: 'lo',   t: 'Logan', y: 2017, u: 'fox', rel: 2, disney: true, why: 'A farewell to Wolverine and Professor X, until Deadpool & Wolverine pulled Logan back into play.', cast: [['Logan', 'Hugh Jackman'], ['Professor X', 'Patrick Stewart', 1]] },
  { id: 'dw',   t: 'Deadpool & Wolverine', y: 2024, u: 'fox', rel: 4, disney: true, why: 'The TVA comes for the Fox universe. Forgotten heroes like Gambit get a second shot, and Gambit is back in Doomsday.', cast: [['Deadpool', 'Ryan Reynolds'], ['Wolverine', 'Hugh Jackman'], ['Gambit', 'Channing Tatum', 1]] },
  { id: 'ff',   t: 'The Fantastic Four: First Steps', y: 2025, u: 'e828', rel: 5, disney: true, why: 'Marvel’s First Family in their own retro-future Earth-828. Its mid-credits scene teases Doctor Doom.', cast: [['Mister Fantastic', 'Pedro Pascal', 1], ['Invisible Woman', 'Vanessa Kirby', 1], ['Human Torch', 'Joseph Quinn', 1], ['The Thing', 'Ebon Moss-Bachrach', 1]] },
  { id: 'sm',   t: 'Spider-Man', y: 2002, u: 'sony', rel: 2, disney: false, why: 'Tobey Maguire’s Peter Parker, who later crosses into the MCU in No Way Home.', cast: [['Peter Parker', 'Tobey Maguire'], ['Green Goblin', 'Willem Dafoe']] },
  { id: 'asm',  t: 'The Amazing Spider-Man', y: 2012, u: 'sony', rel: 1, disney: false, why: 'Andrew Garfield’s Peter Parker, also pulled into the MCU in No Way Home.', cast: [['Peter Parker', 'Andrew Garfield'], ['The Lizard', 'Rhys Ifans']] },
];
export const TIMELINE = ['im', 'av', 'cw', 'iw', 'eg'];
export const BRANCHES = ['lk1', 'wi', 'nwh', 'mom', 'dw', 'ff'];
export const byId = Object.fromEntries(TITLES.map((t) => [t.id, t]));
export const uniById = Object.fromEntries(UNIVERSES.map((u) => [u.id, u]));
export const watchUrl = (t) => 'https://www.justwatch.com/us/search?q=' + encodeURIComponent(t.t.replace(' · ', ' '));
export const trailerUrl = (t) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(t.t.replace(' · ', ' ') + ' official trailer');

// Portal themes: what each title's universe looks like from inside the portal.
// Colours and abstract motifs only, no logos. m = motif index in the tunnel shader:
// 0 hex HUD rings · 1 swirling portal · 2 split screen · 3 six-stone bands · 4 quantum fractal · 5 clock rings
// 6 ink clouds · 7 web strands · 8 mystic mandala · 9 claw slashes + halftone · 10 orbital rings + halftone
export const THEMES = {
  sacred: { name: 'The Sacred Timeline', m: 5, a: '#3A2406', b: '#FFC257', accent: '#FFC257' },
  im:   { name: 'Arc reactor',          m: 0,  a: '#3B0806', b: '#FFB938', accent: '#FF4B3A' },
  av:   { name: 'The battle of New York', m: 1, a: '#06123A', b: '#7FD8FF', accent: '#6FA8FF' },
  cw:   { name: 'Divided',              m: 2,  a: '#0B1E4A', b: '#E0303A', accent: '#E8E8EE' },
  iw:   { name: 'Six stones',           m: 3,  a: '#1A0A33', b: '#B17CFF', accent: '#B17CFF' },
  eg:   { name: 'The quantum realm',    m: 4,  a: '#2A0606', b: '#FF8E7A', accent: '#FF6B57' },
  lk1:  { name: 'Time Variance',        m: 5,  a: '#2B1406', b: '#FF8A3D', accent: '#FF8A3D' },
  lk2:  { name: 'The loom of time',     m: 5,  a: '#06220F', b: '#D9B44A', accent: '#7FD67A' },
  wi:   { name: "The Watcher's view",   m: 6,  a: '#120A2B', b: '#C9A7FF', accent: '#C9A7FF' },
  nwh:  { name: 'Web of worlds',        m: 7,  a: '#071436', b: '#FF3B4E', accent: '#FF5266' },
  sm:   { name: 'The first web',        m: 7,  a: '#140818', b: '#FF6A7E', accent: '#FF6A7E' },
  asm:  { name: 'Spun again',           m: 7,  a: '#08142A', b: '#5CC8FF', accent: '#5CC8FF' },
  mom:  { name: 'The mystic arts',      m: 8,  a: '#2A0C02', b: '#FF9A2E', accent: '#FF9A2E' },
  tb:   { name: 'The void',             m: 6,  a: '#050505', b: '#D8D8D8', accent: '#D8D8D8' },
  xm:   { name: 'Cerebro',              m: 0,  a: '#040A22', b: '#8FB3FF', accent: '#8FB3FF' },
  dofp: { name: 'A future of Sentinels', m: 4, a: '#0A0F1A', b: '#9AB8D8', accent: '#9AB8D8' },
  lo:   { name: 'The last ride',        m: 9,  a: '#1C1208', b: '#D9A35A', accent: '#D9A35A' },
  dw:   { name: 'Claws and chaos',      m: 9,  a: '#2A0306', b: '#FFD23F', accent: '#FF3446' },
  ff:   { name: 'Retro future',         m: 10, a: '#03222A', b: '#F3E7C9', accent: '#46D6E6' },
  doom: { name: 'Doomsday',             m: 1,  a: '#03140D', b: '#5EEBB5', accent: '#5EEBB5' },
};
