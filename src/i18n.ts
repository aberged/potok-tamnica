// The app's words. Potok's page says its language on the frame's <html lang>
// ("sr", "sr-Cyrl" or "en"), and nothing else tells an app. Serbian is the
// reference, as in Potok, and Cyrillic comes from it. `{0}`, `{1}` are filled
// in after the conversion, so names and keys stay as they are.

const sr = {
  title: 'Tamnica',
  joining: 'Ulazim u sobu…',
  loading: 'Učitavam junaka…',
  camp: 'Logor',
  floor: 'Sprat {0}',
  bossFloor: 'Sprat {0} · čuvar',
  heroes: 'Junaci',
  character: 'Lik',
  fullscreen: 'Ceo ekran',
  exitFullscreen: 'Izađi iz celog ekrana',
  close: 'Zatvori',
  host: 'domaćin',

  logIn: 'Prijavi se da igraš',
  guestText: 'Tamnicu igraju članovi grupe koji su tu.',
  notMember: 'Tamnicu igraju samo članovi grupe.',
  unavailable: 'Otvori stranicu grupe da igraš.',
  failed: 'Ulazak u sobu nije uspeo.',
  retry: 'Pokušaj ponovo',
  otherPage: 'Igraš u drugom prozoru.',
  playHere: 'Igraj ovde',
  saveFailed: 'Junak nije sačuvan. Pokušaću opet.',

  pickTitle: 'Izaberi junaka',
  pickText: 'Junak pamti nivo, opremu i zlato i kad zatvoriš igru. Svaka klasa ima svog junaka, a klasu menjaš u logoru.',
  play: 'Igraj',
  levelShort: 'nivo {0}',
  newHero: 'nov',
  warrior: 'Ratnik',
  archer: 'Strelac',
  healer: 'Vidar',
  warriorText: 'Udara mačem izbliza i mnogo podnosi. Štit: manje štete, a čudovišta idu na njega.',
  archerText: 'Gađa strelama izdaleka. Kiša strela: cela lepeza strela odjednom.',
  healerText: 'Baca vatrene kugle koje prže sve oko sebe. Isceljenje: vraća život sebi i svima blizu.',
  skill_warrior: 'Štit',
  skill_archer: 'Kiša strela',
  skill_healer: 'Isceljenje',

  hintCamp: 'Stanite svi na portal da siđete u tamnicu.',
  hintFloor: 'Nađi stepenice na dole. Svi koji stoje moraju da stanu na njih.',
  hintBoss: 'Pobedi čuvara sprata da se otvore stepenice.',
  hintKeys: '{0} kretanje, miš nišani, klik napada, razmak je veština, {1} napitak, {2} podiže palog.',
  hintClick: 'Klikni u igru da bi tasteri radili.',
  hintTouch: 'Levim palcem se krećeš, a dugmad desno napadaju.',
  nearSmith: 'Kovač je tu: {0} ili dodir da otvoriš.',
  nearStatue: 'Spomenik junacima: {0} ili dodir da pogledaš.',
  onPortal: 'Na portalu: {0} od {1}',
  onStairs: 'Na stepenicama: {0} od {1}',
  onUp: 'Na putu gore: {0} od {1}',
  countDescend: 'Silazak za {0}',
  countStairs: 'Na sprat {0} za {1}',
  countUp: 'Nazad u logor za {0}',
  wipe: 'Družina je pala. Nazad u logor…',
  youFell: 'Pao si. Saigrač te podiže ako drži {0} kraj tebe.',
  youFellAlone: 'Pao si.',
  reviving: 'Podižeš: {0}',
  startFrom: 'Polazak',
  startFloor: 'sprat {0}',
  startTop: 'od početka',
  hostPicks: 'Domaćin bira polazak: sprat {0}',

  life: 'Život',
  gold: 'Zlato',
  potions: 'Napici',
  level: 'Nivo {0}',
  attack: 'Napad',
  potion: 'Napitak',
  act: 'Radnja',

  levelUp: 'Nivo {0}!',
  gotGold: '+{0} zlata',
  gotPotion: '+1 napitak',
  potionsFull: 'Napici puni: +{0} zlata',
  equipped: 'Novo: {0}',
  sold: 'Prodato {0}: +{1} zlata',
  checkpoint: 'Novi polazak: sprat {0}',
  newBest: 'Najdublje do sada: sprat {0}',

  weapon_warrior: 'Mač',
  weapon_archer: 'Luk',
  weapon_healer: 'Štap',
  armor_warrior: 'Oklop',
  armor_archer: 'Prsluk',
  armor_healer: 'Ogrtač',
  charm: 'Amajlija',
  itemLevel: 'n. {0}',
  statWeapon: '+{0} štete',
  statArmor: '{0} oklopa',
  statCharm: '+{0} života',
  nothing: 'nema',

  smith: 'Kovač',
  smithText: 'Za zlato prodaje napitke i pojačava opremu za po jedan nivo.',
  buyPotion: 'Kupi napitak',
  upgrade: 'Pojačaj',
  upgradeMax: 'Najjače za tvoj nivo',
  price: '{0} zlata',
  potionsCarried: 'Napici: {0} od {1}',

  changeClass: 'Promeni klasu',
  classInCamp: 'Klasa se menja u logoru.',
  statLife: 'Život',
  statDamage: 'Šteta',
  statArmorShort: 'Oklop',
  statKills: 'Pobeđeno čudovišta',
  statBosses: 'Pobeđeno čuvara',
  statBest: 'Najdublje',
  statStart: 'Polazak',
  gear: 'Oprema',
  experience: 'Iskustvo',

  heroesTitle: 'Junaci grupe',
  deepest: 'Najdublje',
  guardians: 'Pobeđeni čuvari',
  noFeats: 'Još niko nije sišao ispod prvog sprata.',
  noGuardians: 'Još nijedan čuvar nije pao.',
  featFloor: 'sprat {0}',
  guardianFloor: 'Sprat {0}',
  bossName: 'Čuvar sprata',
};

