Solo show
Type an artist's name and walk through a gallery devoted to them.

Run: open index.html in a browser, or serve this folder (python3 -m http.server) and visit it.
There is no build step, no server code and no API key.

Pictures come from Wikidata / Wikimedia Commons, the Art Institute of Chicago,
the Cleveland Museum of Art and the Met. Only freely licensed work is available,
so most living and recent artists have little or nothing to show.

The words about each artist are the opening of their English Wikipedia article (CC BY-SA).

Moving: scroll, swipe or arrow keys. Click a picture to frame it; click again to go
up close (scroll or pinch for more, drag to look around). Esc steps back.
L switches the lights, F goes full screen.

Collections is a room of your saved shows, each hung as its first picture; put another
picture first in Arrange to change it. Saved shows live in this browser (IndexedDB) as a full copy of the works and their
order, so reopening one never searches again. The picture files themselves still load
from the museums. "Back up saved shows" downloads a file you can restore anywhere.

index.html, style.css   the page
sources.js              finding artists and works
store.js                saved shows
app.js                  the walk, the framed view, arranging
