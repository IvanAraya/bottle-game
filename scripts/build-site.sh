#!/usr/bin/env bash
# Genera el sitio publicable. Uso: build-site.sh <destino> <versión>
#
# El código y los estilos van en una carpeta propia de cada versión. Así el navegador nunca puede
# combinar la página nueva con archivos anteriores que aún tenga en memoria.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$1 dir="v-$2"
mkdir -p "$out/$dir"
cp -r js styles.css "$out/$dir/"
cp -r icons manifest.webmanifest "$out/"
sed -e "s#href=\"styles.css\"#href=\"$dir/styles.css\"#" -e "s#src=\"js/app.js\"#src=\"$dir/js/app.js\"#" index.html > "$out/index.html"
sed -e "s#^const VERSION = .*#const VERSION = '$dir/';#" sw.js > "$out/sw.js"
grep -q "src=\"$dir/js/app.js\"" "$out/index.html"
grep -q "href=\"$dir/styles.css\"" "$out/index.html"
grep -q "^const VERSION = '$dir/'" "$out/sw.js"
