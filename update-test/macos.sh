#!/bin/bash
# macos.sh <v1.dmg> <expected version> <output dir>
DMG=$1 EXPECT=$2 OUT=$3 failed=() n=0
mkdir -p "$OUT"; cd "$(dirname "$0")/.." || exit 1
ui() { osascript -l JavaScript update-test/ui.js "$@" 2>>"$OUT/ui-errors.txt"; }
check() { if [ "$2" = 0 ]; then echo "PASS $1 $3"; else echo "FAIL $1 $3"; failed+=("$1"); fi; }
shot() { n=$((n + 1)); screencapture -x "$OUT/$(printf %02d $n)-$1.png"; ui dump >"$OUT/$(printf %02d $n)-$1.txt"; }
wait_for() { local end=$((SECONDS + $1)); shift; while [ $SECONDS -lt $end ]; do [ "$("$@")" = yes ] && return 0; sleep 0.5; done; echo "(waited for: $*)"; return 1; }
stop_app() { pkill -if '/Applications/qSpider.app/Contents/MacOS/' ; sleep 3; }
version() { /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist" 2>/dev/null; }
APP=/Applications/qSpider.app DATA="$HOME/Library/Application Support/org.qsp.qspider" GAME="$HOME/games/saves"

# 1. Install v1: drag the app from the disk image.
m=$(hdiutil attach -nobrowse "$DMG" | grep -o '/Volumes/.*' | head -1); ls "$m"; cp -R "$m/qSpider.app" /Applications/; hdiutil detach -quiet "$m"
[ "$(version)" = 1.3.1 ]; check 'v1.3.1 is installed' $? "$(version) $(ls $APP/Contents/MacOS)"
uname -m; codesign -dv "$APP" 2>&1 | grep -E 'Signature|Identifier|flags'

# 2. A library with one game and one v1 save, as v1.3.1 stores them.
mkdir -p "$GAME" "$DATA/saves/saves"; cp apps/player-e2e/fixtures/saves/* "$GAME/"; cp apps/player-e2e/fixtures/old-saves/qsp-5.9.0.sav "$DATA/saves/saves/__1"
id=fa1d2e85-948b-49ca-b112-2bf45e53e1c4
printf '{"games":{"saves":{"id":"saves","title":"Saves game","loadConfig":{"url":"qsp://%s/","entrypoint":"saves.qsps","local_path":"%s","local_id":"%s"}}},"saves":{"saves":{"__1":{"timestamp":1798460490304,"game_id":"saves","key":"","slot":1}}}}' $id "$GAME" $id >"$DATA/qspider_1.db"
sum=$(md5 -q "$DATA/saves/saves/__1")

# 3. First start: read the prompt, choose No, set Russian.
open "$APP"; wait_for 60 ui has 'is now available'; shot v1-prompt
[ "$(ui has 'finish your current games')" = yes ]; check 'the prompt shows the warning in English' $?
[ "$(ui has 'пройдите начатые игры')" = yes ]; check 'the prompt shows the warning in Russian' $?
ui press No; sleep 2; wait_for 20 ui has 'Saves game'; check 'v1 goes on after No, with the game on the shelf' $?; shot v1-shelf
ui clickrole AXComboBox; sleep 1.5; shot v1-languages; ui click 'Русский'; wait_for 8 ui has 'Полка игр'; check 'v1 is in Russian' $?; shot v1-russian; sleep 3; stop_app

# Evidence for a failing update: can this machine fetch the package without a login, and what do v1 and macOS say?
url=$(curl -sL https://gist.githubusercontent.com/srg-kostyrko/3d64e4845a9cbc5ddb8d87fb83c46082/raw/bridge-test.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["platforms"]["darwin-aarch64"]["url"])')
echo "package url: $url"
probe() { # the limit of this IP address (asking for it is free), then the package itself
  curl -s https://api.github.com/rate_limit | python3 -c 'import json,sys; c=json.load(sys.stdin)["resources"]["core"]; print("anonymous limit:", c["remaining"], "of", c["limit"], "left")'
  echo "package: $(curl -sIL -o /dev/null -w '%{http_code}' -H 'Accept: application/octet-stream' -A tauri/updater "$url")"
}
probe
log stream --style compact --predicate 'process == "tccd" OR process == "syspolicyd" OR process CONTAINS[c] "qspider" OR eventMessage CONTAINS "AppManagement" OR eventMessage CONTAINS "SystemPolicyAppBundles"' >"$OUT/system.log" 2>/dev/null & LOGPID=$!
sudo fs_usage -w -f filesys qSpider >"$OUT/fs.log" 2>&1 &

# 4. Second start: choose Yes, then restart when asked. Started as a double-click does.
open "$APP";  wait_for 60 ui has 'is now available'; check 'v1 asks again on the next start' $?
old=$(pgrep -if "$APP/Contents/MacOS/" | tr '\n' ' '); t=$SECONDS; ui press Yes
for _ in $(seq 120); do [ "$(version)" = "$EXPECT" ] && break; sleep 0.5; done
[ "$(version)" = "$EXPECT" ]; check "the app is replaced by $EXPECT" $? "after $((SECONDS - t))s, $(ls $APP/Contents/MacOS)"
echo '--- after'; probe; sudo pkill fs_usage; sleep 1
echo '--- file operations'; grep -E 'rename|mkdir|unlink|rmdir|\[ *[0-9]+\]' "$OUT/fs.log" | grep -E 'Applications|tauri_current_app' | cut -c1-230 | head -40
wait_for 20 ui has 'restart the application'; shot restart-prompt; ui press Yes
new=; for _ in $(seq 50); do for p in $(pgrep -if "$APP/Contents/MacOS/"); do [[ " $old " == *" $p "* ]] || new=$p; done; [ -n "$new" ] && break; sleep 0.5; done
[ -n "$new" ]; check 'the new version starts by itself' $? "old: $old new: $new"
sleep 6; shot v2-started; codesign --verify --deep "$APP" 2>&1 | head -2; ls -d /Applications/*pider*

# 5. What the player finds in the new version.
[ -n "$new" ] || { stop_app; open "$APP"; sleep 8; }
wait_for 30 ui has 'Saves game'; check 'the game is still on the shelf' $?; shot v2-shelf
[ "$(ui has 'Полка игр')" = yes ]; check 'the language is still Russian' $?
ui click 'Запустить' 'Run'; wait_for 20 ui has 'Go to room'; check 'the game starts' $?; shot v2-game
ui click 'Go to room'; sleep 1.5; ui click 'Load'; wait_for 10 ui has 'Загрузить'; check 'the v1 save is listed' $?; shot v2-saves
ui click 'Загрузить'; wait_for 10 ui has 'Не удалось загрузить это сохранение'; check 'the old save shows the new message' $?; shot v2-message
[ "$(md5 -q "$DATA/saves/saves/__1")" = "$sum" ]; check 'the save file is unchanged' $?
ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i spider && cp ~/Library/Logs/DiagnosticReports/*pider* "$OUT/"
# 6. The update alone, four more times, always started as a double-click does.
m=$(hdiutil attach -nobrowse "$DMG" | grep -o '/Volumes/.*' | head -1)
for k in 1 2 3 4; do
  stop_app; rm -rf "$APP"; cp -R "$m/qSpider.app" /Applications/; echo "--- repeat $k"; probe; open "$APP"; wait_for 60 ui has 'is now available'; ui press Yes
  for _ in $(seq 60); do [ "$(version)" = "$EXPECT" ] && break; sleep 0.5; done
  [ "$(version)" = "$EXPECT" ]; check "repeat $k: replaced" $? "$(version)"; [ "$(version)" = "$EXPECT" ] || { probe; shot "repeat-$k"; }
done
grep -iE 'AppManagement|SystemPolicyAppBundles' "$OUT/system.log" | tail -10 | cut -c1-300
echo "failed: ${#failed[@]} ${failed[*]}"; [ ${#failed[@]} = 0 ]
