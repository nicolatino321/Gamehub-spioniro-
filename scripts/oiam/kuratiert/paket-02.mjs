// One in a Million – kuratiertes Paket 02 (25 Fragen, Stand 28.11.2026). Format: siehe index.mjs.
export default [
  { key: 'k-landeshauptstadt', cat: 'geo', fam: 'stadt-de', kind: 'name', q: 'Nenne die Hauptstadt eines deutschen Bundeslandes',
    a: `München
Berlin
Hamburg
Stuttgart
Düsseldorf
Dresden
Hannover
Bremen
Wiesbaden
Mainz
Kiel
Erfurt
Magdeburg
Potsdam
Saarbrücken
Schwerin`,
    oiam: 'Schwerin', why: 'Hauptstadt von Mecklenburg-Vorpommern und mit knapp 100.000 Einwohnern die kleinste Landeshauptstadt.',
    src: ['de:Land (Deutschland)'] },

  { key: 'k-kanton', cat: 'geo', fam: 'region', kind: 'name', q: 'Nenne einen Schweizer Kanton',
    a: `Zürich
Bern
Genf | Genève
Basel-Stadt | Basel
Luzern
Wallis | Valais
Tessin | Ticino
Graubünden
Aargau
St. Gallen | Sankt Gallen
Waadt | Vaud
Zug
Uri
Schwyz
Freiburg | Fribourg
Thurgau
Solothurn
Basel-Landschaft | Baselland | Basel-Land
Schaffhausen
Neuenburg | Neuchâtel
Glarus
Jura
Obwalden
Nidwalden
Appenzell Ausserrhoden | Appenzell Außerrhoden
Appenzell Innerrhoden`,
    oiam: 'Appenzell Innerrhoden', why: 'Der Kanton mit den wenigsten Einwohnern – abgestimmt wird bis heute in der Landsgemeinde unter freiem Himmel.',
    src: ['de:Kanton (Schweiz)'] },

  { key: 'k-eu-mitglied', cat: 'geo', fam: 'euro', kind: 'name', q: 'Nenne ein Land der Europäischen Union',
    a: `Deutschland
Frankreich
Italien
Spanien
Österreich
Niederlande | Holland
Belgien
Polen
Portugal
Griechenland
Schweden
Dänemark
Irland
Finnland
Tschechien | Tschechische Republik
Ungarn
Kroatien
Luxemburg
Rumänien
Bulgarien
Slowakei
Slowenien
Estland
Lettland
Litauen
Malta
Zypern`,
    oiam: 'Zypern', why: 'Seit 2004 in der EU, obwohl die Insel geografisch zu Asien zählt – und bis heute geteilt ist.',
    src: ['de:Mitgliedstaaten der Europäischen Union', 'de:Europäische Union'] },

  { key: 'k-eule', cat: 'natur', fam: 'vogel', kind: 'sache', q: 'Nenne eine Eulenart',
    a: `Uhu
Schleiereule
Waldkauz
Schneeeule
Waldohreule
Steinkauz
Sumpfohreule
Sperlingskauz
Raufußkauz | Rauhfußkauz
Habichtskauz
Zwergohreule
Bartkauz
Sperbereule`,
    oiam: 'Sperbereule', why: 'Tagaktive Eule der nordischen Nadelwälder, die mit langem Schwanz und schnellem Flug an einen Sperber erinnert.',
    src: ['de:Eulen', 'de:Eigentliche Eulen', 'de:Habichtskauz', 'de:Bartkauz'] },

  { key: 'k-erdzeitalter', off: 'zu speziell (28.11.2026)', cat: 'natur', fam: 'k-erdzeit', kind: 'name', q: 'Nenne ein Erdzeitalter (geologische Periode) seit dem Kambrium',
    a: `Jura
Kreide
Trias
Perm
Karbon
Devon
Kambrium
Silur
Quartär
Tertiär
Ordovizium
Neogen
Paläogen`,
    oiam: 'Ordovizium', why: 'Periode vor etwa 485 bis 444 Millionen Jahren – benannt nach den Ordovicern, einem keltischen Stamm in Wales.',
    src: ['de:Geologische Zeitskala'] },

  { key: 'k-mohs', off: 'zu speziell (28.11.2026)', cat: 'natur', fam: 'k-gestein', kind: 'name', q: 'Nenne ein Mineral der Härteskala nach Mohs (1 bis 10)',
    a: `Diamant
Quarz
Talk | Talkum
Gips
Korund
Topas
Calcit | Kalzit | Kalkspat
Feldspat | Orthoklas
Fluorit | Flussspat
Apatit`,
    oiam: 'Apatit', why: 'Steht für Härte 5 – aus einem Apatit-Mineral besteht auch der Zahnschmelz.',
    src: ['de:Härte nach Mohs'] },

  { key: 'k-kohl', cat: 'essen', fam: 'gemuese', kind: 'sache', q: 'Nenne eine Kohlsorte',
    a: `Brokkoli | Broccoli
Blumenkohl | Karfiol
Rotkohl | Blaukraut | Rotkraut
Weißkohl | Weißkraut
Rosenkohl | Kohlsprossen
Grünkohl
Kohlrabi
Wirsing
Chinakohl
Spitzkohl
Pak Choi | Pak Choy | Bok Choy
Romanesco
Steckrübe | Kohlrübe
Palmkohl | Schwarzkohl | Cavolo nero`,
    oiam: 'Palmkohl', why: 'Italienischer „Cavolo nero“ mit langen, dunklen, gekräuselten Blättern – ein enger Verwandter des Grünkohls.',
    src: ['de:Gemüsekohl', 'de:Chinakohl', 'de:Pak Choi', 'de:Kohlrübe'] },

  { key: 'k-zitrus', cat: 'essen', fam: 'obst', kind: 'sache', q: 'Nenne eine Zitrusfrucht',
    a: `Zitrone
Orange | Apfelsine
Mandarine
Limette | Limone
Grapefruit
Clementine | Klementine
Blutorange
Pomelo | Pampelmuse
Kumquat
Bergamotte
Satsuma
Tangerine
Yuzu
Kaffernlimette | Kaffir-Limette | Kaffirlimette
Bitterorange | Pomeranze
Zitronatzitrone | Zedrat | Cedrat
Fingerlimette | Fingerlimes
Tangelo | Minneola
Ugli`,
    oiam: 'Zitronatzitrone', why: 'Eine Urform der Zitrusfrüchte mit extrem dicker Schale – kandiert wird aus ihr das Zitronat für Stollen und Kuchen.',
    src: ['de:Zitruspflanzen', 'de:Blutorange', 'de:Ugli', 'de:Australische Fingerlimette'] },

  { key: 'k-monopoly', cat: 'alltag', fam: 'k-monopoly', kind: 'name', q: 'Nenne eine Straße aus dem deutschen Monopoly',
    a: `Schlossallee | Schloßallee
Parkstraße
Badstraße
Turmstraße
Opernplatz
Goethestraße
Schillerstraße
Bahnhofstraße
Hauptstraße
Rathausplatz
Lessingstraße
Museumstraße
Theaterstraße
Berliner Straße
Wiener Straße
Münchner Straße | Münchener Straße
Seestraße
Hafenstraße
Neue Straße
Poststraße
Chausseestraße
Elisenstraße`,
    oiam: 'Elisenstraße', why: 'Hellblaue Straße kurz vor dem Gefängnis, zwischen Chausseestraße und Poststraße.',
    src: ['de:Monopoly'] },

  { key: 'k-chinesisch', cat: 'alltag', fam: 'k-tierkreis', kind: 'sache', q: 'Nenne ein Tier des chinesischen Tierkreises',
    a: `Drache
Tiger
Schlange
Pferd
Affe
Ratte | Maus
Hund
Schwein
Hase | Kaninchen
Ochse | Büffel | Rind
Hahn | Huhn
Ziege | Schaf`,
    oiam: 'Ziege', why: 'Das achte Tier des chinesischen Tierkreises, je nach Übersetzung auch Schaf – 2027 ist wieder ein Jahr der Ziege.',
    src: ['de:Chinesische Astrologie'] },

  { key: 'k-si-einheit', off: 'zu speziell (28.11.2026)', cat: 'wissen', fam: 'einheit', kind: 'name', q: 'Nenne eine SI-Einheit (Basiseinheit oder abgeleitete Einheit mit eigenem Namen)',
    a: `Meter
Kilogramm
Sekunde
Volt
Watt
Ampere
Kelvin
Grad Celsius | Celsius
Joule
Newton
Hertz
Ohm
Pascal
Mol
Tesla
Candela
Coulomb
Lux
Lumen
Becquerel
Sievert
Farad
Siemens
Gray
Weber
Henry
Radiant
Steradiant
Katal`,
    oiam: 'Katal', why: 'Einheit der katalytischen Aktivität (Mol pro Sekunde) – 1999 als jüngste abgeleitete SI-Einheit eingeführt.',
    src: ['de:Internationales Einheitensystem'] },

  { key: 'k-aminosaeure', off: 'zu speziell (28.11.2026)', cat: 'wissen', fam: 'k-biochemie', kind: 'sache', q: 'Nenne eine proteinogene Aminosäure',
    a: `Glycin
Alanin
Lysin
Leucin
Glutamin
Cystein
Tryptophan
Arginin
Valin
Glutaminsäure | Glutamat
Isoleucin
Methionin
Phenylalanin
Prolin
Serin
Threonin
Tyrosin
Histidin
Asparagin
Asparaginsäure | Aspartat
Selenocystein
Pyrrolysin`,
    oiam: 'Pyrrolysin', why: 'Die 22. proteinogene Aminosäure, erst 2002 entdeckt – sie kommt vor allem in methanbildenden Mikroorganismen vor.',
    src: ['de:Aminosäuren'] },

  { key: 'k-primzahl', cat: 'wissen', fam: 'k-primzahl', kind: 'kombi', q: 'Nenne eine Primzahl unter 100',
    a: `2 | zwei
3 | drei
5 | fünf
7 | sieben
11 | elf
13 | dreizehn
17 | siebzehn
19 | neunzehn
23 | dreiundzwanzig
97 | siebenundneunzig
31 | einunddreißig
37 | siebenunddreißig
29 | neunundzwanzig
41 | einundvierzig
43 | dreiundvierzig
47 | siebenundvierzig
53 | dreiundfünfzig
59 | neunundfünfzig
61 | einundsechzig
67 | siebenundsechzig
71 | einundsiebzig
73 | dreiundsiebzig
79 | neunundsiebzig
83 | dreiundachtzig
89 | neunundachtzig`,
    oiam: '89', why: 'Die zweitgrößte Primzahl unter 100 – und zugleich eine Fibonacci-Zahl (…, 34, 55, 89, 144, …).',
    src: ['de:Primzahl'] },

  { key: 'k-buchstabiertafel', off: 'zu speziell (28.11.2026)', cat: 'sprache', fam: 'k-alphabet', kind: 'sache', q: 'Nenne ein Wort der klassischen deutschen Buchstabiertafel (Anton, Berta, …)',
    a: `Anton
Berta | Bertha
Cäsar | Caesar
Dora
Emil
Friedrich
Gustav
Heinrich
Ida
Ludwig
Otto
Paula
Richard
Theodor
Ulrich
Wilhelm
Martha | Marta
Nordpol
Julius
Kaufmann
Quelle
Samuel | Siegfried
Viktor
Zacharias | Zeppelin
Xanthippe
Ypsilon
Ärger
Übermut
Charlotte
Schule
Eszett
Ökonom`,
    oiam: 'Ökonom', why: 'Stand in der alten Buchstabiertafel für das Ö – so wie „Ärger“ für Ä und „Übermut“ für Ü.',
    src: ['de:Buchstabiertafel'] },

  { key: 'k-wortart', cat: 'sprache', fam: 'k-wortart', kind: 'sache', q: 'Nenne eine Wortart (wie Nomen oder Verb)',
    a: `Nomen | Substantiv | Hauptwort | Namenwort
Verb | Zeitwort | Tuwort | Tätigkeitswort
Adjektiv | Eigenschaftswort | Wiewort
Artikel | Begleiter | Geschlechtswort
Pronomen | Fürwort
Adverb | Umstandswort
Präposition | Verhältniswort
Konjunktion | Bindewort
Numerale | Zahlwort
Interjektion | Ausrufewort | Empfindungswort
Partikel`,
    oiam: 'Partikel', why: 'Unveränderliche Wörtchen wie „ja“, „doch“ oder „halt“, die eine Aussage abtönen oder verstärken.',
    src: ['de:Wortart'] },

  { key: 'k-mozart-oper', off: 'zu speziell (28.11.2026)', cat: 'kultur', fam: 'k-oper', kind: 'name', q: 'Nenne eine Oper von Wolfgang Amadeus Mozart',
    a: `Die Zauberflöte | Zauberflöte
Don Giovanni
Die Hochzeit des Figaro | Figaros Hochzeit | Le nozze di Figaro | Hochzeit des Figaro
Così fan tutte
Die Entführung aus dem Serail | Entführung aus dem Serail
Idomeneo
La clemenza di Tito | Titus
Der Schauspieldirektor
La finta giardiniera | Die Gärtnerin aus Liebe
Bastien und Bastienne
Mitridate, re di Ponto | Mitridate
Lucio Silla
Il re pastore
La finta semplice
Ascanio in Alba
Zaide
Il sogno di Scipione
Apollo et Hyacinthus
Die Schuldigkeit des ersten Gebots
L’oca del Cairo | L'oca del Cairo
Lo sposo deluso`,
    oiam: 'Bastien und Bastienne', why: 'Ein Singspiel, das Mozart 1768 mit gerade einmal zwölf Jahren komponierte.',
    src: ['de:Wolfgang Amadeus Mozart', 'en:List of operas by Wolfgang Amadeus Mozart'] },

  { key: 'k-ghibli', off: 'zu speziell (28.11.2026)', cat: 'kultur', fam: 'k-animation', kind: 'name', q: 'Nenne einen Film des japanischen Studio Ghibli',
    a: `Chihiros Reise ins Zauberland | Spirited Away | Chihiro
Mein Nachbar Totoro | Totoro
Prinzessin Mononoke | Mononoke
Das wandelnde Schloss | Howl’s Moving Castle | Howls wandelndes Schloss
Kikis kleiner Lieferservice | Kiki
Ponyo – Das große Abenteuer am Meer | Ponyo
Das Schloss im Himmel | Laputa
Porco Rosso
Der Junge und der Reiher | The Boy and the Heron
Die letzten Glühwürmchen | Grave of the Fireflies
Nausicaä aus dem Tal der Winde | Nausicaä
Wie der Wind sich hebt | The Wind Rises
Arrietty – Die wundersame Welt der Borger | Arrietty
Das Königreich der Katzen | The Cat Returns
Stimme des Herzens | Whisper of the Heart
Die Legende der Prinzessin Kaguya | Prinzessin Kaguya
Erinnerungen an Marnie | Marnie
Pom Poko
Tränen der Erinnerung | Only Yesterday
Der Mohnblumenberg | From Up on Poppy Hill
Die Chroniken von Erdsee | Tales from Earthsea
Meine Nachbarn die Yamadas | Yamadas
Flüstern des Meeres | Ocean Waves
Aya und die Hexe | Earwig und die Hexe | Earwig and the Witch
Die rote Schildkröte | The Red Turtle`,
    oiam: 'Pom Poko', why: 'Film von 1994 über Marderhunde (Tanuki), die sich mit Verwandlungskünsten gegen ein Bauprojekt bei Tokio wehren.',
    src: ['de:Studio Ghibli'] },

  { key: 'k-zelda', cat: 'kultur', fam: 'videospiel', kind: 'name', q: 'Nenne ein Spiel aus der „Zelda“-Reihe',
    a: `Breath of the Wild
Ocarina of Time
Tears of the Kingdom
Twilight Princess
The Wind Waker | Wind Waker
Majora’s Mask | Majora's Mask | Majoras Mask
A Link to the Past
Skyward Sword
The Legend of Zelda (1986) | The Legend of Zelda | Zelda 1
Link’s Awakening | Link's Awakening
Zelda II: The Adventure of Link | The Adventure of Link | Zelda 2
A Link Between Worlds
Phantom Hourglass
Spirit Tracks
The Minish Cap | Minish Cap
Echoes of Wisdom
Oracle of Seasons
Oracle of Ages
Four Swords
Four Swords Adventures
Tri Force Heroes | Triforce Heroes`,
    oiam: 'The Minish Cap', why: 'Game-Boy-Advance-Abenteuer von 2004, in dem Link dank einer sprechenden Mütze auf Däumlingsgröße schrumpft.',
    src: ['de:The Legend of Zelda'] },

  { key: 'k-hogwarts', cat: 'kultur', fam: 'k-hogwarts', kind: 'sache', q: 'Nenne ein Schulfach in Hogwarts (Harry Potter)',
    a: `Zaubertränke | Potions
Verteidigung gegen die dunklen Künste | Defence Against the Dark Arts | Defense Against the Dark Arts
Verwandlung | Transfiguration
Zauberkunst | Charms
Kräuterkunde | Herbology
Pflege magischer Geschöpfe | Care of Magical Creatures
Wahrsagen | Divination
Astronomie | Astronomy
Geschichte der Zauberei | History of Magic
Flugunterricht | Flying
Muggelkunde | Muggle Studies
Alte Runen | Studium der Alten Runen | Ancient Runes | Study of Ancient Runes
Arithmantik | Arithmancy`,
    oiam: 'Arithmantik', why: 'Wahlfach über die magischen Eigenschaften von Zahlen – Hermines Lieblingsfach.',
    src: ['https://harrypotter.fandom.com/de/wiki/Schulfächer', 'en:Hogwarts'] },

  { key: 'k-em-gastgeber', cat: 'sport', fam: 'k-gastgeber', kind: 'name', q: 'Nenne ein Land, in dem schon Spiele einer Fußball-EM der Männer stattfanden',
    a: `Deutschland | BRD
Frankreich
England
Italien
Spanien
Portugal
Österreich
Schweiz
Belgien
Niederlande | Holland
Polen
Ukraine
Schweden
Dänemark
Schottland
Ungarn
Rumänien
Russland
Jugoslawien
Aserbaidschan`,
    oiam: 'Aserbaidschan', why: 'Baku war einer der elf Spielorte der quer durch Europa ausgetragenen EM 2020 (gespielt 2021).',
    src: ['de:Fußball-Europameisterschaft', 'de:Fußball-Europameisterschaft 2021'] },

  { key: 'k-bl-gruender', off: 'zu speziell (28.11.2026)', cat: 'sport', fam: 'k-bundesliga', kind: 'name', q: 'Nenne einen der 16 Gründungsvereine der Fußball-Bundesliga (1963)',
    a: `Borussia Dortmund | BVB | Dortmund
Hamburger SV | HSV
1. FC Köln | FC Köln | Köln
Eintracht Frankfurt | Frankfurt
VfB Stuttgart | Stuttgart
Werder Bremen | SV Werder Bremen | Bremen
FC Schalke 04 | Schalke 04 | Schalke
1. FC Nürnberg | Nürnberg
1. FC Kaiserslautern | Kaiserslautern | FCK
Hertha BSC | Hertha
TSV 1860 München | 1860 München | Sechzig
Eintracht Braunschweig | Braunschweig
Karlsruher SC | KSC
Meidericher SV | MSV Duisburg | Duisburg
1. FC Saarbrücken | Saarbrücken
Preußen Münster | Münster`,
    oiam: 'Preußen Münster', why: 'War 1963 Gründungsmitglied, stieg aber schon nach der ersten Saison wieder ab.',
    src: ['de:Fußball-Bundesliga 1963/64'] },

  { key: 'k-sowjetrepublik', cat: 'geschichte', fam: 'k-sowjet', kind: 'name', q: 'Nenne ein Land, das früher zur Sowjetunion gehörte',
    a: `Russland
Ukraine
Belarus | Weißrussland
Kasachstan
Georgien
Litauen
Lettland
Estland
Armenien
Aserbaidschan
Usbekistan
Moldau | Moldawien | Republik Moldau
Kirgisistan | Kirgistan
Tadschikistan
Turkmenistan`,
    oiam: 'Turkmenistan', why: 'Wüstenstaat am Kaspischen Meer, der zu großen Teilen von der Karakum-Wüste bedeckt ist.',
    src: ['de:Sowjetunion'] },

  { key: 'k-titanen', off: 'zu speziell (28.11.2026)', cat: 'geschichte', fam: 'goetter', kind: 'name', q: 'Nenne einen der zwölf Titanen der griechischen Mythologie',
    a: `Kronos | Cronus
Rhea
Okeanos | Oceanus
Hyperion
Themis
Mnemosyne
Iapetos | Iapetus
Tethys
Theia
Koios
Phoibe | Phoebe
Kreios | Krios`,
    oiam: 'Kreios', why: 'Einer der sechs männlichen Titanen, Sohn von Uranos und Gaia – die Mythen erzählen über ihn fast nichts.',
    src: ['de:Titan (Mythologie)'] },

  { key: 'k-android', off: 'zu speziell (28.11.2026)', cat: 'technik', fam: 'os', kind: 'name', q: 'Nenne einen Süßigkeiten-Codenamen einer Android-Version',
    a: `KitKat
Lollipop
Oreo
Marshmallow
Nougat
Pie
Jelly Bean
Ice Cream Sandwich
Cupcake
Donut
Gingerbread
Froyo
Eclair | Éclair
Honeycomb
Tiramisu
Snow Cone
Red Velvet Cake
Quince Tart
Upside Down Cake
Vanilla Ice Cream
Baklava`,
    oiam: 'Honeycomb', why: 'Android 3.0 von 2011 – die einzige Version, die ausschließlich für Tablets gedacht war.',
    src: ['de:Liste von Android-Versionen'] },

  { key: 'k-python', off: 'zu speziell (28.11.2026)', cat: 'technik', fam: 'programmieren', kind: 'name', q: 'Nenne ein reserviertes Schlüsselwort der Programmiersprache Python',
    a: `if
else
for
while
def
return
import
class
True
False
None
and
or
not
in
is
elif
try
except
from
as
with
lambda
pass
break
continue
finally
raise
global
yield
del
assert
async
await
nonlocal`,
    oiam: 'nonlocal', why: 'Erlaubt einer verschachtelten Funktion, eine Variable der umgebenden Funktion neu zu belegen – gibt es erst seit Python 3.',
    src: ['https://docs.python.org/3/reference/lexical_analysis.html#keywords', 'en:Python syntax and semantics'] },
];
