/**
 * The tunes the alehouse's minstrel plays (scenes/castle/parts/minstrel.js): medieval melodies, long out of copyright, written out note by
 * note from the scores named in `source` (Dave, 22 Dec: "Play the tunes ourselves"; 29 Dec: "find some more music compositions for the minstrels
 * and randomise the play order"): Wikipedia's, and Ali Corbin's readings of the manuscripts, of which only the melody's notes are
 * taken, by his permission (1 Jan 2027), under this project's licence (Apache 2.0).
 *
 * notes: pairs of pitch and length, the length in quarter-note beats ("D5 1 B4 .5"); "r" is a rest. As written in the
 * score; the instruments play them an octave up, as recorders do.
 * beat: seconds a quarter note lasts. bar: beats in a bar (for the drum), pickup: beats before the first bar.
 * drone: the harp's two low notes (root and fifth) under the tune, or none. drum: one hit per beat of the bar, by name
 * (low, high, hand, shake; "-" for none), or none. passes: who plays the tune each time through.
 */
export const TUNES = [
  {
    name: 'Angelus ad virginem', source: 'https://en.wikipedia.org/wiki/Angelus_ad_virginem',
    about: 'English, 13th-14th century; the carol Nicholas sings in Chaucer\'s Miller\'s Tale',
    beat: 0.4, bar: 3, pickup: 0, drone: ['G3', 'D4'], drum: null,
    passes: [['psaltery'], ['alto', 'psaltery']],
    notes: `D5 1 B4 .5 D5 1 D5 .5  C5 1 B4 .5 A4 1 A4 .5  B4 1 G4 .5 A4 .5 G4 .5 F#4 .5  G4 1.5 G4 1.5
            D5 1 B4 .5 D5 1 D5 .5  C5 1 B4 .5 A4 1 A4 .5  B4 1 G4 .5 A4 .5 G4 .5 F#4 .5  G4 1.5 G4 1.5
            A4 1.5 C5 1 C5 .5  B4 1 G4 .5 A4 .5 B4 .5 A4 .5 G4 1.5  A4 1.5 C5 1 C5 .5  B4 1 G4 .5 A4 .5 G4 .5 A4 .5
            D4 1.5 E4 .5 F#4 1  G4 1 F#4 .5 E4 1 D4 .5  G4 1 E4 .5 G4 .5 A4 .5 B4 .5  B4 .5 A4 .5 G4 .5 A4 1 D4 .5
            E4 1 F4 .5 E4 .5 D4 .5 C4 .5  D4 1.5 E4 .5 F#4 1  G4 1 E4 .5 G4 .5 A4 .5 B4 .5  B4 .5 A4 .5 G4 .5 A4 1 D4 .5
            E4 1 F4 .5 E4 .5 D4 .5 C4 .5  D4 3`
  },
  {
    name: 'Ce fut en mai', source: 'https://en.wikipedia.org/wiki/Ce_fut_en_mai',
    about: 'Moniot d\'Arras, trouvère, 13th century: a knight and a lady seen dancing to a fiddle in May',
    beat: 0.34, bar: 3, pickup: 1, drone: ['F3', 'C4'], drum: ['low', 'hand', 'high'],
    passes: [['soprano'], ['psaltery', 'alto']],
    notes: `F4 1
            G4 1 A4 1 Bb4 1  C5 2 F5 1  E5 1 D5 1 E5 1  C5 2 C5 1  Bb4 1 A4 1 G4 1  A4 1 Bb4 1 C5 1  A4 3  A4 2 F4 1
            G4 1 A4 1 Bb4 1  C5 2 F5 1  E5 1 D5 1 E5 1  C5 2 C5 1  Bb4 1 A4 1 G4 1  A4 1 G4 1 E4 1  F4 3  F4 2 A4 1
            C5 1 Bb4 1 A4 1  G4 2 A4 1  Bb4 1 A4 1 G4 1  F4 2 G4 1  A4 1 G4 1 F4 1  E4 2 F4 1  G4 3  G4 2 A4 1
            C5 1 Bb4 1 A4 1  G4 2 A4 1  Bb4 1 A4 1 G4 1  F4 2 G4 1  A4 2 G4 1  A4 1 G4 1 E4 1  F4 3  F4 2 r 1`
  },
  {
    name: 'Mirie it is while sumer ilast', source: 'https://en.wikipedia.org/wiki/Mirie_it_is_while_sumer_ilast',
    about: 'English, early 13th century, one of the oldest songs in English (in the metred reading)',
    beat: 0.5, bar: 2, pickup: 0, drone: null, drum: null,
    passes: [['alto'], ['psaltery']],
    notes: `E5 1 E5 .5 E5 .5  A4 1 B4 .5 B4 .5  C5 .5 C5 .5 D5 1  B4 .5 A4 .5 D5 1  C5 .5 C5 .5 A4 1  G4 1 r 1
            E5 1 E5 1  A4 1 B4 1  C5 1 D5 1  B4 .5 A4 .5 D5 1  C5 1 A4 1  G4 1 r 1
            E5 .5 F5 .5 E5 .25 D5 .25 C5 .5  D5 1 E5 1  C5 .5 A4 .5 A4 1  G4 1 r 1
            E5 .5 F5 .5 E5 .25 D5 .25 C5 .5  D5 1 E5 1  C5 .5 A4 .5 A4 1  G4 1 r 1
            C5 .5 C5 .5 B4 .5 D5 .5  C5 .5 A4 .5 A4 .5 F4 .5  E4 2`
  },
  {
    name: 'Resonet in laudibus', source: 'https://en.wikipedia.org/wiki/Resonet_in_laudibus',
    about: 'German, 14th century',
    beat: 0.33, bar: 6, pickup: 0, drone: ['F3', 'C4'], drum: ['low', '-', 'hand', 'high', '-', 'hand'],
    passes: [['soprano', 'psaltery']],
    notes: `C5 2 A4 1 F4 2 A4 1  C5 2 D5 1 C5 3  C5 2 A4 1 F4 2 A4 1  C5 2 D5 1 C5 3
            Bb4 2 Bb4 1 Bb4 2 C5 1  Bb4 2 A4 1 G4 2 A4 1  C5 2 A4 1 F4 2 A4 1  G4 2 F4 1 G4 2 A4 1  F4 2 E4 1 F4 3
            C5 2 A4 1 F4 2 A4 1  C5 2 D5 1 C5 3  C5 2 A4 1 F4 2 A4 1  C5 2 D5 1 C5 3
            Bb4 2 Bb4 1 Bb4 2 C5 1  Bb4 2 A4 1 G4 2 A4 1  C5 2 A4 1 F4 2 A4 1  G4 2 F4 1 G4 2 A4 1  F4 2 E4 1 F4 3
            C5 3 A4 3  C5 3 A4 3  F4 2 G4 1 A4 2 Bb4 1  A4 2 G4 1 A4 3
            F4 2 G4 1 A4 2 Bb4 1  A4 2 G4 1 A4 2 A4 1  F4 2 E4 1 F4 3
            C5 2 C5 1 C5 2 C5 1  F5 2 E5 1 D5 2 C5 1  F5 2 E5 1 D5 2 C5 1  C5 2 B4 1 C5 3
            F4 2 G4 1 A4 2 Bb4 1  C5 2 Bb4 1 A4 2 G4 1  A4 2 G4 1 F4 2 E4 1  F4 4 r 2`
  },
  {
    name: 'In dulci jubilo', source: 'https://en.wikipedia.org/wiki/In_dulci_jubilo',
    about: 'German, 14th century (the melody; the score\'s top line)',
    beat: 0.36, bar: 3, pickup: 1, drone: ['F3', 'C4'], drum: ['low', 'shake', 'hand'],
    passes: [['alto'], ['psaltery', 'soprano']],
    notes: `F4 1
            F4 2 F4 1  A4 2 Bb4 1  C5 2 D5 1  C5 3  F4 2 F4 1  A4 2 Bb4 1  C5 2 D5 1  C5 3
            C5 2 D5 1  C5 2 Bb4 1  A4 1.5 Bb4 .5 A4 .5 G4 .5  F4 2 F4 1  G4 2 G4 1  A4 2 G4 1  F4 2 G4 1  A4 3
            C5 2 D5 1  C5 2 Bb4 1  A4 1.5 Bb4 .5 A4 .5 G4 .5  F4 2 F4 1  G4 2 G4 1  A4 2 G4 1  F4 2 G4 1  A4 3
            D4 2 D4 1  E4 2 E4 1  F4 .5 E4 .5 F4 .5 G4 .5 A4 .5 Bb4 .5  C5 3  A4 2 A4 1  G4 2 G4 1  F4 5`
  },
  {
    name: 'L\'homme armé', source: 'https://en.wikipedia.org/wiki/L%27homme_arm%C3%A9',
    about: 'French, 15th century: the armed man is to be feared',
    beat: 0.36, bar: 3, pickup: 0, drone: ['G3', 'D4'], drum: ['low', 'hand', 'high'],
    passes: [['alto'], ['psaltery', 'soprano']],
    notes: `G4 2 G4 1  C5 2 C5 1  Bb4 1 A4 2  G4 3  D5 1 D5 1 G4 1  r 1 D5 1 D5 1  D5 1 C5 2  Bb4 1 A4 2  G4 3  D5 1 D5 1 D5 1  G4 3
            G5 2 G5 1  F5 2 F5 1  G5 2 G5 1  D5 3  G5 2 G5 1  F5 2 F5 1  G5 2 G5 1  D5 2 G5 1  A5 2 G5 1  F5 1 E5 2  D5 3  r 3
            G4 2 G4 1  C5 2 C5 1  Bb4 1 A4 2  G4 3  D5 1 D5 1 G4 1  r 1 D5 1 D5 1  D5 1 C5 2  Bb4 1 A4 2  G4 3`
  },
  {
    name: 'Stella splendens', source: 'https://alijc.github.io/music/LlibreVermell.abc',
    about: 'Catalan, from the Llibre Vermell de Montserrat (about 1399), songs for pilgrims to sing and dance to',
    beat: 0.42, bar: 2, pickup: 0, drone: ['D3', 'A3'], drum: ['low', 'hand', 'high', 'hand'],
    passes: [['alto'], ['psaltery', 'soprano']],
    notes: `A4 1 A4 .5 G4 .5  A4 1 F4 1  D4 1 F4 1  G4 2  Bb4 .5 A4 .5 F4 .5 G4 .5  E4 1 D4 1  F4 1 G4 1  G4 .5 F4 .5 D4 1  C4 2
            A4 1 A4 .5 G4 .5  A4 1 F4 1  D4 1 F4 1  G4 2  Bb4 .5 A4 .5 F4 .5 G4 .5  E4 1 D4 1  F4 1 G4 1  G4 .5 F4 .5 D4 .5 E4 .25 C4 .25  D4 2
            D4 1 D4 1  A4 1 B4 1  D5 1 B4 1  C5 .5 A4 .5 G4 1  B4 1 C5 1  A4 1 G4 .5 F4 .5  F4 .5 E4 .5 D4 1
            D4 1 D4 1  A4 1 B4 1  D5 1 B4 1  C5 .5 A4 .5 G4 1  B4 1 C5 1  A4 1 G4 .5 F4 .5  F4 .5 E4 .5 D4 1
            A4 1 A4 .5 G4 .5  A4 1 F4 1  D4 1 F4 1  G4 2  Bb4 .5 A4 .5 F4 .5 G4 .5  E4 1 D4 1  F4 1 G4 1  G4 .5 F4 .5 D4 1  C4 2
            A4 1 A4 .5 G4 .5  A4 1 F4 1  D4 1 F4 1  G4 2  Bb4 .5 A4 .5 F4 .5 G4 .5  E4 1 D4 1  F4 1 G4 1  G4 .5 F4 .5 D4 .5 E4 .25 C4 .25  D4 2`
  },
  {
    name: 'Cuncti simus concanentes', source: 'https://alijc.github.io/music/LlibreVermell.abc',
    about: 'Catalan, from the Llibre Vermell de Montserrat (about 1399), songs for pilgrims to sing and dance to',
    beat: 0.3, bar: 3, pickup: 0, drone: ['G3', 'D4'], drum: ['low', 'hand', 'high'],
    passes: [['psaltery'], ['soprano', 'psaltery']],
    notes: `Bb4 2 Bb4 1  A4 2 A4 1  G4 1 F4 1 G4 1  A4 2 G4 1  D4 1 F4 2  G4 1 A4 1 F4 1  G4 3
            G4 2 G4 1  Bb4 2 Bb4 1  C5 1 D5 2  D5 2 C5 1  C5 2 Bb4 1  A4 1 G4 2  F4 1 A4 2  G4 1 r 2
            G4 2 G4 1  Bb4 2 Bb4 1  C5 1 D5 2  D5 2 C5 1  C5 2 Bb4 1  A4 1 G4 2  F4 1 A4 2  G4 1 r 2
            Bb4 2 Bb4 1  A4 2 A4 1  G4 1 F4 1 G4 1  A4 2 G4 1  D4 1 F4 2  G4 1 A4 1 F4 1  G4 3`
  },
  {
    name: 'Polorum regina', source: 'https://alijc.github.io/music/LlibreVermell.abc',
    about: 'Catalan, from the Llibre Vermell de Montserrat (about 1399), songs for pilgrims to sing and dance to',
    beat: 0.34, bar: 3, pickup: 0, drone: ['C3', 'G3'], drum: ['low', 'hand', 'high'],
    passes: [['alto'], ['psaltery', 'alto']],
    notes: `C4 2 C4 1  E4 2 F4 1  G4 2 G4 1  G4 2 A4 1  B4 1 C5 2  C5 .5 B4 .5 A4 .5 A4 .5 B4 .5 G4 .5  G4 3
            F4 2 E4 1  F4 1 A4 1 G4 1  F4 2 E4 1  D4 2 C4 1  E4 3  G4 1 E4 1 D4 1  C4 3
            F4 2 E4 1  F4 1 A4 1 A4 1  F4 2 E4 1  D4 2 C4 1  E4 3  G4 1 E4 1 D4 1  C4 3
            F4 2 E4 1  F4 1 A4 1 A4 1  F4 2 E4 1  D4 2 C4 1  E4 3  G4 1 E4 1 D4 1  C4 3
            C4 2 C4 1  E4 2 F4 1  G4 2 G4 1  G4 2 A4 1  B4 1 C5 2  C5 .5 B4 .5 A4 .5 A4 .5 B4 .5 G4 .5  G4 3
            F4 2 E4 1  F4 1 A4 1 G4 1  F4 2 E4 1  D4 2 C4 1  E4 3  G4 1 E4 1 D4 1  C4 3`
  },
  {
    name: 'Mariam matrem virginem', source: 'https://alijc.github.io/music/LlibreVermell.abc',
    about: 'Catalan, from the Llibre Vermell de Montserrat (about 1399), songs for pilgrims to sing and dance to (its top part)',
    beat: 0.42, bar: 4, pickup: 0, drone: ['D3', 'A3'], drum: null,
    passes: [['psaltery', 'alto']],
    notes: `r 1 D4 3  F4 2 G4 2  A4 2 C5 .5 B4 1 A4 .5  A4 .5 G4 .5 F4 .5 E4 .5 E4 .5 D4 1 C4 .5  D4 3 E4 1  G4 .5 F4 1 E4 1 F4 1 D4 .5  C4 3
            D4 1  F4 2 G4 2  A4 2 C5 .5 B4 1 A4 .5  A4 .5 G4 .5 F4 .5 E4 .5 E4 .5 D4 1 C4 .5  D4 3 E4 1  F4 .5 E4 1 D4 .5 C#4 2  D4 3
            A4 1  D5 2 A4 1 B4 1  C5 1 B4 2 A4 1  A4 2 G4 2  A4 3 A4 1  C5 2 D5 .5 C5 .5 B4 .5 C5 .5  A4 3
            A4 1  D5 2 A4 1 B4 1  C5 1 B4 2 A4 1  A4 2 G4 2  A4 3 A4 1  C5 2 D5 .5 C5 .5 B4 .5 C5 .5  A4 2
            G4 2  F4 2 G4 2  A4 2 C5 .5 B4 1 A4 .5  A4 .5 G4 .5 F4 .5 E4 .5 E4 .5 D4 1 C4 .5  D4 3 E4 1  G4 .5 F4 1 E4 1 F4 1 D4 .5  C4 3
            D4 1  F4 2 G4 2  A4 2 C5 .5 B4 1 A4 .5  A4 .5 G4 .5 F4 .5 E4 .5 E4 .5 D4 1 C4 .5  D4 3 E4 1  F4 .5 E4 1 D4 .5 C#4 2  D4 4`
  },
  {
    name: 'Rosa das rosas', source: 'https://alijc.github.io/music/Cantigas-de-Santa-Maria.abc',
    about: 'Galician-Portuguese, from the Cantigas de Santa Maria of Alfonso X (13th century), no. 10',
    beat: 0.62, bar: 3, pickup: 0, drone: ['D3', 'A3'], drum: null,
    passes: [['alto'], ['psaltery']],
    notes: `D4 1.5 C4 .5 D4 1  E4 .25 F4 .25 G4 1 F4 .25 E4 .25 D4 1  D4 1.5 C4 .5 D4 1  F4 1 F4 2
            F4 1.5 G4 .5 A4 1  A4 1 G4 .5 F4 .25 E4 .25 D4 1  C4 1.5 D4 .5 E4 1  D4 1 D4 1.5 E4 .5
            C5 1.5 C5 .5 D5 1  C5 1 B4 .5 A4 .5 G4 .5 A4 .5  F4 1.5 G4 .5 A4 .5 Bb4 .5  A4 1.5 r 1.5
            C5 1.5 C5 .5 D5 1  C5 1 B4 .5 A4 .5 G4 .5 A4 .5  F4 1.5 G4 .5 A4 .5 Bb4 .5  A4 1.5 r 1.5
            F4 1.5 F4 .5 F4 1  G4 1.5 G4 .5 A4 1  G4 .25 F4 1 E4 .25 D4 .5 D4 .5 E4 .5  C4 1.5 r 1.5
            F4 1.5 G4 .5 A4 1  A4 1 G4 .5 F4 .25 E4 .25 D4 1  C4 1.5 D4 .5 E4 1  D4 1 D4 1.5 E4 .5`
  },
  {
    name: 'A Virgen mui groriosa', source: 'https://alijc.github.io/music/Cantigas-de-Santa-Maria.abc',
    about: 'Galician-Portuguese, from the Cantigas de Santa Maria of Alfonso X (13th century), no. 42',
    beat: 0.31, bar: 3, pickup: 0, drone: ['G3', 'D4'], drum: ['low', 'hand', 'high'],
    passes: [['soprano', 'psaltery']],
    notes: `G4 1 D5 2  D5 1 D5 1 C5 1  A4 1 B4 2  C5 1 B4 1 A4 1  G4 1 B4 2  B4 .5 A4 .5 G4 2  F4 1 A4 1.5 B4 .5  A4 3
            A4 1 D5 2  D5 1 D5 1 C5 1  A4 1 B4 2  C5 1 B4 1 A4 1  G4 1 B4 2  B4 .5 A4 .5 G4 2  F4 1 A4 2  G4 3
            B4 1.5 A4 .5 G4 1  F4 1 A4 1.5 B4 .5  C5 1 B4 1 A4 1  B4 1.5 A4 .5 G4 1  B4 1.5 A4 .5 G4 1  F4 1 A4 2  B4 .5 A4 .5 G4 1 F4 1  G4 3
            B4 1.5 A4 .5 G4 1  F4 1 A4 1.5 B4 .5  C5 1 B4 1 A4 1  B4 1.5 A4 .5 G4 1  B4 1.5 A4 .5 G4 1  F4 1 A4 2  B4 .5 A4 .5 G4 1 F4 1  G4 3
            G4 1 D5 2  D5 1 D5 1 C5 1  A4 1 B4 2  C5 1 B4 1 A4 1  G4 1 B4 2  B4 .5 A4 .5 G4 2  F4 1 A4 1.5 B4 .5  A4 3
            A4 1 D5 2  D5 1 D5 1 C5 1  A4 1 B4 2  C5 1 B4 1 A4 1  G4 1 B4 2  B4 .5 A4 .5 G4 2  F4 1 A4 2  G4 3`
  },
  {
    name: 'Tanto son da Groriosa', source: 'https://alijc.github.io/music/Cantigas-de-Santa-Maria.abc',
    about: 'Galician-Portuguese, from the Cantigas de Santa Maria of Alfonso X (13th century), no. 48',
    beat: 0.32, bar: 3, pickup: 0, drone: ['F3', 'C4'], drum: ['low', '-', 'hand'],
    passes: [['psaltery'], ['alto']],
    notes: `F4 1 G4 1 A4 1  Bb4 1 C5 2  D5 1 C5 1 Bb4 1  C5 1 Bb4 .5 A4 .5 G4 1  A4 .5 G4 .5 F4 1 E4 1  D4 2 E4 1  G4 1 F4 .5 E4 .5 D4 1  E4 1 C4 2
            C4 1 D4 1 E4 1  F4 1 G4 2  A4 .5 G4 .5 F4 1 E4 1  G4 1 G4 2  G4 1 A4 1 Bb4 1  C5 1 Bb4 1 A4 1  G4 1 F4 1 E4 1  F4 1 F4 2
            C5 1 C5 1 Bb4 .5 A4 .5  G4 1 A4 1 Bb4 1  C5 1 C5 1 Bb4 .5 A4 .5  G4 1 G4 2  A4 .5 G4 .5 F4 1 E4 1  F4 1 G4 1 A4 1  F4 1 G4 1 E4 1  F4 1 F4 2
            C5 1 C5 1 Bb4 .5 A4 .5  G4 1 A4 1 Bb4 1  C5 1 C5 1 Bb4 .5 A4 .5  G4 1 G4 2  A4 .5 G4 .5 F4 1 E4 1  F4 1 G4 1 A4 1  F4 1 G4 1 E4 1  F4 1 F4 2
            F4 1 G4 1 A4 1  Bb4 1 C5 2  D5 1 C5 1 Bb4 1  C5 1 Bb4 .5 A4 .5 G4 1  A4 .5 G4 .5 F4 1 E4 1  D4 2 E4 1  G4 1 F4 .5 E4 .5 D4 1  E4 1 C4 2
            C4 1 D4 1 E4 1  F4 1 G4 2  A4 .5 G4 .5 F4 1 E4 1  G4 1 G4 2  G4 1 A4 1 Bb4 1  C5 1 Bb4 1 A4 1  G4 1 F4 1 E4 1  F4 1 F4 2`
  },
  {
    name: 'Ben com\' aos que van per mar', source: 'https://alijc.github.io/music/Cantigas-de-Santa-Maria.abc',
    about: 'Galician-Portuguese, from the Cantigas de Santa Maria of Alfonso X (13th century), no. 49',
    beat: 0.32, bar: 3, pickup: 0, drone: ['D3', 'A3'], drum: ['low', 'hand', 'high'],
    passes: [['alto', 'psaltery']],
    notes: `F4 1 G4 2  F4 .5 E4 .5 D4 2  E4 1 F4 1.5 E4 .5  D4 1 C4 2  D4 2 C4 1  D4 .5 E4 .5 F4 1 E4 1  D4 2 E4 .5 D4 .5  C4 3
            F4 1 G4 2  F4 .5 E4 .5 D4 2  E4 1 F4 1.5 E4 .5  D4 1 C4 2  D4 2 C4 1  D4 .5 E4 .5 F4 1 E4 1  D4 1 E4 1 C4 1  D4 3
            D4 1 F4 2  G4 1 A4 2  B4 1 C5 2  B4 1 A4 2  G4 1 F4 2  G4 1 A4 1.5 G4 .5  F4 1 E4 2  F4 1 E4 1 F4 1
            D4 1 F4 2  G4 1 A4 2  B4 1 C5 2  B4 1 A4 2  G4 1 F4 2  E4 1 F4 .3333 E4 .3333 D4 .3333 C4 1  D4 2 E4 1  D4 3
            F4 1 G4 1 A4 .5 G4 .5  F4 .5 E4 .5 D4 2  D4 1 F4 1.5 E4 .5  D4 1 C4 2  D4 2 C4 1  D4 1 E4 .5 F4 .5 E4 1  D4 2 E4 .5 D4 .5  C4 3
            F4 1 G4 1 A4 .5 G4 .5  F4 .5 E4 .5 D4 2  E4 1 F4 1.5 E4 .5  D4 1 C4 2  D4 2 C4 1  D4 .5 E4 .5 F4 1 E4 1  D4 1 E4 1 C4 1  D4 3`
  },
  {
    name: 'Mandad\' ei comigo', source: 'https://alijc.github.io/music/MartinCodax.abc',
    about: 'Galician, by Martin Codax (13th century): a woman whose friend is coming home by sea',
    beat: 0.42, bar: 3, pickup: 0, drone: ['G3', 'D4'], drum: null,
    passes: [['alto'], ['psaltery'], ['alto', 'psaltery']],
    notes: `B4 1 G4 2  A4 1 B4 2  B4 1 D5 2  C5 1 B4 1 A4 1  B4 1 A4 1.5 G4 .5  G4 3
            A4 1 G4 2  A4 1 B4 2  B4 1 D5 2  C5 1 B4 1 A4 1  G4 3  G4 1 F4 2
            G4 1 A4 2  B4 3  A4 1 G4 2  A4 1 G4 1 F4 1  G4 1 A4 .5 B4 .5 C5 1  B4 1 A4 1 B4 1  G4 3`
  }
];

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** A pitch's MIDI number ("Bb4" → 70, "F#4" → 66). */
export function midi(p) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(p); if (!m) throw new Error(`not a pitch: ${p}`);
  return 12 * (+m[3] + 1) + STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
/** A tune's notes as [{ at, len, midi }] in beats (midi null for a rest), and its length in beats. */
export function notesOf(tune) {
  const w = tune.notes.trim().split(/\s+/), out = []; let at = 0;
  for (let i = 0; i < w.length; i += 2) { const len = +w[i + 1]; if (!(len > 0)) throw new Error(`${tune.name}: no length after ${w[i]}`); out.push({ at, len, midi: w[i] === 'r' ? null : midi(w[i]) }); at += len; }
  return { notes: out, beats: at };
}
/** The tunes' numbers shuffled for their nth round, alike wherever it is worked out: each once, and none twice running from one round to the next. */
export function shuffled(round, n = TUNES.length) {
  let h; const o = Array.from({ length: n }, (_, i) => i), mix = (r) => { h = (Math.imul(r | 0, 0x9e3779b1) ^ 0x5bd1e995) >>> 0; const a = [...o]; for (let i = n - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = (h ^ (h >>> 13)) >>> 0; const j = h % (i + 1); h = (h + 0x6d2b79f5) >>> 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const a = mix(round); if (n > 2 && a[0] === mix(round - 1)[n - 1]) [a[0], a[1]] = [a[1], a[0]]; return a;
}
