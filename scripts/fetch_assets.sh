#!/usr/bin/env bash
# Downloads free (CC0) 3D models into assets/: Kenney Car Kit and Kenney Nature Kit.
# Each kit is only downloaded once; delete its folder to refresh it.
set -uo pipefail

fetch_kit() {   # $1 = folder, $2 = opengameart page, $3 = kenney.nl page
  local dir="assets/$1"
  if [ -f "$dir/index.json" ]; then echo "$1: already present"; return 0; fi
  local url=""
  for page in "$2" "$3"; do
    url=$(curl -sSfL "$page" | grep -oE 'https?://[^"'"'"' ]+\.zip' | grep -i kenney | head -1)
    [ -z "$url" ] && url=$(curl -sSfL "$page" | grep -oE '/sites/default/files/[^"'"'"' ]+\.zip' | head -1 | sed 's#^#https://opengameart.org#')
    [ -n "$url" ] && break
  done
  if [ -z "$url" ]; then echo "::warning::$1: no download link found"; return 0; fi
  echo "$1: downloading $url"
  rm -rf tmpkit && mkdir tmpkit
  curl -sSfL "$url" -o tmpkit/kit.zip && unzip -q tmpkit/kit.zip -d tmpkit || { echo "::warning::$1: download failed"; return 0; }
  # prefer the glTF binary models folder
  local first
  first=$(find tmpkit -iname '*.glb' | head -1)
  [ -z "$first" ] && first=$(find tmpkit -iname '*.gltf' | head -1)
  if [ -z "$first" ]; then echo "::warning::$1: no glTF models in zip"; return 0; fi
  local src; src=$(dirname "$first")
  mkdir -p "$dir"
  cp -r "$src"/. "$dir"/
  (cd "$dir" && ls -1 *.glb *.gltf 2>/dev/null | python3 -c 'import json,sys; print(json.dumps(sorted(l.strip() for l in sys.stdin if l.strip())))' > index.json)
  find tmpkit -iname 'License*.txt' -exec cp {} "$dir/LICENSE.txt" \; -quit
  echo "$1: $(python3 -c "import json;print(len(json.load(open('$dir/index.json'))))" ) models"
  rm -rf tmpkit
}

fetch_kit cars   https://opengameart.org/content/car-kit    https://kenney.nl/assets/car-kit
fetch_kit nature https://opengameart.org/content/nature-kit https://kenney.nl/assets/nature-kit
du -sh assets/* 2>/dev/null || true
