#!/bin/sh
# =============================================================================
# Tägliches Backup der Spioniro-Datenbank auf dem Raspberry Pi
# Doku: docs/SEO_UND_SICHERHEIT.md (Abschnitt „Backups“)
# =============================================================================
# Sichert die komplette Supabase-Datenbank (Schema + Daten + Funktionen) als
# pg_dump im Custom-Format, prüft die Datei und hebt auf:
#   14 Tagesstände (daily/) und 8 Sonntagsstände (weekly/).
#
# Einmalig auf dem Pi einrichten (vom Repo-Rechner aus):
#   scp scripts/pi-backup.sh claude-pcnico:~/backups/pi-backup.sh
#   ssh claude-pcnico 'chmod 700 ~/backups/pi-backup.sh && ~/backups/pi-backup.sh'
#   ssh claude-pcnico '(crontab -l; echo "37 3 * * * $HOME/backups/pi-backup.sh >> $HOME/backups/auto/backup.log 2>&1 # spioniro-backup") | crontab -'
#
# Wiederherstellen (überschreibt die Datenbank – vorher aktuellen Stand sichern!):
#   docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists --no-owner < spioniro-JJJJ-MM-TT.dump
#
# Wichtig: Die Dateien liegen auf derselben SD-Karte wie die Datenbank. Gegen
# Kartendefekt hilft nur eine Kopie woanders hin (z. B. regelmäßig per rsync/scp
# auf einen anderen Rechner oder in einen Cloud-Speicher), siehe Doku.
# =============================================================================
set -eu

DIR="${SPIONIRO_BACKUP_DIR:-$HOME/backups/auto}"
CONTAINER="${SPIONIRO_DB_CONTAINER:-supabase-db}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
MIN_BYTES="${MIN_BYTES:-500000}"   # deutlich kleiner = etwas ist schiefgelaufen (normal: ~2 MB)

umask 077
mkdir -p "$DIR/daily" "$DIR/weekly"
STAMP=$(date +%Y-%m-%d)
OUT="$DIR/daily/spioniro-$STAMP.dump"
TMP="$OUT.part"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

trap 'rm -f "$TMP"' EXIT
docker exec "$CONTAINER" pg_dump -U postgres -d postgres -Fc --no-owner > "$TMP"

SIZE=$(wc -c < "$TMP")
if [ "$SIZE" -lt "$MIN_BYTES" ]; then
  log "FEHLER: Backup zu klein ($SIZE Bytes) – alte Stände bleiben unangetastet"
  exit 1
fi
# Lesbarkeit prüfen: Inhaltsverzeichnis muss sich lesen lassen
if ! docker exec -i "$CONTAINER" pg_restore -l < "$TMP" > /dev/null 2>&1; then
  log "FEHLER: Backup nicht lesbar – alte Stände bleiben unangetastet"
  exit 1
fi
mv "$TMP" "$OUT"

# Sonntags zusätzlich eine Wochenkopie
if [ "$(date +%u)" = "7" ]; then cp "$OUT" "$DIR/weekly/spioniro-$STAMP.dump"; fi

# Rotation: nur nach einem erfolgreichen Backup aufräumen
ls -1t "$DIR"/daily/spioniro-*.dump 2>/dev/null | tail -n +"$((KEEP_DAILY + 1))" | while read -r f; do rm -f "$f"; done
ls -1t "$DIR"/weekly/spioniro-*.dump 2>/dev/null | tail -n +"$((KEEP_WEEKLY + 1))" | while read -r f; do rm -f "$f"; done

log "OK $OUT ($SIZE Bytes)"
