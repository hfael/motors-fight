#!/usr/bin/env bash
# Installe l'application sur le téléphone branché ou simulé, lance une course et prend des images.
set -eu
app=io.github.hfael.motorsfight.essai
mkdir -p essai
photo() { adb exec-out screencap -p > "essai/$1.png"; }
# Touche un point de l'interface, qui mesure 1280 sur 720 au milieu de l'écran.
tap() { adb shell input tap $(((width - 1280 * height / 720) / 2 + $1 * height / 720)) $(($2 * height / 720)); }

adb install -r android/app/build/outputs/apk/debug/app-debug.apk
# Sans réseau : le jeu doit démarrer quand même.
adb shell svc wifi disable
adb shell svc data disable
# Le message « plein écran » d'Android cacherait le jeu.
adb shell settings put secure immersive_mode_confirmations confirmed
adb logcat -c
adb shell am start -W -n "$app/io.github.hfael.motorsfight.GameActivity"
sleep 25
read -r height width < <(adb shell wm size | tail -1 | grep -o '[0-9]*x[0-9]*' | tr x ' ')
photo menu
tap 640 404
sleep 15
photo choix
tap 960 440
sleep 120
photo course
adb shell input swipe $((width - 150)) $((height - 150)) $((width - 150)) $((height - 150)) 15000
photo conduite
adb shell input keyevent KEYCODE_BACK
sleep 8
photo retour
adb logcat -d > essai/journal.txt
adb shell pidof "$app" > essai/processus.txt
