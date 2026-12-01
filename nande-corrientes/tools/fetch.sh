#!/bin/bash
# lat -27.53..-27.43, lon -58.87..-58.73 in 0.02 deg tiles
for la in $(seq -27.53 0.02 -27.45); do for lo in $(seq -58.87 0.02 -58.75); do
  la2=$(python3 -c "print(round($la+0.02,3))"); lo2=$(python3 -c "print(round($lo+0.02,3))")
  f=tiles/${la}_${lo}.osm
  [ -s "$f" ] && continue
  code=$(curl -s -m 120 -o "$f" -w '%{http_code}' "https://api.openstreetmap.org/api/0.6/map?bbox=$lo,$la,$lo2,$la2")
  echo "$la $lo $code $(stat -c%s $f)"
  sleep 1
done; done
