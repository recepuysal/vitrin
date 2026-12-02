#!/bin/bash
# Vitrin TV kutusu: oturum açılınca tam ekran Vitrin. Xfce'nin otomatik başlatılanlarından çağrılır.
# Ekran kararmaz, Vitrin kapanırsa (ya da çökerse) yeniden açılır.
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROFILE="$HOME/snap/chromium/common/vitrin-tv"   # snap Chromium yalnızca buraya yazabilir
# arayüz büyütme (TV uzaktan izlenir): ~/.config/vitrin-tv-scale, varsayılan 1.5
SCALE=$(cat "$HOME/.config/vitrin-tv-scale" 2>/dev/null || echo 1.5)

# ekran koruyucu ve güç yönetimi kapalı
xset s off -dpms s noblank 2>/dev/null
xfconf-query -c xfce4-power-manager -p /xfce4-power-manager/dpms-enabled -n -t bool -s false 2>/dev/null
xfconf-query -c xfce4-power-manager -p /xfce4-power-manager/blank-on-ac -n -t int -s 0 2>/dev/null
xfconf-query -c xfce4-screensaver -p /saver/enabled -n -t bool -s false 2>/dev/null

# arka taraf mpv'yi bu ekranda açsın
systemctl --user import-environment DISPLAY XAUTHORITY
systemctl --user restart vitrin.service
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:8790/ && break; sleep 0.25; done

mkdir -p "$PROFILE"
# önceki kapanış "çöktü" sayılmasın (geri yükle balonu çıkmasın)
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"Crashed"/"exit_type":"Normal"/' "$PROFILE/Default/Preferences" 2>/dev/null

# bekçi: Chromium GPU çizimini kaybederse (TV kapanıp açılınca olabiliyor) işlemci %100'e çıkar, ısınır;
# dakikada bir bakar, öyleyse tarayıcıyı kapatır (aşağıdaki döngü yeniden açar)
NODE=$(command -v node)
( while sleep 60; do
    if [ -n "$NODE" ] && ! "$NODE" --experimental-websocket "$DIR/linux/gpucheck.js" 2>/dev/null; then
      pkill -f -- "--user-data-dir=$PROFILE" -o 2>/dev/null
    fi
  done ) &

while true; do
  /snap/bin/chromium --kiosk --app=http://127.0.0.1:8790/ --force-device-scale-factor="$SCALE" --user-data-dir="$PROFILE" \
    --no-first-run --noerrdialogs --disable-infobars --disable-session-crashed-bubble --disable-translate \
    --autoplay-policy=no-user-gesture-required --lang=tr-TR --password-store=basic --remote-debugging-port=9222 \
    --enable-features=VaapiVideoDecoder,VaapiVideoDecodeLinuxGL --ignore-gpu-blocklist --enable-gpu-rasterization --enable-zero-copy >/dev/null 2>&1
  sleep 2
done
