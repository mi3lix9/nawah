// Runs in the page, before each step and check: finds what a person would press, and measures what they see.
;(() => {
  const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest("[inert]")
  const plain = (s) =>
    (s ?? "")
      .replace(/[\u2066-\u2069\u200e\u200f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  const without = (e) => {
    const c = e.cloneNode(true)
    c.querySelectorAll("[aria-hidden=true]").forEach((x) => x.remove())
    return c.textContent
  }
  const nameOf = (e) =>
    plain(e.getAttribute("aria-label") ?? e.labels?.[0]?.textContent ?? e.placeholder ?? without(e)) ||
    plain(e.textContent)
  const rect = (e) => {
    const r = e.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  }
  const PRESS =
    "a[href], button, input, textarea, select, [contenteditable=true], [role=button], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=radio], [role=switch], [role=checkbox], [role=option], [role=tab], [role=link]"
  const OVER = "[data-surface], [role=dialog], [role=alertdialog], [role=menu]"
  const top = () => [...document.querySelectorAll(OVER)].filter(seen).at(-1) ?? null
  const all = (sel, root = document) => [...root.querySelectorAll(sel)].filter(seen)

  /** The first control with this name: whole first, then its start, then its end; in what is on top, then the panes from the last one. */
  const find = (labels) => {
    const over = top()
    const panes = ["side", "main", "list"].flatMap((id) => all(`[data-pane=${id}]`))
    const roots = over ? [over, document] : [...panes, document]
    const fits = [
      (e, want) => nameOf(e) === want,
      (e, want) => nameOf(e).startsWith(want) || plain(e.textContent).startsWith(want),
      (e, want) => plain(e.textContent).endsWith(want),
    ]
    for (const fit of fits)
      for (const root of roots) {
        const controls = all(PRESS, root).filter((e) => !e.matches("[aria-hidden=true]"))
        for (const label of labels) {
          const got = controls.find((e) => fit(e, plain(label)))
          if (got) return got
        }
      }
    return null
  }
  /** Where a press lands on it, once it is in view; null while something is over it. */
  const spot = (e) => (e ? (landing(e, "nearest") ?? landing(e, "center")) : null)
  const landing = (e, block) => {
    e.scrollIntoView({ block, inline: "nearest" })
    const r = e.getBoundingClientRect()
    for (const [fx, fy] of [
      [0.5, 0.5],
      [0.25, 0.5],
      [0.5, 0.25],
      [0.75, 0.75],
      [0.1, 0.5],
    ]) {
      const x = r.x + r.width * fx
      const y = r.y + r.height * fy
      const hit = document.elementFromPoint(x, y)
      if (hit && (e.contains(hit) || [...(e.labels ?? [])].some((l) => l.contains(hit)))) return { x, y }
    }
    return null
  }
  const describe = (e) => (!e || e === document.body ? "" : nameOf(e).slice(0, 60) || e.tagName.toLowerCase())

  /** How far a press still reaches `e`, from its middle outwards (its padding, its ::after, its label). */
  const reach = (e) => {
    const mine = (x, y) => {
      const hit = document.elementFromPoint(x, y)
      return hit !== null && (e.contains(hit) || [...(e.labels ?? [])].some((l) => l.contains(hit)))
    }
    const from = (p) => {
      const go = (dx, dy) => {
        let n = 0
        while (n < 44 && mine(p.x + dx * (n + 1), p.y + dy * (n + 1))) n++
        return n
      }
      return { w: go(-1, 0) + go(1, 0) + 1, h: go(0, -1) + go(0, 1) + 1 }
    }
    // Under a bar or at the edge of the window it is cut short; in the middle it is itself.
    const all = ["nearest", "center"]
      .map((block) => landing(e, block))
      .filter(Boolean)
      .map(from)
    return all.length === 0 ? null : { w: Math.max(...all.map((x) => x.w)), h: Math.max(...all.map((x) => x.h)) }
  }
  // A <button> among words is `inline-block` to the browser, whatever its class says.
  const inSentence = (e) =>
    /^inline(-block)?$/.test(getComputedStyle(e).display) &&
    [...(e.parentElement?.childNodes ?? [])].some((n) => n.nodeType === 3 && n.data.trim().length > 1)
  const small = () => {
    const at = [...document.querySelectorAll("*")].filter((e) => e.scrollTop !== 0 || e.scrollLeft !== 0)
    const was = at.map((e) => [e, e.scrollLeft, e.scrollTop])
    const out = tooSmall()
    for (const [e, x, y] of was) e.scrollTo(x, y)
    return out
  }
  const tooSmall = () =>
    all(PRESS, top() ?? document).flatMap((e) => {
      if (e.matches("[aria-hidden=true]")) return []
      const r = e.getBoundingClientRect()
      if (r.width <= 2 || r.height <= 2 || (r.width >= 43.5 && r.height >= 43.5) || inSentence(e)) return []
      if (e.disabled && e.type === "file") return []
      const got = reach(e)
      if (!got || (got.w >= 43 && got.h >= 43)) return []
      return [
        `${describe(e)} ${Math.round(Math.max(r.width, got.w > 43 ? 44 : got.w))}x${Math.round(Math.max(r.height, got.h > 43 ? 44 : got.h))}`,
      ]
    })

  const sideways = () => {
    const out = []
    const doc = document.scrollingElement
    if (doc.scrollWidth > innerWidth + 1) out.push(`page ${doc.scrollWidth}`)
    for (const e of document.querySelectorAll("*")) {
      if (e.scrollWidth <= e.clientWidth + 1 || e.clientWidth === 0) continue
      const s = getComputedStyle(e)
      if (
        /auto|scroll/.test(s.overflowX) &&
        /auto|scroll/.test(s.overflowY) &&
        e.scrollHeight > e.clientHeight + 1 &&
        seen(e)
      )
        out.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} ${e.scrollWidth}>${e.clientWidth}`)
    }
    return out
  }

  /** Text that its box, or the window, cuts off with no "…" and no way to scroll to it. */
  const cut = () => {
    const out = new Set()
    const walk = document.createTreeWalker(top() ?? document.body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement
      if (
        !n.data.trim() ||
        !e ||
        /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(e.tagName) ||
        !seen(e) ||
        e.closest("[aria-hidden=true], .sr-only")
      )
        continue
      const range = document.createRange()
      range.selectNodeContents(n)
      const r = range.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      let x = true
      let y = true
      for (let a = e; a && (x || y); a = a.parentElement) {
        const s = getComputedStyle(a)
        const b = a.getBoundingClientRect()
        if (s.position === "absolute" && b.width <= 1) x = y = false
        if (s.webkitLineClamp !== "none" || s.textOverflow === "ellipsis") x = y = false
        if (/auto|scroll/.test(s.overflowX)) x = false
        if (/auto|scroll/.test(s.overflowY)) y = false
        const by = Math.max(
          x && s.overflowX !== "visible" ? Math.max(b.left - r.left, r.right - b.right) : 0,
          y && s.overflowY !== "visible" ? Math.max(b.top - r.top, r.bottom - b.bottom) - 3 : 0,
        )
        if (by > 2) {
          out.add(`"${plain(n.data).slice(0, 50)}" by ${Math.round(by)}`)
          break
        }
        if (s.position === "fixed") break
      }
      if (x && (r.right > innerWidth + 2 || r.left < -2)) out.add(`"${plain(n.data).slice(0, 50)}" past the window`)
    }
    return [...out]
  }

  const axe = async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      resultTypes: ["violations"],
    })
    return violations
      .filter((v) => /serious|critical/.test(v.impact))
      .flatMap((v) =>
        v.nodes
          .slice(0, 4)
          .map((n) => `${v.id}: ${n.html.slice(0, 140)} ${n.any[0]?.data?.contrastRatio ?? ""}`.trim()),
      )
  }
  /** Where things stand, two frames from now. */
  const frame = () =>
    new Promise((done) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const running = document
            .getAnimations()
            .some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity)
          const boxes = [
            ...document.querySelectorAll("[data-pane], [data-surface], [role=dialog], h1, h2, [data-surface] button"),
          ].map(rect)
          const loading = all("[aria-busy=true], .animate-pulse, [role=status]").some(
            (e) => e.matches("[aria-busy=true], .animate-pulse") || e.textContent.includes("…"),
          )
          done({ now: running + JSON.stringify(boxes) + document.body.innerText.length, loading })
        }),
      ),
    )
  const first = (css) => {
    const at = css.endsWith(" :last") ? -1 : 0
    const sel = css.replace(/ :last$/, "")
    return (top() && all(sel, top()).at(at)) ?? all(sel).at(at)
  }
  /** Is the focus on something that was pressed, or in it? By name when it has been drawn again since. */
  const pressed = []
  const back = () => {
    const on = document.activeElement
    if (on === document.body) return "nowhere"
    // A right click is on a bubble; the message around it takes the keyboard.
    const home = (e) => e.contains(on) || e.closest("[data-stop]") === on || nameOf(e) === nameOf(on)
    return pressed.some(home) ? null : describe(on)
  }
  const message = (words) => {
    const row = all("[data-message-id]").findLast((e) => plain(e.textContent).includes(words))
    return row?.querySelector("[data-bubble]") ?? row
  }
  window.qa = {
    message,
    pressed,
    back,
    seen,
    all,
    first,
    find,
    spot,
    top,
    describe,
    nameOf,
    rect,
    small,
    sideways,
    cut,
    axe,
    list: () => all(PRESS, top() ?? document).map(nameOf),
    frame,
  }
})()
