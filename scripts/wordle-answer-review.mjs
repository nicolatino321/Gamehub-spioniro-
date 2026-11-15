// Redaktionelle Prüfung der Wordle-Lösungskandidaten (Stand 15.11.2026).
// Die automatischen Kriterien stehen in scripts/wordle-words-lib.mjs (buildWords).
// Hier stehen nur Kandidaten, die diese Kriterien erfüllen, aber trotzdem keine faire
// Tageslösung sind. Sie bleiben (sofern im Wörterbuch) als Ratewort erlaubt.
// Jede Gruppe nennt ihren Ausschlussgrund; neue Ausschlüsse in die passende Gruppe eintragen.
const GROUPS = {
  // Gebeugte Formen, Pluralformen und Pronomenformen, die in der Quelle als Grundform geführt werden.
  beugungsform: 'einen einem deine jedes jener jenem jenen deren derer eures deins seins augen armen affen typen roten ecken enten nasen haien dosen werke opern luken demos lamas arten verse rings eiern engen achte elfte miese ungut tolle welch solch letzt drein umhin musen posen taxen',
  // Imperative, Interjektionen und Lautmalerei.
  ausruf: 'bring warte steck traut wecke kratz zisch brumm pieps klapp knack holla husch dalli basta merci salut adieu mucks dings',
  // Namen, Marken, Orte, Völker- und Religionsbezeichnungen.
  name: 'bobby ethan oscar penny kalle horst fritz costa wolff voigt hurst jaffa monte milan merle dolly hades japan polen genua vespa tesla mekka kreml sioux hindi hindu allah thora rabbi satan venus hydra stasi fatah gulag lynch queen syrer brite russe inder arier babel jette matze',
  // Vulgär, sexuell, abwertend oder für ein Familienspiel ungeeignet.
  ungeeignet: 'arsch nutte penis huren kacke kotze lesbe porno hoden vulva dildo tunte orgie tanga bimbo hasch joint crack opium fixen chemo lepra ebola polio zyste wampe mucke',
  // Rein englische Wörter ohne etablierte deutsche Verwendung (Anglizismen wie PARTY, HOBBY, SPORT bleiben).
  englisch: 'first flash clean light break dance drive prime noble press fight trust watch swift voice range award human trans relax claim robot guide opera frame solid trail queue media amber champ pager touch speed board royal trash photo ultra',
  // Fach-, Regional- oder Bildungswörter, die selbst geübte Spieler kaum kennen.
  selten: 'anbot varus argus quint ester legat dinar marge simse lumen radon sigma theta kappa tubus lunar leger kirre porta corso terra anger lauer marin heuer dufte gluck phlox flugs telex klipp indes circa nexus quell',
};
// Redaktionelle Aufnahmen: geläufige, neutrale Grundformen, die alle Wörterbuchkriterien erfüllen, aber
// a) in der Quelle fälschlich als veraltet o. Ä. beschrieben sind (z. B. WOLKE: „veraltet, landschaftl.“) oder
// b) in der Untertitel-Häufigkeitsliste fehlen, weil sie in Filmdialogen selten vorkommen (z. B. BIRKE, AHORN).
// Wörterbuchkriterien 1–4 (Grundform, a–z, Hunspell + Wortschatz, ≥2 Quellen) gelten weiterhin.
export const ANSWER_INCLUSIONS = new Set(`
bande biest brief busch echse fehde ferse feuer gramm indiz juwel knabe lache laken lanze laube lauch lippe liter
makel mappe maske milch nomen pirat pudel ruine sippe slang stich trakt trank trunk tulpe wange wanze wolke weise geste bahre
ahorn amsel assel atoll azubi birke deich eckig emsig esche fibel gotik gyros hobel humus iltis khaki kliff koala kokos larve
malve mimik molch molke mulde pegel pesto polar quarz raute rodel roden rotor solar tapir toner topas vokal walze wedel wippe
zeder zenit zunft zuruf abgas acryl agave alpin anime axiom biwak borke braue dekor denim dogma dohle docht eggen erker erpel
felge finca flaum forst futur garen halde hirse husky idiom idyll jolle kefir kolik kosen krill kuppe laich loipe lende manko
milbe modem moder myrte netto ocker okapi pampe panel paste posse prunk quirl ranke remis rille rogen sepia sinus spurt taiga
tarte tilde trafo viral vital wanst waran wicke zacke zugig zuber knauf krume kuhle kupon murks oldie parka pirol polyp print
rally saldo sitar sisal stele tauen tosen unrat verve vorig wulst ebben kross krude kasko kanon karst kleie klops gerte hager
halma hauer henna herbe husar jurte kajal kalif aster anode argon batik beize belag binse credo dativ diode dingo diwan dolde
dopen drall dusel ekzem elfer emoji erdig ethos fetus finne furor futon gamer guave guppy kogge lader lasur loden malve manna
mogul muren nasal novum oktan pasch promo protz pylon pyrit ratio remix reuen reuig reuse riege sporn stent stola stups talar
toxin tross tuner tunke unken uroma votum wafer xenon zagen zirbe gamba geher abart barde bohei brigg buhen bulli cargo dispo
feist filou hanse infam joule junta juror letal liken loten madig makro noppe rolli spezi trabi
`.trim().split(/\s+/).map(w => w.toUpperCase()));
export const ANSWER_EXCLUSIONS = new Map(
  Object.entries(GROUPS).flatMap(([reason, list]) => list.trim().split(/\s+/).map(w => [w.toUpperCase(), reason])),
);
