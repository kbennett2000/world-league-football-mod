#!/usr/bin/env bash
# wlf-mod launch wrapper: puts the mod back by itself after a game update.
#
# Steam launch option (World League Football > Properties > General > Launch options):
#   /path/to/wlf-mod/tools/wlf-launch.sh %command%
#
# On every launch, before the game starts, it runs tools/wlf-auto.mjs:
#   - already modded      -> the game starts at once;
#   - new unmodded build  -> backs up the originals to ./backup, applies the mod, verifies, then the game starts.
# It never stops the game from starting. On any failure (a missing anchor, an error, the time limit) the install is left as it
# was (unmodded), the reason goes to wlf-launch.log in this project folder, a desktop notification says why, and the game starts.
# The game command (%command%) is passed through exactly as Steam gave it.
#
# Deliberately no `set -e`: nothing here may prevent the final exec.

# node: WLF_MOD_NODE, else NODE= in tools/wlf-launch.local (machine-specific, not in the repository; Steam's PATH often lacks
# nvm, so put an absolute path there), else whatever node is on PATH.
[ -f "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/wlf-launch.local" ] && . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/wlf-launch.local"
NODE=${WLF_MOD_NODE:-${NODE:-$(command -v node)}}
LIMIT=${WLF_MOD_LAUNCH_LIMIT:-300}                      # seconds for check + apply before giving up (an apply takes 20-60 s)
GRACE=${WLF_MOD_LAUNCH_GRACE:-120}                      # extra seconds to finish an install step already under way
NOTIFY=${WLF_MOD_NOTIFY:-notify-send}                   # (tests replace this to capture notifications)

HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" 2>/dev/null && pwd)
PROJECT=$(dirname "$HERE")
LOG=${WLF_MOD_LAUNCH_LOG:-$PROJECT/wlf-launch.log}

# Helper programs run without Steam's library overrides (they are for the game, not for node or notify-send).
host() { env -u LD_PRELOAD -u LD_LIBRARY_PATH "$@"; }
log() { printf '%s [launch %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$$" "$*" >>"$LOG" 2>/dev/null; }
notify() {  # $1 the reason; $2 "kept" when the game still has the mod it had (an update failed)
  local bus=${DBUS_SESSION_BUS_ADDRESS:-} title="World League Football: mod not applied" how="without the mod"
  [ "${2:-}" = kept ] && title="World League Football: mod not updated" && how="with the mod it already had"
  [ -z "$bus" ] && [ -S "/run/user/$(id -u)/bus" ] && bus="unix:path=/run/user/$(id -u)/bus"
  ( DBUS_SESSION_BUS_ADDRESS=$bus host timeout 10 "$NOTIFY" -a "World League Football mod" -u critical \
      "$title" "$1 The game started $how. Details: $LOG" >/dev/null 2>&1 & ) 2>/dev/null
}

# Keep the log small: past 1 MB the old part moves to wlf-launch.log.old.
if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG" 2>/dev/null || echo 0)" -gt 1048576 ]; then mv -f "$LOG" "$LOG.old" 2>/dev/null; fi

log "launch: $# argument(s): $(printf '%q ' "$@")"
if [ "$#" -eq 0 ]; then
  log "no game command given: the launch option must end with %command%"
  notify "The launch option is missing %command%."
  exit 1
fi

reason=""
start=$(date +%s%N)
if [ ! -x "$NODE" ]; then
  reason="node was not found at $NODE (set NODE in tools/wlf-launch.local)."
else
  rf="$PROJECT/.wlf-launch-reason.$$"
  rm -f "$rf" 2>/dev/null
  # One launch at a time; the game command is only read (to check which install is being started).
  WLF_LAUNCH_REASON_FILE=$rf host flock -w $((LIMIT + GRACE + 30)) "$PROJECT/.wlf-launch.lock" \
    timeout -k "$GRACE" "$LIMIT" "$NODE" "$HERE/wlf-auto.mjs" "$@" </dev/null >>"$LOG" 2>&1
  rc=$?
  case $rc in
    0) ;;
    124) reason="the check took longer than ${LIMIT} s and was stopped; the game files were left as they were." ;;
    137) reason="the check had to be killed after $((LIMIT + GRACE)) s." ;;
    1)   reason="another launch held the lock, or the check failed to start (exit 1)." ;;
    *)   reason="$(cat "$rf" 2>/dev/null)"; [ -n "$reason" ] || reason="the check failed (exit $rc)." ;;
  esac
  [ -s "$rf" ] && [ "$rc" -ne 2 ] && reason="$reason ($(cat "$rf" 2>/dev/null))"
  rm -f "$rf" 2>/dev/null
  if [ "$rc" -ne 0 ]; then
    # Make sure the archive and the exe still match (only acts on a half-finished install by this tool).
    host timeout -k 30 300 "$NODE" "$HERE/patch.mjs" repair ${WLF_MOD_GAME_DIR:+--game "$WLF_MOD_GAME_DIR"} \
      ${WLF_MOD_BACKUP_DIR:+--backup "$WLF_MOD_BACKUP_DIR"} </dev/null >>"$LOG" 2>&1 || log "repair check: see the line above"
  fi
fi
ms=$(( ($(date +%s%N) - start) / 1000000 ))

if [ -n "$reason" ]; then
  kept=""
  case $reason in "[kept] "*) kept=kept; reason=${reason#"[kept] "} ;; esac
  case $reason in *.|*\)) ;; *) reason="$reason." ;; esac
  if [ -n "$kept" ]; then log "FAILED: $reason Starting the game with the mod it already had (check took ${ms} ms)."
  else log "FAILED: $reason Starting the game without the mod (check took ${ms} ms)."; fi
  notify "$reason" "$kept"
else
  log "ok: starting the game (check took ${ms} ms)"
fi
exec "$@"
