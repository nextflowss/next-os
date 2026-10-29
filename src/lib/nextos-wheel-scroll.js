function isElement(value) {
  return Boolean(value && value.nodeType === 1);
}

function overflowAllowsVerticalScroll(element) {
  if (!isElement(element)) return false;
  const style = window.getComputedStyle(element);
  return ["auto", "scroll", "overlay"].includes(style.overflowY);
}

export function canScrollVertically(element, deltaY = 0) {
  if (!isElement(element) || !overflowAllowsVerticalScroll(element)) return false;
  const maxScrollTop = Math.max(0, element.scrollHeight - element.clientHeight);
  if (maxScrollTop <= 1) return false;
  if (deltaY > 0) return element.scrollTop < maxScrollTop - 1;
  if (deltaY < 0) return element.scrollTop > 1;
  return true;
}

export function verticalScrollCandidates(target, boundary) {
  const candidates = [];
  let node = isElement(target) ? target : target?.parentElement;

  while (node) {
    if (overflowAllowsVerticalScroll(node) && node.scrollHeight > node.clientHeight + 1) {
      candidates.push(node);
    }
    if (node === boundary) break;
    node = node.parentElement;
  }

  if (boundary && !candidates.includes(boundary)
    && overflowAllowsVerticalScroll(boundary)
    && boundary.scrollHeight > boundary.clientHeight + 1) {
    candidates.push(boundary);
  }

  return candidates;
}

export function forceWheelScrollElement(element, deltaY = 0) {
  if (!isElement(element)) return false;
  const numericDelta = Number(deltaY || 0);
  if (!Number.isFinite(numericDelta) || Math.abs(numericDelta) < 0.5) return false;

  const maxScrollTop = Math.max(0, element.scrollHeight - element.clientHeight);
  if (maxScrollTop <= 1) return false;

  const current = Number(element.scrollTop || 0);
  const next = Math.max(0, Math.min(maxScrollTop, current + numericDelta));
  if (Math.abs(next - current) < 0.5) return false;

  element.scrollTop = next;
  return true;
}

export function installNextOSWheelScrollFallback(root, mainScroller) {
  if (!root || !mainScroller || typeof window === "undefined") return () => {};

  const onWheelCapture = (event) => {
    if (!event || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const deltaY = Number(event.deltaY || 0);
    if (!Number.isFinite(deltaY) || Math.abs(deltaY) < 0.5) return;

    const target = isElement(event.target) ? event.target : null;
    if (target?.closest?.("[data-no-wheel-scroll]")) return;

    const candidates = verticalScrollCandidates(target, root);
    if (!candidates.includes(mainScroller)
      && overflowAllowsVerticalScroll(mainScroller)
      && mainScroller.scrollHeight > mainScroller.clientHeight + 1) {
      candidates.push(mainScroller);
    }

    const before = candidates.map((element) => ({
      element,
      scrollTop: element.scrollTop,
    }));

    window.requestAnimationFrame(() => {
      const browserAlreadyScrolled = before.some(({ element, scrollTop }) => Math.abs(element.scrollTop - scrollTop) > 0.5);
      if (browserAlreadyScrolled) return;

      const destination = candidates.find((element) => canScrollVertically(element, deltaY));
      if (!destination) return;

      destination.scrollBy({
        top: deltaY,
        left: 0,
        behavior: "auto",
      });
    });
  };

  root.addEventListener("wheel", onWheelCapture, { capture: true, passive: true });
  return () => root.removeEventListener("wheel", onWheelCapture, { capture: true });
}
