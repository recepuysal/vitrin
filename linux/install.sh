#!/bin/bash
# Vitrin'i Linux'a kurar ya da günceller (TV kutusu). Kullanıcı olarak çalıştır: bash linux/install.sh
# İsteğe bağlı: --kiosk  → açılışta otomatik oturum + tam ekran Vitrin (yönetici şifresi ister)
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"
echo "== Vitrin: $DIR =="

# sürüm numarası (uygulama içinde görünür)
cp -f VERSION app/version.txt

# torrent motoru (Rivulet Engine, MIT)
if [ ! -x engine/rivulet-engine ]; then
  echo "Torrent motoru indiriliyor…"
  mkdir -p engine
  curl -fsSL https://github.com/rivulet-kodi/rivulet-engine/releases/latest/download/rivulet-engine_Linux_x86_64.tar.gz | tar xz -C engine
fi

# arka taraf: kullanıcı hizmeti, oturumdan bağımsız çalışır
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/vitrin.service <<EOF
[Unit]
Description=Vitrin arka tarafı
After=network-online.target

[Service]
ExecStart=$(command -v node) $DIR/linux/vitrin-server.js
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable vitrin.service >/dev/null 2>&1
systemctl --user restart vitrin.service
loginctl enable-linger "$USER" 2>/dev/null || true

# Vitrin uygulaması (Electron): depo dışında, güncellemelerde silinmez
EL="$HOME/vitrin-electron/node_modules/electron/dist/electron"
if [ ! -x "$EL" ]; then echo "Vitrin uygulaması (Electron) indiriliyor…"; mkdir -p ~/vitrin-electron; (cd ~/vitrin-electron && npm i electron --no-audit --no-fund >/dev/null); fi

# oturum açılınca tam ekran Vitrin
mkdir -p ~/.config/autostart
cat > ~/.config/autostart/vitrin-tv.desktop <<EOF
[Desktop Entry]
Type=Application
Name=Vitrin TV
Exec=/bin/bash $DIR/linux/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF
chmod +x linux/kiosk.sh linux/vitrin-server.js

if [ "${1:-}" = "--kiosk" ]; then
  echo "Açılışta otomatik oturum açma ayarlanıyor (yönetici şifresi)…"
  sudo tee /etc/lightdm/lightdm.conf.d/50-vitrin-tv.conf >/dev/null <<EOF
[Seat:*]
autologin-user=$USER
autologin-user-timeout=0
autologin-session=xfce
EOF
  # Ubuntu 24.04+: uygulamanın güvenlik kafesine (sandbox) izin
  if [ -d /etc/apparmor.d ]; then
    sudo tee /etc/apparmor.d/vitrin-electron >/dev/null <<EOF
abi <abi/4.0>,
include <tunables/global>
profile vitrin-electron $EL flags=(unconfined) {
  userns,
  include if exists <local/vitrin-electron>
}
EOF
    sudo apparmor_parser -r /etc/apparmor.d/vitrin-electron || true
  fi
  sudo groupadd -f autologin && sudo gpasswd -a "$USER" autologin >/dev/null
  # kumandanın Prime Video tuşu → kulaklık tuşu
  sudo cp -f "$DIR/linux/70-vitrin-kumanda.hwdb" /etc/udev/hwdb.d/ && sudo systemd-hwdb update && sudo udevadm trigger -s input || true
fi
echo "Tamam. Vitrin: http://127.0.0.1:8790"
