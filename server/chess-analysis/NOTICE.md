# Quellen und Lizenzen

Der Python-Analysedienst (`analysis.py`, `app.py` und Tests) wird unter
GPL-3.0-or-later bereitgestellt. Der übrige Gamehub erhält dadurch keine neue
projektweite Lizenz.

- python-chess 1.11.2, Niklas Fiekas und Mitwirkende, GPL-3.0-or-later:
  https://github.com/niklasf/python-chess/tree/v1.11.2
- Stockfish 19, Stockfish-Entwickler und Mitwirkende, GPL-3.0:
  https://github.com/official-stockfish/Stockfish/tree/sf_19
  Das unveränderte offizielle ARM64-Paket enthält Lizenz und Enginequellen.
  Der Docker-Build prüft die veröffentlichte SHA-256-Prüfsumme des Pakets.
- Vollständiger GPL-3.0-Text: `COPYING.txt` in diesem Verzeichnis und im
  Stockfish-Paket. Quellen, Build-Konfiguration und Versionen werden gemeinsam
  im Repository bereitgestellt.

Chesskit wurde als Alternative untersucht, aber kein Code, keine Oberfläche
und keine Grafik daraus übernommen. Die deutsche Testoberfläche verwendet
vorhandene Figuren des Gamehubs und neu geschriebenen Code.

Die üblichen Zugbezeichnungen und die öffentlich beschriebenen Schwellen für
verlorene erwartete Punkte dienen als Orientierung:
https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-etc
Das verwendete WDL-, Opfer- und Genauigkeitsmodell ist eigenständig. Es ist
nicht Chess.coms proprietäres Bewertungsmodell und behauptet keine identischen
Bewertungen. Die Buchzug-Erkennung nutzt nur ein kleines, selbst gepflegtes
Eröffnungsrepertoire, keine vollständige Eröffnungsdatenbank.
