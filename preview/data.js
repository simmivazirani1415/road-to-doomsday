// Road to Doomsday · content module (v5). Unofficial, non-commercial fan guide.
// Facts checked 2026-12-15 against data.corrected.js, factcheck-titles.md and factcheck-story.md,
// plus fresh checks of every release date and phase. Sources: data-notes.md (same folder).
//
// Field notes
//   released   US release date (series: premiere date of that season or series).
//   phase      Marvel Studios' official MCU phase; null for Fox and Sony films, which are not MCU.
//   storyIdx   sort key for the story-order view (in-universe chronology). Steps of 10 leave room to insert.
//   storyWhen  short, honest label of when/where the title is set.
//   happens    what happens, one sentence, at most 140 characters.
//   why        why it matters for Doomsday, one sentence, at most 170 characters, facts only.
//   joins      verifiable links this title sets up or connects to (post-credits scenes, crossovers, time travel).
//   cast       [role, actor, inDoomsday, doomRole?]. inDoomsday is true only when Marvel or Disney has
//              officially announced the actor for Avengers: Doomsday. The optional 4th item names the role
//              the actor plays in Doomsday when it differs from the role in this title.
//   rel        0–5, how much it matters for Doomsday (editorial).
//   essential  the short list for a busy fan (reasons in data-notes.md).
//   disney     true when the title is a Disney+ title (availability still varies by region).

// lane: row on the metro map. Earth-616 is the centre; the rows are ordered so crossover lines stay short.
export const UNIVERSES = [
  { id: 'u616',   name: 'Main MCU',        code: 'Earth-616',            color: '#FFC257', lane: 0 },
  { id: 'tva',    name: 'TVA & Loki',      code: 'Outside time',         color: '#FF7A45', lane: -1 },
  { id: 'fox',    name: 'Fox X-Men',       code: 'Earth-10005',          color: '#6E9BFF', lane: -2 },
  { id: 'whatif', name: 'What If…?',       code: 'Watcher’s multiverse', color: '#B48CFA', lane: -3 },
  { id: 'e828',   name: 'Fantastic Four',  code: 'Earth-828',            color: '#8FE3FF', lane: 1 },
  { id: 'sony',   name: 'Sony Spider-Man', code: 'No Earth number',      color: '#FF5C7A', lane: 2 },
];

export const DOOM = { color: '#3DFF8A', core: '#04FC9D', brass: '#D4AF55', cloak: '#0F3321', date: '2026-12-18' };

