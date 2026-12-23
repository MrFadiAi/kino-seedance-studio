/**
 * Runs synchronously right before React hydrates the document.
 *
 * Strips DOM attributes injected before hydration by common Chrome extensions
 * (e.g. `bis_skin_checked`, `bis_register`, `__processed_*` from Urban VPN /
 * Bitdefender) so they don't trigger React hydration mismatch errors on
 * elements like Next's internal `<div hidden>` or initial shell markup.
 */
if (typeof document !== "undefined") {
  try {
    const cleanElement = (el: Element) => {
      if (el.hasAttribute("bis_skin_checked")) el.removeAttribute("bis_skin_checked");
      if (el.hasAttribute("bis_register")) el.removeAttribute("bis_register");
      for (const name of el.getAttributeNames()) {
        if (name.startsWith("__processed_")) el.removeAttribute(name);
      }
    };

    const stripAll = () => {
      if (document.documentElement) cleanElement(document.documentElement);
      if (document.body) cleanElement(document.body);
      for (const el of document.querySelectorAll("[bis_skin_checked],[bis_register]")) {
        cleanElement(el);
      }
    };

    stripAll();

    // Guard the brief window while React's concurrent hydration finishes in
    // case an extension stamps attributes between bootstrap and commit.
    let stripped = 0;
    const MAX_STRIPS = 500;
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "attributes" && r.target instanceof Element && r.attributeName) {
          if (r.target.hasAttribute(r.attributeName)) {
            r.target.removeAttribute(r.attributeName);
            if (++stripped >= MAX_STRIPS) {
              observer.disconnect();
              return;
            }
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ["bis_skin_checked", "bis_register"],
    });
    window.setTimeout(() => observer.disconnect(), 2000);
  } catch {
    // Never block app hydration if cleanup fails.
  }
}