export type Key = keyof typeof sr;

const en: Record<Key, string> = {
  title: 'Dungeon',
  joining: 'Joining the room…',
  loading: 'Loading your hero…',
  camp: 'Camp',
  floor: 'Floor {0}',
  bossFloor: 'Floor {0} · guardian',
  heroes: 'Heroes',
  character: 'Hero',
  fullscreen: 'Full screen',
  exitFullscreen: 'Leave full screen',
  close: 'Close',
  host: 'host',

  logIn: 'Log in to play',
  guestText: 'The dungeon is played by the members of the group who are here.',
  notMember: 'Only the members of the group play the dungeon.',
  unavailable: 'Open the group page to play.',
  failed: 'Joining the room did not work.',
  retry: 'Try again',
  otherPage: 'You are playing in another window.',
  playHere: 'Play here',
  saveFailed: 'Your hero was not saved. I will try again.',

  pickTitle: 'Choose your hero',
  pickText: 'Your hero keeps their level, gear and gold when you close the game. Each class has a hero of its own, and you change class in the camp.',
  play: 'Play',
  levelShort: 'level {0}',
  newHero: 'new',
  warrior: 'Warrior',
  archer: 'Archer',
  healer: 'Healer',
  warriorText: 'Strikes with a sword up close and takes a lot. Shield: less damage, and the monsters go for them.',
  archerText: 'Shoots arrows from afar. Volley: a whole fan of arrows at once.',
  healerText: 'Throws fire bolts that burn all around. Mending: gives life back to themselves and everyone near.',
  skill_warrior: 'Shield',
  skill_archer: 'Volley',
  skill_healer: 'Mending',

  hintCamp: 'Everyone stand on the portal to go down into the dungeon.',
  hintFloor: 'Find the stairs down. Everyone standing has to step on them.',
  hintBoss: 'Beat the floor’s guardian to open the stairs.',
  hintKeys: '{0} to move, the mouse aims, click attacks, space is the skill, {1} a potion, {2} picks up the fallen.',
  hintClick: 'Click into the game for the keys to work.',
  hintTouch: 'Your left thumb moves you, the buttons on the right attack.',
  nearSmith: 'The smith is here: {0} or tap to open.',
  nearStatue: 'The heroes’ monument: {0} or tap to look.',
  onPortal: 'On the portal: {0} of {1}',
  onStairs: 'On the stairs: {0} of {1}',
  onUp: 'On the way up: {0} of {1}',
  countDescend: 'Going down in {0}',
  countStairs: 'To floor {0} in {1}',
  countUp: 'Back to the camp in {0}',
  wipe: 'The party has fallen. Back to the camp…',
  youFell: 'You fell. A friend picks you up by holding {0} next to you.',
  youFellAlone: 'You fell.',
  reviving: 'Picking up: {0}',
  startFrom: 'Start',
  startFloor: 'floor {0}',
  startTop: 'from the top',
  hostPicks: 'The host picks the start: floor {0}',

  life: 'Life',
  gold: 'Gold',
  potions: 'Potions',
  level: 'Level {0}',
  attack: 'Attack',
  potion: 'Potion',
  act: 'Action',

  levelUp: 'Level {0}!',
  gotGold: '+{0} gold',
  gotPotion: '+1 potion',
  potionsFull: 'Potions full: +{0} gold',
  equipped: 'New: {0}',
  sold: 'Sold {0}: +{1} gold',
  checkpoint: 'New start: floor {0}',
  newBest: 'Deepest so far: floor {0}',

  weapon_warrior: 'Sword',
  weapon_archer: 'Bow',
  weapon_healer: 'Staff',
  armor_warrior: 'Armour',
  armor_archer: 'Vest',
  armor_healer: 'Cloak',
  charm: 'Charm',
  itemLevel: 'lv. {0}',
  statWeapon: '+{0} damage',
  statArmor: '{0} armour',
  statCharm: '+{0} life',
  nothing: 'none',

  smith: 'Smith',
  smithText: 'Sells potions for gold and makes your gear one level better at a time.',
  buyPotion: 'Buy a potion',
  upgrade: 'Improve',
  upgradeMax: 'Best for your level',
  price: '{0} gold',
  potionsCarried: 'Potions: {0} of {1}',

  changeClass: 'Change class',
  classInCamp: 'The class is changed in the camp.',
  statLife: 'Life',
  statDamage: 'Damage',
  statArmorShort: 'Armour',
  statKills: 'Monsters beaten',
  statBosses: 'Guardians beaten',
  statBest: 'Deepest',
  statStart: 'Start',
  gear: 'Gear',
  experience: 'Experience',

  heroesTitle: 'Heroes of the group',
  deepest: 'Deepest',
  guardians: 'Guardians beaten',
  noFeats: 'Nobody has gone below the first floor yet.',
  noGuardians: 'No guardian has fallen yet.',
  featFloor: 'floor {0}',
  guardianFloor: 'Floor {0}',
  bossName: 'Floor guardian',
};

