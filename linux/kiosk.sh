#!/bin/bash
# Vitrin TV kutusu: oturum açılınca tam ekran Vitrin. Xfce'nin otomatik başlatılanlarından çağrılır.
# Ekran kararmaz, Vitrin kapanırsa (ya da çökerse) yeniden açılır.
DIR="$(cd "$(dirname "$0")/.." && pwd)"

# ekran koruyucu ve güç yönetimi kapalı
xset s off -dpms s noblank 2>/dev/null
xfconf-query -c xfce4-power-manager -p /xfce4-power-manager/dpms-enabled -n -t bool -s false 2>/dev/null
xfconf-query -c xfce4-power-manager -p /xfce4-power-manager/blank-on-ac -n -t int -s 0 2>/dev/null
xfconf-query -c xfce4-screensaver -p /saver/enabled -n -t bool -s false 2>/dev/null
xfconf-query -c xfce4-panel -p /plugins/plugin-8/show-notifications -n -t bool -s false 2>/dev/null   # ses bildirimi TV kenarında kesiliyor; Vitrin kendi çubuğunu gösterir

# arka taraf mpv'yi bu ekranda açsın
systemctl --user import-environment DISPLAY XAUTHORITY
systemctl --user restart vitrin.service
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:8790/ && break; sleep 0.25; done

# Vitrin uygulaması (Electron, linux/app). Electron depo dışında durur: güncellemeler onu silmez.
EL="$HOME/vitrin-electron/node_modules/electron/dist/electron"
if [ ! -x "$EL" ]; then mkdir -p "$HOME/vitrin-electron" && (cd "$HOME/vitrin-electron" && npm i electron --no-audit --no-fund >/dev/null 2>&1); fi

# fare imleci kıpırdamayınca gizlensin (TV)
pkill -f "[h]idecursor.py" 2>/dev/null
python3 "$DIR/linux/hidecursor.py" >/dev/null 2>&1 &

# odak bekçisi: Vitrin dışında bir pencere (dosya yöneticisi vb.) öne çıkarsa kapatıp Vitrin'e döner (kumanda takılmasın)
pkill -f "[f]ocusguard.py" 2>/dev/null
python3 "$DIR/linux/focusguard.py" >/dev/null 2>&1 &

# GPU bekçisi ve tarayıcı bayrakları uygulamanın içinde (linux/app/main.js); kapanır ya da çökerse yeniden açılır
while true; do
  "$EL" "$DIR/linux/app" >/dev/null 2>&1
  sleep 2
done
