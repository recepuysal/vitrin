#!/bin/bash
# C40 sessiz mod (root hizmeti: vitrin-sessiz.service). Isı ve fan sesi azalsın:
# - Vitrin uykudaysa (/tmp/vitrin-uyku, linux/app/main.js): işlemci en düşük hızda + ekran kartı en düşük güçte
# - Gece 01:00-08:00: işlemci en düşük hızda (ekran kartı normal, sayfadaki yayınlar takılmasın)
# - mpv ya da ffmpeg (telefona çeviri) çalışıyorsa her zaman normal
CPU=/sys/devices/system/cpu
GPU=$(ls /sys/class/drm/card*/device/power_dpm_force_performance_level 2>/dev/null | head -1)
MIN=$(cat $CPU/cpu0/cpufreq/cpuinfo_min_freq)
MAX=$(cat $CPU/cpu0/cpufreq/cpuinfo_max_freq)
cpu() { for c in $CPU/cpu[0-9]*/cpufreq; do echo "$1" > $c/scaling_governor; echo "$2" > $c/scaling_max_freq; done; }
gpu() { [ -n "$GPU" ] && echo "$1" > "$GPU"; }
normal() { cpu schedutil "$MAX"; gpu auto; }
trap 'normal; exit 0' TERM INT
cur=""
while true; do
  h=$(date +%-H)
  if pgrep -x mpv >/dev/null || pgrep -x ffmpeg >/dev/null; then want=normal
  elif [ -e /tmp/vitrin-uyku ]; then want=uyku
  elif [ "$h" -ge 1 ] && [ "$h" -lt 8 ]; then want=gece
  else want=normal; fi
  if [ "$want" != "$cur" ]; then
    case $want in
      uyku) cpu powersave "$MIN"; gpu low ;;
      gece) cpu powersave "$MIN"; gpu auto ;;
      *) normal ;;
    esac
    logger -t vitrin-sessiz "mod: $want"; cur=$want
  fi
  sleep 10
done
