export function installNextOSModalScrollLock(doc = document) {
  const mainScroller = doc?.querySelector?.(".os-main-content");
  const body = doc?.body;
  const html = doc?.documentElement;
  const Observer = doc?.defaultView?.MutationObserver || globalThis.MutationObserver;

  if (!mainScroller || !body || !html || !Observer) return () => {};

  const sync = () => {
    const hasOpenModal = Boolean(doc.querySelector(".os-modal-overlay"));
    mainScroller.classList.toggle("os-main-content--modal-locked", hasOpenModal);
    html.classList.toggle("os-modal-open", hasOpenModal);
  };

  const observer = new Observer(sync);
  observer.observe(body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "data-state"],
  });
  sync();

  return () => {
    observer.disconnect();
    mainScroller.classList.remove("os-main-content--modal-locked");
    html.classList.remove("os-modal-open");
  };
}
