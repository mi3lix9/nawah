// The width the panes before the main one take now: the chat list when open, and a Group's rooms or Settings column.
export const besideMain = () =>
  Array.from(document.querySelectorAll('[data-pane="list"], [data-pane="rooms"]')).reduce(
    (sum, el) => sum + el.getBoundingClientRect().width,
    0,
  )
