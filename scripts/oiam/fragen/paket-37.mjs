// Paket 37 – freier Pool: Figuren, Literatur, Schauspiel (29.11.2026)
export default [
  { key: 'f-disney-figur', cat: 'kultur', fam: 'disney-figur', kind: 'name', pool: 'frei', mess: ['wiki', 'ngram'],
    q: 'Nenne eine Figur aus einem Disney-Animationsfilm (ohne Micky Maus und Entenhausen)',
    a: `Simba
Elsa @Elsa (Disney)
Anna @Anna (Disney)
Olaf @Olaf (Disney)
Arielle
Belle @Belle (Disney)
Aladdin
Jasmin | Jasmine @Jasmin (Disney)
Dschinni | Genie
Mulan
Pocahontas @Pocahontas (Disney)
Rapunzel
Vaiana | Moana
Stitch @Lilo & Stitch
Dumbo
Bambi
Klopfer
Pinocchio
Peter Pan
Tinkerbell | Glöckchen @Tinker Bell
Captain Hook | Kapitän Hook
Balu | Baloo @Balu (Das Dschungelbuch)
Mogli @Mogli
Shir Khan
Kaa
King Louie
Timon
Pumbaa
Scar
Mufasa
Nala
Rafiki
Zazu
Ursula
Sebastian
Fabius
Cruella de Vil | Cruella
Pongo
Schneewittchen
Cinderella | Aschenputtel
Malefiz | Maleficent
Hercules
Megara | Meg
Quasimodo
Esmeralda
Tarzan
Kuzco
Lilo
Maui
Mirabel
Judy Hopps
Nick Wilde
Vanellope
Baymax
Gaston
Lumière | Lumiere
Madame Pottine | Mrs. Potts
Iago
Abu
Rajah
Mushu
Flynn Rider
Hei Hei
Fauna, Flora und Sonnenschein
Jiminy Grille | Jiminy Cricket @Jiminy Cricket`,
    oiam: 'Hei Hei', why: 'Der völlig verpeilte Hahn aus „Vaiana“, der ständig Steine frisst und sich trotzdem auf die gefährliche Seereise schmuggelt.',
    src: ['de:Liste der Disney-Figuren'], gf: 'Figuren aus Entenhausen zählen hier nicht (eigene Frage); Pixar-Figuren nicht; Realfilm-Figuren nicht.',
    sb: '„Prinzessin“ → zu ungenau' },

  { key: 'f-romanfigur', nn: true, cat: 'kultur', fam: 'literatur-figur', kind: 'name', pool: 'frei', mess: ['wiki', 'ngram'],
    q: 'Nenne eine berühmte Figur aus der Weltliteratur (Romane und Theaterstücke)',
    a: `Sherlock Holmes
Dracula | Graf Dracula
Frankenstein | Victor Frankenstein
Faust
Mephisto | Mephistopheles
Don Quijote | Don Quixote
Robinson Crusoe
Tom Sawyer
Huckleberry Finn | Huck Finn
Alice @Alice (Alice im Wunderland)
Gulliver
Hamlet @Hamlet (Figur)
Romeo
Werther
Effi Briest
Madame Bovary | Emma Bovary
Anna Karenina
Kapitän Ahab | Captain Ahab | Ahab
Moby Dick
Jean Valjean
Quasimodo
Phileas Fogg
Kapitän Nemo | Captain Nemo
Winnetou
Old Shatterhand
Oliver Twist
Ebenezer Scrooge | Scrooge
Dorian Gray
Jane Eyre
Elizabeth Bennet
Mr. Darcy | Darcy
Gatsby | Jay Gatsby @Der große Gatsby
Holden Caulfield
Atticus Finch
Hercule Poirot | Poirot
Miss Marple
Oskar Matzerath
Gregor Samsa
Josef K.
Siddhartha
Hans Castorp
Grenouille | Jean-Baptiste Grenouille
Raskolnikow
Peer Gynt
Nathan der Weise | Nathan
Wilhelm Tell
Mutter Courage
Woyzeck
Zarathustra
Lolita
Pinocchio
Bilbo Beutlin
Heathcliff
Odysseus
Tristram Shandy
Leopold Bloom
Dulcinea`,
    oiam: 'Leopold Bloom', why: 'Der Werbeakquisiteur, dessen 16. Juni 1904 in Dublin James Joyce im „Ulysses“ auf fast tausend Seiten erzählt – der „Bloomsday“ wird bis heute gefeiert.',
    src: ['de:Liste literarischer Figuren'], gf: 'Figuren aus Kinderbüchern zählen nur als Weltliteratur-Klassiker (Pinocchio ja, Conni nein); Comicfiguren nicht; Autoren nicht.',
    sb: '„Holmes“ = Sherlock Holmes' },

  { key: 'f-shakespeare', cat: 'kultur', fam: 'theater', kind: 'name', pool: 'frei', wk: ['Shakespeare', 'Drama'], wkFirst: true,
    q: 'Nenne ein Theaterstück von William Shakespeare',
    a: `Hamlet
Romeo und Julia
Macbeth
Othello
König Lear
Ein Sommernachtstraum | Sommernachtstraum
Der Kaufmann von Venedig
Der Widerspenstigen Zähmung
Was ihr wollt
Viel Lärm um nichts
Der Sturm
Julius Caesar
Antonius und Cleopatra
Wie es euch gefällt
Richard III.
Heinrich V.
Die lustigen Weiber von Windsor
Titus Andronicus
Coriolan
Timon von Athen
Ende gut, alles gut | Ende gut alles gut
Maß für Maß
Das Wintermärchen | Wintermärchen
Cymbeline
Perikles
Troilus und Cressida
Die Komödie der Irrungen | Komödie der Irrungen
Verlorene Liebesmüh
Die beiden Veroneser
Richard II.
Heinrich IV.
Heinrich VI.
Heinrich VIII.
König Johann
Die zwei edlen Vettern`,
    oiam: 'Die zwei edlen Vettern', why: 'Ein spätes Stück, das Shakespeare mit John Fletcher schrieb – es fehlt in der ersten Gesamtausgabe und wird fast nie gespielt.',
    src: ['de:William Shakespeare'], gf: 'Sonette und Gedichte zählen nicht; zugeschriebene Stücke nur, wenn allgemein anerkannt (Die zwei edlen Vettern); Bearbeitungen (West Side Story) nicht.',
    sb: '„Heinrich“ → zu ungenau' },

  { key: 'f-goethe-schiller', cat: 'kultur', fam: 'klassik', kind: 'name', pool: 'frei', wk: ['Goethe', 'Schiller', 'Drama', 'Gedicht'], wkFirst: true,
    q: 'Nenne ein Werk von Goethe oder Schiller',
    a: `Faust | Faust I @Faust. Eine Tragödie.
Die Leiden des jungen Werthers | Werther | Die Leiden des jungen Werther
Der Erlkönig | Erlkönig @Erlkönig (Ballade)
Der Zauberlehrling | Zauberlehrling
Götz von Berlichingen
Iphigenie auf Tauris
Egmont
Torquato Tasso
Wilhelm Meisters Lehrjahre
Die Wahlverwandtschaften
Prometheus @Prometheus (Goethe)
Heidenröslein
Dichtung und Wahrheit
Italienische Reise
West-östlicher Divan
Reineke Fuchs
Hermann und Dorothea
Clavigo
Stella @Stella (Goethe)
Wandrers Nachtlied
Willkommen und Abschied
Die Räuber
Kabale und Liebe
Wilhelm Tell
Maria Stuart
Don Karlos | Don Carlos @Don Karlos
Wallenstein
Die Jungfrau von Orleans
Die Braut von Messina
Das Lied von der Glocke | Die Glocke
Die Bürgschaft
Der Handschuh
An die Freude | Ode an die Freude
Der Taucher
Die Kraniche des Ibykus
Der Ring des Polykrates
Die Verschwörung des Fiesco zu Genua | Fiesko
Demetrius
Der Geisterseher
Der Verbrecher aus verlorener Ehre
Faust II
Gefunden @Gefunden (Goethe)
Der Fischer @Der Fischer (Goethe)
Mailied
Xenien`,
    oiam: 'Xenien', why: 'Spottverse, die Goethe und Schiller 1796 gemeinsam auf ihre Kritiker dichteten – über 400 bissige Zweizeiler.',
    src: ['de:Johann Wolfgang von Goethe', 'de:Friedrich Schiller'], gf: 'Werke beider Dichter zählen; Briefwechsel nicht; Vertonungen nicht (Beethovens Neunte zählt als „An die Freude“).',
    sb: '„Faust“ = Faust I' },

  { key: 'f-detektiv', nn: true, cat: 'kultur', fam: 'krimi', kind: 'name', pool: 'frei', mess: ['wiki', 'ngram'],
    q: 'Nenne einen Kommissar oder Detektiv aus Büchern, Film oder Fernsehen',
    a: `Sherlock Holmes
Hercule Poirot
Miss Marple
Columbo
Derrick
Horst Schimanski | Schimanski
Frank Thiel | Thiel
Karl-Friedrich Boerne | Boerne
Lena Odenthal | Odenthal
Batic und Leitmayr | Batic | Leitmayr
Ballauf und Schenk | Ballauf | Schenk
Maigret | Kommissar Maigret
Kurt Wallander | Wallander
Kommissar Dupin | Dupin
Kluftinger
Franz Eberhofer | Eberhofer
Kalle Blomquist
Justus Jonas
Nick Knatterton
Philip Marlowe
Sam Spade
Adrian Monk | Monk
Thomas Magnum | Magnum
Jessica Fletcher
Pater Brown | Father Brown
Inspector Barnaby | Barnaby
Inspector Lynley | Lynley
Inspector Clouseau | Clouseau
Dirty Harry | Harry Callahan
Kojak
Starsky und Hutch | Starsky | Hutch
Wilsberg | Georg Wilsberg
Stubbe
Siska
Faber | Peter Faber
Martin Beck
Harry Hole
Commissario Brunetti | Brunetti
Commissario Montalbano | Montalbano
Sarah Lund
Saga Norén
Lord Peter Wimsey
Nancy Drew
Veronica Mars
Dr. Watson | Watson
Kommissar Rex | Rex
Hubert und Staller
Auguste Dupin | C. Auguste Dupin
Ellery Queen
Nero Wolfe
Emil Tischbein
Lisbeth Salander
Cormoran Strike
Kay Scarpetta
Mma Ramotswe
Kommissar Haferkamp | Haferkamp`,
    oiam: 'Mma Ramotswe', why: 'Die erste Detektivin Botswanas aus Alexander McCall Smiths Romanen – sie löst ihre Fälle bei Rotbuschtee.',
    src: ['de:Liste fiktiver Detektive', 'de:Liste der Tatort-Kommissare'], gf: 'Teams zählen (Batic und Leitmayr); echte Polizisten nicht; Schauspieler nicht (Götz George = Schimanski zählt nicht als Antwort).',
    sb: '„Dupin“ → zählt als Kommissar Dupin' },

  { key: 'f-schauspieler-de', nn: true, cat: 'kultur', fam: 'schauspiel-de', kind: 'name', pool: 'frei', wk: ['Schauspieler', 'Schauspielerin'], wkFirst: true,
    q: 'Nenne einen deutschsprachigen Schauspieler oder eine Schauspielerin',
    a: `Til Schweiger
Matthias Schweighöfer
Elyas M’Barek | Elyas MBarek
Daniel Brühl
Diane Kruger
Christoph Waltz
Moritz Bleibtreu
Heiner Lauterbach
Veronica Ferres
Iris Berben
Mario Adorf
Götz George
Manfred Krug
Armin Mueller-Stahl
Jürgen Prochnow
Hannelore Elsner
Hannelore Hoger
Senta Berger
Romy Schneider
Marlene Dietrich
Hildegard Knef
Heinz Rühmann
Gert Fröbe
Klaus Kinski
Nastassja Kinski
Bruno Ganz
Ulrich Tukur
Ulrich Mühe
Martina Gedeck
Sebastian Koch
Jan Josef Liefers
Axel Prahl
Wotan Wilke Möhring
Tom Schilling
Florian David Fitz
Karoline Herfurth
Nora Tschirner
Jessica Schwarz
Alexandra Maria Lara
Sandra Hüller
Nina Hoss
Katja Riemann
Christoph Maria Herbst
Uwe Ochsenknecht
Jürgen Vogel
Ben Becker
Henry Hübchen
Katharina Thalbach
Corinna Harfouch
Lars Eidinger
Devid Striesow
Josef Bierbichler
Michael Bully Herbig | Bully Herbig | Bully
Christian Tramitz
Bjarne Mädel
Charly Hübner
Ulrike Folkerts
Inge Meysel
Liselotte Pulver
Horst Tappert
Fritz Wepper
Elmar Wepper
Maria Furtwängler
Heike Makatsch
August Diehl
Ulrich Matthes
Benno Fürmann
Hans Albers
Lilian Harvey
Zarah Leander
Hans Moser`,
    oiam: 'Lilian Harvey', why: 'Der größte Ufa-Star der frühen 1930er („Die Drei von der Tankstelle“) – geboren in London, eine Engländerin im deutschen Film.',
    src: ['de:Liste deutscher Schauspieler'], gf: 'Österreicher und Schweizer zählen (Christoph Waltz, Senta Berger); Komiker nur, wenn auch als Schauspieler bekannt (Bully Herbig); Synchronsprecher nicht.',
    sb: '„Wepper“ → zu ungenau' },
];
