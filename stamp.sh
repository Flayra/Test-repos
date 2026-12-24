#!/bin/sh
# Run before committing a change to any .js or .css file. It marks each file's address in index.html with its
# contents, so a browser can never pair a new page with an old script it had kept.
cd "$(dirname "$0")" || exit 1
for f in style.css sources.js store.js sync.js app.js; do
  v=$(git hash-object "$f" | cut -c1-10)
  sed -i.bak -E "s#\"$f(\?v=[0-9a-f]+)?\"#\"$f?v=$v\"#" index.html
done
rm -f index.html.bak