export const TITLES = [
  {
    id: 'im', t: 'Iron Man', kind: 'film', released: '2008-05-02', y: 2008, u: 'u616', phase: 'Phase One',
    storyIdx: 30, storyWhen: 'Set in 2008',
    happens: 'Held captive in Afghanistan, Tony Stark builds an armored suit to escape and becomes Iron Man.',
    why: 'Robert Downey Jr. started the MCU here as Tony Stark, and he returns in Doomsday in a new role as Doctor Doom.',
    joins: [{ to: 'av', note: 'Nick Fury’s post-credits scene brings up the Avengers Initiative' }],
    cast: [['Tony Stark', 'Robert Downey Jr.', true, 'Doctor Doom'], ['Pepper Potts', 'Gwyneth Paltrow', false]],
    rel: 2, essential: false, disney: true,
  },
  {
    id: 'av', t: 'The Avengers', kind: 'film', released: '2012-05-04', y: 2012, u: 'u616', phase: 'Phase One',
    storyIdx: 40, storyWhen: 'Set in 2012',
    happens: 'Loki leads an alien army into New York, and Nick Fury’s heroes come together as the Avengers to stop him.',
    why: 'The 2012 Loki from this battle is the one who escapes in Endgame, and Tom Hiddleston, Chris Hemsworth and Chris Evans are all back in Doomsday.',
    joins: [{ to: 'eg', note: 'Endgame’s time heist goes back to this 2012 battle' }],
    cast: [['Loki', 'Tom Hiddleston', true], ['Thor', 'Chris Hemsworth', true], ['Steve Rogers', 'Chris Evans', true], ['Black Widow', 'Scarlett Johansson', false]],
    rel: 3, essential: false, disney: true,
  },
  {
    id: 'cw', t: 'Captain America: Civil War', kind: 'film', released: '2016-05-06', y: 2016, u: 'u616', phase: 'Phase Three',
    storyIdx: 60, storyWhen: 'Set in 2016',
    happens: 'The Avengers split over the Sokovia Accords, which would put them under UN control, and end up fighting each other.',
    why: 'Bucky and Sam, both back for Doomsday, fight on the same side for the first time, two years after clashing in The Winter Soldier.',
    joins: [],
    cast: [['Steve Rogers', 'Chris Evans', true], ['Bucky Barnes', 'Sebastian Stan', true], ['Sam Wilson', 'Anthony Mackie', true], ['Ant-Man', 'Paul Rudd', true]],
    rel: 3, essential: false, disney: true,
  },
  {
    id: 'iw', t: 'Avengers: Infinity War', kind: 'film', released: '2018-04-27', y: 2018, u: 'u616', phase: 'Phase Three',
    storyIdx: 70, storyWhen: 'Set in 2018',
    happens: 'Thanos gathers all six Infinity Stones and wipes out half of all life, and the heroes lose.',
    why: 'It is on Marvel’s official Doomsday watch list, Endgame picks up from its ending, and Thor, Shuri and M’Baku, all announced for Doomsday, fight in it.',
    joins: [],
    cast: [['Thor', 'Chris Hemsworth', true], ['Shuri', 'Letitia Wright', true], ["M'Baku", 'Winston Duke', true]],
    rel: 4, essential: true, disney: true,
  },
  {
    id: 'eg', t: 'Avengers: Endgame', kind: 'film', released: '2019-04-26', y: 2019, u: 'u616', phase: 'Phase Three',
    storyIdx: 90, storyWhen: '2018, then 2023',
    happens: 'Five years after the Snap, the Avengers travel back in time, including to 2012, to collect the Stones and undo it.',
    why: 'A 2012 Loki escapes with the Tesseract, a branch the TVA arrests him for in Loki, and Steve stays in the past with Peggy; Evans and Atwell return in Doomsday.',
    joins: [{ to: 'lk1', note: 'The 2012 Loki escapes with the Tesseract' }],
    cast: [['Thor', 'Chris Hemsworth', true], ['Loki (2012)', 'Tom Hiddleston', true], ['Steve Rogers', 'Chris Evans', true], ['Peggy Carter', 'Hayley Atwell', true], ['Ant-Man', 'Paul Rudd', true], ['Sam Wilson', 'Anthony Mackie', true]],
    rel: 5, essential: true, disney: true,
  },
  {
    id: 'lk1', t: 'Loki · Season 1', kind: 'series', released: '2021-06-09', y: 2021, u: 'tva', phase: 'Phase Four',
    storyIdx: 100, storyWhen: 'Outside time, from 2012',
    happens: 'The TVA arrests the escaped 2012 Loki; he and a variant, Sylvie, reach the End of Time, where she kills He Who Remains.',
    why: 'Sylvie’s act branches the Sacred Timeline into a multiverse, and Tom Hiddleston plays Loki again in Doomsday.',
    joins: [{ to: 'dw', note: 'The TVA, first seen here, pulls Deadpool out of his universe' }],
    // Owen Wilson says he shot Doomsday scenes as Mobius (GQ, Dec 2026), but Marvel has not announced him.
    cast: [['Loki', 'Tom Hiddleston', true], ['Sylvie', 'Sophia Di Martino', false], ['Mobius', 'Owen Wilson', false]],
    rel: 5, essential: true, disney: true,
  },
  {
    id: 'lk2', t: 'Loki · Season 2', kind: 'series', released: '2023-10-05', y: 2023, u: 'tva', phase: 'Phase Five',
    storyIdx: 110, storyWhen: 'Outside time',
    happens: 'As the TVA’s Temporal Loom fails, Loki destroys it and takes its place, holding every branch of time together himself.',
    why: 'It ends with Loki holding the whole multiverse together at the End of Time, and Tom Hiddleston plays Loki again in Doomsday.',
    joins: [],
    // Owen Wilson: actor-confirmed for Doomsday, not officially announced (see lk1).
    cast: [['Loki', 'Tom Hiddleston', true], ['Mobius', 'Owen Wilson', false], ['Ouroboros', 'Ke Huy Quan', false]],
    rel: 5, essential: true, disney: true,
  },
  {
    id: 'wi', t: 'What If…?', kind: 'series', released: '2021-08-11', y: 2021, u: 'whatif', phase: 'Phase Four',
    storyIdx: 120, storyWhen: 'Alternate realities',
    happens: 'The Watcher looks in on alternate realities, such as one where Peggy Carter takes the super-soldier serum instead of Steve.',
    why: 'Hayley Atwell voices Captain Carter, a Peggy Carter variant, here, and she plays Peggy Carter in Doomsday.',
    joins: [{ to: 'mom', note: 'A live-action Captain Carter, played by Hayley Atwell, sits on the Illuminati' }],
    cast: [['The Watcher', 'Jeffrey Wright', false], ['Captain Carter', 'Hayley Atwell', true, 'Peggy Carter']],
    rel: 2, essential: false, disney: true,
  },
  {
    id: 'nwh', t: 'Spider-Man: No Way Home', kind: 'film', released: '2021-12-17', y: 2021, u: 'u616', phase: 'Phase Four',
    storyIdx: 130, storyWhen: 'Set in 2024',
    happens: 'After his identity is exposed, Peter asks Doctor Strange for a spell that goes wrong and pulls in visitors from other universes.',
    why: 'It proves other universes are real by bringing two other Spider-Men and their villains in from the Sony films.',
    joins: [{ to: 'mom', note: 'Its final post-credits scene is a teaser for Multiverse of Madness' }],
    cast: [['Peter Parker', 'Tom Holland', false], ['Doctor Strange', 'Benedict Cumberbatch', false]],
    rel: 4, essential: false, disney: false,
  },
  {
    id: 'mom', t: 'Doctor Strange in the Multiverse of Madness', kind: 'film', released: '2022-05-06', y: 2022, u: 'u616', phase: 'Phase Four',
    storyIdx: 140, storyWhen: 'Set in 2024',
    happens: 'Doctor Strange crosses the multiverse to protect America Chavez, a teen who can travel between universes, from Wanda.',
    why: 'It explains incursions, two universes colliding and destroying each other, and Doomsday’s synopsis puts three universes on a collision course.',
    joins: [],
    cast: [['Doctor Strange', 'Benedict Cumberbatch', false], ['Wanda Maximoff', 'Elizabeth Olsen', false], ['Professor X (Earth-838)', 'Patrick Stewart', true, 'Professor X of the original X-Men films']],
    rel: 4, essential: true, disney: true,
  },
  {
    id: 'tb', t: 'Thunderbolts*', kind: 'film', released: '2025-05-02', y: 2025, u: 'u616', phase: 'Phase Five',
    storyIdx: 150, storyWhen: 'Set in 2027',
    happens: 'Yelena, Bucky and other outcasts, set up to kill each other, team up instead and end up presented as the New Avengers.',
    why: 'Six of its cast are announced for Doomsday, and its post-credits scene shows a Fantastic Four spacecraft arriving in their universe from another dimension.',
    joins: [{ to: 'ff', note: 'Post-credits: a ship with the Fantastic Four logo enters Earth-616’s orbit' }],
    cast: [['Yelena Belova', 'Florence Pugh', true], ['Bucky Barnes', 'Sebastian Stan', true], ['Red Guardian', 'David Harbour', true], ['Ghost', 'Hannah John-Kamen', true], ['Sentry', 'Lewis Pullman', true], ['U.S. Agent', 'Wyatt Russell', true]],
    rel: 4, essential: true, disney: true,
  },
  {
    id: 'xm', t: 'X-Men', kind: 'film', released: '2000-07-14', y: 2000, u: 'fox', phase: null,
    storyIdx: 10, storyWhen: 'Set in the 2000s',
    happens: 'Wolverine and Rogue join Professor X’s X-Men, who stop Magneto’s plan to turn world leaders into mutants.',
    why: 'Patrick Stewart, Ian McKellen, James Marsden and Rebecca Romijn all play Professor X, Magneto, Cyclops and Mystique again in Doomsday.',
    joins: [],
    cast: [['Professor X', 'Patrick Stewart', true], ['Magneto', 'Ian McKellen', true], ['Cyclops', 'James Marsden', true], ['Mystique', 'Rebecca Romijn', true]],
    rel: 3, essential: true, disney: true,
  },
  {
    id: 'dofp', t: 'X-Men: Days of Future Past', kind: 'film', released: '2014-05-23', y: 2014, u: 'fox', phase: null,
    storyIdx: 80, storyWhen: '2023 and 1973',
    happens: 'In a 2023 overrun by Sentinels, the X-Men send Wolverine’s mind back to 1973 to rewrite their own timeline.',
    why: 'Patrick Stewart, Ian McKellen and Kelsey Grammer play Professor X, Magneto and Beast here, and all three are announced for Doomsday.',
    joins: [],
    cast: [['Professor X', 'Patrick Stewart', true], ['Magneto', 'Ian McKellen', true], ['Beast', 'Kelsey Grammer', true]],
    rel: 3, essential: false, disney: true,
  },
  {
    id: 'lo', t: 'Logan', kind: 'film', released: '2017-03-03', y: 2017, u: 'fox', phase: null,
    storyIdx: 160, storyWhen: 'Set in 2029',
    happens: 'In 2029, an aging Logan cares for an ailing Charles Xavier and protects a young mutant, Laura.',
    why: 'Deadpool & Wolverine later made Logan’s death here the reason Deadpool’s universe was dying, and Patrick Stewart is back as Professor X in Doomsday.',
    joins: [{ to: 'dw', note: 'Logan’s death is why Deadpool’s universe is dying' }],
    cast: [['Logan', 'Hugh Jackman', false], ['Professor X', 'Patrick Stewart', true]],
    rel: 2, essential: false, disney: true,
  },
  {
    id: 'dw', t: 'Deadpool & Wolverine', kind: 'film', released: '2024-07-26', y: 2024, u: 'fox', phase: 'Phase Five',
    storyIdx: 170, storyWhen: 'Earth-10005, after Logan',
    happens: 'A rogue TVA agent plans to erase Deadpool’s dying universe, so Deadpool teams up with a Wolverine from another world to save it.',
    why: 'It brings the TVA to the Fox universe, Earth-10005, and gives forgotten heroes a second shot, including Channing Tatum’s Gambit, who is back in Doomsday.',
    joins: [],
    cast: [['Deadpool', 'Ryan Reynolds', false], ['Wolverine', 'Hugh Jackman', false], ['Gambit', 'Channing Tatum', true]],
    rel: 4, essential: false, disney: true,
  },
  {
    id: 'ff', t: 'The Fantastic Four: First Steps', kind: 'film', released: '2025-07-25', y: 2025, u: 'e828', phase: 'Phase Six',
    storyIdx: 180, storyWhen: 'Earth-828, 1960s',
    happens: 'On a 1960s-style Earth-828, the Fantastic Four face Galactus and the Silver Surfer as Sue and Reed’s son Franklin is born.',
    why: 'All four of its leads are announced for Doomsday, and its mid-credits scene teases Doctor Doom, face unseen, beside young Franklin.',
    joins: [{ to: 'doom', note: 'Mid-credits: Doom, face unseen, meets Franklin' }],
    cast: [['Mister Fantastic', 'Pedro Pascal', true], ['Invisible Woman', 'Vanessa Kirby', true], ['Human Torch', 'Joseph Quinn', true], ['The Thing', 'Ebon Moss-Bachrach', true]],
    rel: 5, essential: true, disney: true,
  },
  {
    id: 'sm', t: 'Spider-Man', kind: 'film', released: '2002-05-03', y: 2002, u: 'sony', phase: null,
    storyIdx: 20, storyWhen: 'Early 2000s',
    happens: 'Bitten by a genetically altered spider, Peter Parker becomes Spider-Man and faces the Green Goblin.',
    why: 'Tobey Maguire’s Peter Parker from this film later crosses into the MCU in No Way Home.',
    joins: [{ to: 'nwh', note: 'Tobey Maguire’s Peter Parker crosses into the MCU' }],
    cast: [['Peter Parker', 'Tobey Maguire', false], ['Green Goblin', 'Willem Dafoe', false]],
    rel: 2, essential: false, disney: false,
  },
  {
    id: 'asm', t: 'The Amazing Spider-Man', kind: 'film', released: '2012-07-03', y: 2012, u: 'sony', phase: null,
    storyIdx: 50, storyWhen: 'Early 2010s',
    happens: 'A new Peter Parker digs into his parents’ past and faces the Lizard, his father’s old partner Dr. Curt Connors.',
    why: 'Andrew Garfield’s Peter Parker from this film is also pulled into the MCU in No Way Home.',
    joins: [{ to: 'nwh', note: 'Andrew Garfield’s Peter Parker crosses into the MCU' }],
    cast: [['Peter Parker', 'Andrew Garfield', false], ['The Lizard', 'Rhys Ifans', false]],
    rel: 1, essential: false, disney: false,
  },
  {
    id: 'doom', t: 'Avengers: Doomsday', kind: 'film', released: '2026-12-18', y: 2026, u: 'u616', phase: 'Phase Six',
    storyIdx: 190, storyWhen: 'Not yet revealed',
    happens: 'Marvel’s synopsis: heroes from three distinct universes are set on a deadly collision course and face an existential threat.',
    why: 'Actors from the Avengers, Thunderbolts*, Wakanda, Fantastic Four and original X-Men films are all announced for it, with Robert Downey Jr. as Doctor Doom.',
    joins: [],
    cast: [
      ['Doctor Doom', 'Robert Downey Jr.', true], ['Steve Rogers', 'Chris Evans', true], ['Thor', 'Chris Hemsworth', true],
      ['Captain America (Sam Wilson)', 'Anthony Mackie', true], ['Loki', 'Tom Hiddleston', true], ['Yelena Belova', 'Florence Pugh', true],
      ['Mister Fantastic', 'Pedro Pascal', true], ['Invisible Woman', 'Vanessa Kirby', true], ['Professor X', 'Patrick Stewart', true], ['Magneto', 'Ian McKellen', true],
    ],
    rel: 5, essential: true, disney: false,
  },
];

const last = (ids) => [...ids.filter((id) => id !== 'doom'), 'doom'];
export const RELEASE_ORDER = last(TITLES.slice().sort((a, b) => a.released.localeCompare(b.released)).map((t) => t.id));
export const STORY_ORDER = last(TITLES.slice().sort((a, b) => a.storyIdx - b.storyIdx).map((t) => t.id));
export const byId = Object.fromEntries(TITLES.map((t) => [t.id, t]));
export const uniById = Object.fromEntries(UNIVERSES.map((u) => [u.id, u]));
export const watchUrl = (t) => 'https://www.justwatch.com/us/search?q=' + encodeURIComponent(t.t.replace(' · ', ' '));
