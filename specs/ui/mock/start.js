if (S.at && !Q.get("tab")) S.tab = tabOf(S.at) // an address opens with the list it belongs to
if (S.find && S.at && !layout().two) { S.was = [S.tab, S.at, ""]; S.at = "" } // search in one chat: on one pane the search is the page
if (layout().two && ["emoji", "stickers"].includes(COMP[S.at]?.st)) { S.sheet = "emoji:" + COMP[S.at].st; COMP[S.at].st = "" } // the panel is a popover on two panes
render()
// drawn again once the fonts are there, as if for the first time
document.fonts.ready.then(() => { S.swiped = S.upSeen = S.downDone = 0; S.apvSeen = ""; S.fd.opened = 0; SPOT.clear(); render(); document.documentElement.dataset.ready = 1 })
