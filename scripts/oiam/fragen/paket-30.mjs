// Paket 30 – freier Pool: Technik und Marken (29.11.2026)
export default [
  { key: 'f-automarke', cat: 'technik', fam: 'auto', kind: 'name', pool: 'frei', wk: ['Automarke', 'Unternehmen', 'Automobilhersteller'], wkFirst: true,
    q: 'Nenne eine Automarke (auch frühere)',
    a: `Volkswagen | VW
BMW
Mercedes-Benz | Mercedes
Audi
Porsche @Porsche
Opel
Ford @Ford Motor Company
Toyota
Honda @Honda
Nissan
Mazda
Mitsubishi @Mitsubishi Motors
Subaru
Suzuki @Suzuki
Hyundai @Hyundai Motor Company
Kia
Tesla @Tesla, Inc.
Ferrari
Lamborghini
Maserati
Alfa Romeo
Fiat
Lancia
Bugatti
Bentley
Rolls-Royce @Rolls-Royce Motor Cars
Aston Martin
Jaguar @Jaguar Cars
Land Rover
Mini @Mini (Marke)
Smart @Smart (Automarke)
Peugeot
Renault
Citroën | Citroen
Dacia
Seat @Seat (Automobilhersteller)
Cupra
Škoda | Skoda @Škoda Auto
Volvo @Volvo Cars
Saab @Saab Automobile
Chevrolet
Cadillac
Dodge
Jeep
Chrysler
Lincoln @Lincoln (Automarke)
Lexus
Infiniti
Genesis @Genesis (Automarke)
BYD
Polestar
Lada
Trabant | Trabi
Wartburg @Wartburg (Automarke)
Borgward
DeLorean | DeLorean Motor Company @DeLorean Motor Company
Lotus @Lotus Cars
McLaren @McLaren Automotive
Pagani
Koenigsegg
Alpina
Maybach
Isuzu
Daihatsu
Daewoo
Rover @Rover (Automarke)
Talbot
Simca
NSU
DKW
Horch
Wanderer @Wanderer (Automarke)
Hanomag
Tatra @Tatra (Fahrzeughersteller)
Zastava
Moskwitsch`,
    oiam: 'Horch', why: 'Eine Zwickauer Luxusmarke der 1920er/30er – ihr Gründer August Horch gründete danach Audi („horch“ auf Latein).',
    src: ['de:Liste der Automarken'], gf: 'Modelle zählen nicht (Golf, Käfer); Motorradmarken nur mit Autos (BMW ja); Konzerne nur als Marke (Stellantis nicht).',
    sb: '„Mercedes“ = Mercedes-Benz' },

  { key: 'f-vw-modell', cat: 'technik', fam: 'auto-modell', kind: 'name', pool: 'frei', wkPat: ['VW {}', 'Volkswagen {}'], wkFirst: true,
    q: 'Nenne ein Automodell von Volkswagen (VW)',
    a: `Golf
Polo
Passat
Käfer
Tiguan
Touran
Touareg
Up | up! @VW Up
Bulli | Bus | Transporter | T1 @VW-Bus
ID.3 | ID3
ID.4 | ID4
ID. Buzz | ID Buzz
Arteon
Scirocco
Corrado
Jetta
Vento
Bora
Sharan
Caddy
Amarok
Phaeton
Fox
Lupo
Beetle | New Beetle @VW New Beetle
Eos
T-Roc
T-Cross
Taigo
Caravelle
Multivan
California
Karmann Ghia
Iltis
Derby
Santana
Kübelwagen
Schwimmwagen
Typ 3 | 1500
Typ 4 | 411
K70
XL1
Golf GTI | GTI
Golf Cabrio
Polo GTI`,
    oiam: 'Iltis', why: 'Ein kantiger Geländewagen, den VW in den 1970ern für die Bundeswehr baute – aus seinen Tests entstand der Audi-quattro-Antrieb.',
    src: ['de:Liste der Volkswagen-Modelle'], gf: 'Konzernmarken zählen nicht (Audi A4, Skoda Octavia); Varianten mit eigenem Namen zählen (Golf GTI); Nutzfahrzeuge zählen (Caddy, Amarok).',
    sb: '„Bus“ = Bulli' },

  { key: 'f-programmiersprache', cat: 'technik', fam: 'programmieren', kind: 'name', pool: 'frei', wk: ['Programmiersprache'], wkFirst: true,
    q: 'Nenne eine Programmiersprache',
    a: `Python
Java
JavaScript
C | C++ | C# @C (Programmiersprache)
PHP
Ruby
Swift
Kotlin
Go | Golang
Rust
TypeScript
HTML
CSS
SQL
Perl
Visual Basic | VB
Pascal
Delphi
Fortran
COBOL
Assembler | Assembly @Assemblersprache
BASIC
R
MATLAB
Scratch
Lua
Haskell
Scala
Dart
Lisp
Prolog
Erlang
Elixir
Julia
Objective-C
Bash | Shell @Bash (Shell)
PowerShell
Groovy
Clojure
F#
OCaml
Smalltalk
Ada
Logo
Brainfuck
Whitespace
Shakespeare
Zig`,
    oiam: 'Whitespace', why: 'Eine Scherz-Programmiersprache, die nur aus Leerzeichen, Tabs und Zeilenumbrüchen besteht – der Code ist unsichtbar.',
    src: ['de:Liste von Programmiersprachen'], gf: 'Auszeichnungs- und Abfragesprachen zählen (HTML, CSS, SQL); Frameworks nicht (React); C++ und C# werden wie C gewertet (Sonderzeichen unterscheidet die Eingabe nicht).',
    sb: '„Code“ → zu ungenau' },

  { key: 'f-betriebssystem-konsole', cat: 'technik', fam: 'computer', kind: 'name', pool: 'frei', wk: ['Betriebssystem', 'Spielkonsole'], wkFirst: true,
    q: 'Nenne ein Betriebssystem oder eine Spielkonsole',
    a: `Windows | Microsoft Windows @Microsoft Windows
macOS | Mac OS
Linux
Android
iOS
Ubuntu
Debian
Chrome OS | ChromeOS
MS-DOS | DOS
Unix
Fedora
Red Hat
Linux Mint
Arch Linux
FreeBSD
Solaris
HarmonyOS
Symbian
BlackBerry OS
Windows Phone
AmigaOS
Atari TOS
PlayStation
PlayStation 2 | PS2
PlayStation 5 | PS5
Xbox
Xbox 360
Nintendo Switch | Switch
Wii
Wii U
Nintendo 64 | N64
Super Nintendo | SNES
NES | Nintendo Entertainment System
Game Boy | Gameboy
Nintendo DS | DS
Nintendo 3DS | 3DS
GameCube
Sega Mega Drive | Mega Drive
Sega Dreamcast | Dreamcast
Sega Saturn
Atari 2600
PSP | PlayStation Portable
PS Vita | PlayStation Vita
Steam Deck
Game Gear
Neo Geo
Virtual Boy
Ouya
TempleOS`,
    oiam: 'Virtual Boy', why: 'Nintendos 3D-Konsole von 1995: ein rot-schwarzes Brillengerät auf Stelzen, das Kopfweh machte und nach einem Jahr eingestellt wurde.',
    src: ['de:Liste von Betriebssystemen', 'de:Liste der Videospielkonsolen'], gf: 'Computer zählen nicht (Commodore 64 – Grenzfall abgelehnt); Handhelds zählen; Versionsnummern zählen bei Konsolen (PS2), bei Windows nicht (Windows 10 = Windows).',
    sb: '„PlayStation“ zählt für die erste' },

  { key: 'f-app-netzwerk', cat: 'technik', fam: 'app', kind: 'name', pool: 'frei', wk: ['App', 'Website', 'soziales Netzwerk'], wkFirst: true,
    q: 'Nenne ein soziales Netzwerk, eine Messenger- oder Video-App',
    a: `WhatsApp
Instagram
TikTok
Facebook
YouTube
Snapchat
X | Twitter @X (Plattform)
Telegram
Signal @Signal (Messenger)
Discord
Twitch
Reddit
Pinterest
LinkedIn
Xing
Threads @Threads (Soziales Netzwerk)
Bluesky
Mastodon @Mastodon (Software)
BeReal
Tumblr
Netflix
Skype
Zoom
Microsoft Teams | Teams
Facetime
Viber
WeChat
Line @Line (Messenger)
Threema
StudiVZ
SchülerVZ
MySpace
ICQ
MSN Messenger | MSN | Windows Live Messenger
Wer-kennt-wen | wer-kennt-wen.de
Lokalisten
Jodel
Clubhouse
Vine
Periscope
Google+
Tinder
Bumble
Hinge
Kik
Ello
Diaspora`,
    oiam: 'Lokalisten', why: 'Ein Münchner soziales Netzwerk der 2000er, das in Bayern größer war als Facebook – 2016 abgeschaltet.',
    src: ['de:Liste sozialer Netzwerke'], gf: 'Video-Apps zählen (Netflix, YouTube); reine Musik-Apps nicht (Spotify); E-Mail-Dienste nicht; frühere Netzwerke zählen (StudiVZ).',
    sb: '„Meta“ → Konzern' },

  { key: 'f-techfirma', cat: 'technik', fam: 'techfirma', kind: 'name', pool: 'frei', wk: ['Unternehmen'], wkFirst: true,
    q: 'Nenne ein Technologieunternehmen (Computer, Software, Internet)',
    a: `Apple @Apple
Microsoft
Google | Alphabet @Google LLC
Amazon @Amazon
Meta | Facebook @Meta Platforms
Samsung
IBM
Intel
AMD
Nvidia
SAP
Oracle @Oracle
Cisco @Cisco Systems
Dell @Dell Technologies
HP | Hewlett-Packard @Hewlett-Packard
Lenovo
Asus
Acer
Huawei
Xiaomi
Sony
Netflix
Spotify
Uber
Airbnb
OpenAI
Anthropic
Tesla @Tesla, Inc.
Adobe @Adobe Inc.
Siemens
Infineon
Qualcomm
ARM | Arm Holdings @Arm Holdings
TSMC
Alibaba @Alibaba Group
Tencent
Baidu
ByteDance
Zalando
Delivery Hero
Telekom | Deutsche Telekom @Deutsche Telekom
Vodafone
1&1 | 1und1
Commodore @Commodore International
Atari
Nokia
Ericsson
Logitech
Texas Instruments
Xerox
Palantir
Nixdorf | Nixdorf Computer @Nixdorf Computer`,
    oiam: 'Nixdorf', why: 'Ein Paderborner Computerhersteller, der in den 1980ern zu den größten Europas gehörte – heute erinnert das größte Computermuseum der Welt an ihn.',
    src: ['de:Liste der größten IT-Unternehmen'], gf: 'Konzerne und Tochterfirmen zählen (Google/Alphabet); Telekommunikationsfirmen zählen; reine Händler nicht (MediaMarkt).',
    sb: '„Google“ und „Alphabet“ sind dasselbe' },

  { key: 'f-raumfahrt', cat: 'technik', fam: 'raumfahrt', kind: 'name', pool: 'frei', wk: ['Raumsonde', 'Raumfahrt', 'Raumschiff'], wkFirst: true,
    q: 'Nenne ein Raumschiff, eine Raumsonde oder eine Weltraummission',
    a: `Apollo 11 | Apollo
Sputnik | Sputnik 1
Voyager | Voyager 1 @Voyager 1
Voyager 2
ISS | Internationale Raumstation @Internationale Raumstation
Hubble | Hubble-Weltraumteleskop @Hubble-Weltraumteleskop
James-Webb-Weltraumteleskop | James Webb | JWST
Space Shuttle | Shuttle
Challenger @Challenger (Raumfähre)
Columbia @Columbia (Raumfähre)
Discovery @Discovery (Raumfähre)
Atlantis @Atlantis (Raumfähre)
Endeavour @Endeavour (Raumfähre)
Mir @Mir (Raumstation)
Wostok | Wostok 1
Gemini @Gemini-Programm
Mercury @Mercury-Programm
Apollo 13
Saturn V
Falcon 9
Starship @Starship (SpaceX)
Crew Dragon | Dragon @Dragon 2
Sojus
Ariane | Ariane 5 @Ariane 5
Rosetta @Rosetta (Sonde)
Philae
Curiosity @Curiosity (Rover)
Perseverance @Perseverance (Rover)
Opportunity @Opportunity (Rover)
Spirit @Spirit (Rover)
Cassini | Cassini-Huygens
Huygens @Huygens (Sonde)
New Horizons
Pioneer 10
Juno @Juno (Raumsonde)
Galileo @Galileo (Raumsonde)
Viking @Viking-Programm
Luna 9
Lunochod
Artemis | Artemis I @Artemis-Programm
Chandrayaan-3 | Chandrayaan
Tianwen-1
Tiangong
Skylab
Salut @Saljut
Parker Solar Probe
Kepler @Kepler (Weltraumteleskop)
Gaia @Gaia (Raumsonde)
Ingenuity
Giotto @Giotto (Sonde)
Ulysses @Ulysses (Raumsonde)
Spacelab
Hayabusa @Hayabusa (Sonde)
Venera
Mars Express`,
    oiam: 'Giotto', why: 'Eine europäische Sonde, die 1986 durch den Kopf des Halleyschen Kometen flog – benannt nach dem Maler, der den Kometen als Stern von Bethlehem malte.',
    src: ['de:Liste der Raumsonden', 'de:Liste der bemannten Raumflüge'], gf: 'Raketen zählen (Saturn V, Ariane); Raumstationen zählen; Astronauten und Tiere nicht (Laika); Satellitensysteme (GPS) nicht.',
    sb: '„Apollo“ = Apollo 11' },

  { key: 'f-flugzeug', cat: 'technik', fam: 'flugzeug', kind: 'name', pool: 'frei', wk: ['Flugzeug'], wkFirst: true,
    q: 'Nenne ein Flugzeugmodell oder einen Flugzeughersteller',
    a: `Boeing 747 | Jumbo | Jumbojet
Airbus A380 | A380
Concorde
Airbus | Airbus SE @Airbus
Boeing
Boeing 737 | 737
Airbus A320 | A320
Boeing 777 | 777
Boeing 787 | Dreamliner
Airbus A350 | A350
Airbus A330 | A330
Cessna
Eurofighter | Eurofighter Typhoon
Tornado @Panavia Tornado
F-16 | Fighting Falcon @General Dynamics F-16
F-35
Starfighter | F-104 @Lockheed F-104
Messerschmitt Bf 109 | Bf 109
Junkers Ju 52 | Tante Ju | Ju 52
Spitfire @Supermarine Spitfire
B-52
Hercules | C-130 @Lockheed C-130
Embraer
Bombardier @Bombardier Aerospace
Dornier
Antonow | Antonow An-225 | An-225 @Antonow An-225
Tupolew | Tu-144 @Tupolew Tu-144
Iljuschin
Lockheed
McDonnell Douglas
Douglas DC-3 | DC-3
Learjet
Piper @Piper Aircraft
ATR @ATR (Flugzeughersteller)
Fokker
Gulfstream @Gulfstream Aerospace
Comet @De Havilland DH.106 Comet
Wright Flyer
Spirit of St. Louis
Stealth-Bomber | B-2 @Northrop B-2
SR-71 | Blackbird @Lockheed SR-71
MiG-29 | MiG @Mikojan-Gurewitsch MiG-29
Saab Gripen | Gripen
Rafale @Dassault Rafale
Airbus Beluga | Beluga @Airbus Beluga
Super Guppy
Spruce Goose | Hughes H-4 Hercules @Hughes H-4
Grumman
Heinkel
Focke-Wulf
Beechcraft`,
    oiam: 'Spruce Goose', why: 'Das größte Wasserflugzeug aller Zeiten von Howard Hughes – es flog 1947 genau einmal, rund eine Minute lang.',
    src: ['de:Liste von Flugzeugtypen'], gf: 'Hubschrauber und Luftschiffe zählen nicht; Fluggesellschaften nicht; Hersteller und Modelle zählen beide.',
    sb: '„Jet“ → zu ungenau' },
];