const LETTERS: Record<string, string> = {
  a: 'а', b: 'б', c: 'ц', č: 'ч', ć: 'ћ', d: 'д', đ: 'ђ', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и',
  j: 'ј', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', š: 'ш', t: 'т', u: 'у',
  v: 'в', z: 'з', ž: 'ж',
};

const PAIRS: Record<string, string> = { lj: 'љ', nj: 'њ', dž: 'џ' };

/** Serbian Latin as Cyrillic: the app's own words, never what people typed. */
export function toCyrillic(text: string): string {
  return text.replace(/lj|nj|dž|[a-zčćđšž]/giu, (latin) => {
    const lower = latin.toLowerCase();
    const cyrillic = PAIRS[lower] ?? LETTERS[lower] ?? latin;

    return latin[0] === latin[0].toUpperCase() && latin[0] !== latin[0].toLowerCase()
      ? cyrillic.toUpperCase()
      : cyrillic;
  });
}

export type Language = 'sr' | 'sr-Cyrl' | 'en';

export function language(tag: string): Language {
  if (tag === 'en') return 'en';
  return tag === 'sr-Cyrl' ? 'sr-Cyrl' : 'sr';
}

export function translator(tag: string) {
  const lang = language(tag);

  return (key: Key, ...fill: (string | number)[]): string => {
    const words = lang === 'en' ? en[key] : lang === 'sr-Cyrl' ? toCyrillic(sr[key]) : sr[key];
    return words.replace(/\{(\d)\}/g, (_, index: string) => String(fill[Number(index)] ?? ''));
  };
}

export type Translate = ReturnType<typeof translator>;

/** The keys in the Serbian reference, for the test that every language has them all. */
export const KEYS = Object.keys(sr) as Key[];
export const ENGLISH = en;
