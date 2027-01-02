/** Unsaved changes on a site page: the editor marks itself with data-unsaved while it has any. */

export const hasUnsaved = () => !!document.querySelector("[data-unsaved='true']");

/** For a link away from the page: asks first, and stays put on "Cancel". In-app links don't trigger the browser's own warning. */
export function guardLeave(e: { preventDefault: () => void }) {
  if (hasUnsaved() && !window.confirm("You have unsaved changes. Leave without saving them?")) e.preventDefault();
}
