Solo show
Type an artist's name and walk through a gallery devoted to them.

Run: open index.html in a browser, or serve this folder (python3 -m http.server) and visit it.
There is no build step, no server code and no API key.

Pictures come from Wikidata / Wikimedia Commons, the Art Institute of Chicago,
the Cleveland Museum of Art and the Met. Only freely licensed work is available,
so most living and recent artists have little or nothing to show.

The label beside each picture gives the title, artist, date and, when the source has it, the medium.

The words about each artist are the opening of their English Wikipedia article (CC BY-SA).

Moving: swipe, scroll, the arrows or arrow keys, one picture at a time. Click a picture to walk up to it (scroll or
pinch to go closer or further back, drag to look around). Esc walks away.
Up close, H hearts a picture. L switches the lights, F goes full screen.

Collections is a room of your saved shows, each hung as its cover: the first picture,
or the one you mark with the hanging-frame icon up close. Hearted pictures gather in a show called
Favorites. A saved show is a full copy of the works, their
order and the wall text, so reopening one never searches again. The picture files
themselves still load from the museums.

Shows are kept in the browser (IndexedDB) and, once you connect GitHub in the Collections
room, copied to the "collections" branch of this repo, one file per show. This repo is
public, so those are too. The key is a fine-grained token limited to this repo and is kept
only in the browser. "Download a copy", behind the line at
the foot of the Collections room, saves them all as one file.

index.html, style.css   the page
sources.js              finding artists and works
store.js                saved shows in the browser
sync.js                 copying them to GitHub
app.js                  the walk, the framed view, arranging
stamp.sh                run before committing a changed script or style, so browsers
                        never mix old and new files

In front of one picture there is only the picture. Tap for its marks, tap twice to come closer or step back, swipe
for the next, swipe down or tap the wall to walk away.
