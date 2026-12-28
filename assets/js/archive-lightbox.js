export function wrapArchiveIndex(index, length) {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError("Archive length must be a positive integer");
  }
  const numericIndex = Number.isFinite(Number(index)) ? Math.trunc(Number(index)) : 0;
  return ((numericIndex % length) + length) % length;
}

export function getSwipeDirection(startX, endX, threshold = 48) {
  const distance = Number(endX) - Number(startX);
  const minimum = Math.max(0, Number(threshold) || 0);
  if (Math.abs(distance) < minimum) return null;
  return distance < 0 ? "next" : "previous";
}

export function createArchiveSession(index = 0, restoreFocus = null) {
  return { index, restoreFocus };
}

export function shouldOpenArchiveFromClick(event) {
  return !event?.defaultPrevented;
}

export function getArchiveItem(button, index = 0) {
  const image = button?.querySelector?.("img");
  const webpSource = button?.querySelector?.('source[type="image/webp"]');
  return {
    index,
    src: image?.getAttribute?.("src") || "",
    srcset: webpSource?.getAttribute?.("srcset") || "",
    alt: image?.getAttribute?.("alt") || "GVY 团建回忆",
  };
}

export function getArchiveItems(root) {
  return Array.from(root?.querySelectorAll?.("[data-archive-grid] [data-archive-open]") || []).map(
    (button, index) => ({ ...getArchiveItem(button, index), openerId: button.dataset.archiveOpen }),
  );
}

export function initArchiveLightbox({ root = globalThis.document } = {}) {
  const dialog = root?.querySelector?.("[data-archive-dialog]");
  const dialogImage = dialog?.querySelector?.("[data-archive-dialog-image]");
  const previousButton = dialog?.querySelector?.("[data-archive-prev]");
  const nextButton = dialog?.querySelector?.("[data-archive-next]");
  const closeButton = dialog?.querySelector?.("[data-archive-close]");
  const items = getArchiveItems(root);

  if (!dialog || !dialogImage || items.length === 0) {
    return { cleanup() {} };
  }

  const session = createArchiveSession(0, null);
  const positions = new Map(items.map((item) => [item.openerId, item.index]));
  const openers = Array.from(root.querySelectorAll?.("[data-archive-open]") || []);
  const body = root.body;
  const previousBodyOverflow = body?.style?.overflow || "";
  let swipeStart = null;

  dialogImage.removeAttribute?.("src");
  dialogImage.removeAttribute?.("srcset");
  dialogImage.removeAttribute?.("sizes");

  const onImageLoad = () => {
    dialog.dataset.imageState = "ready";
  };
  const onImageError = () => {
    if (!dialog.open) return;
    // Browsers do not retry src on network failure of a selected srcset candidate.
    if (dialogImage.hasAttribute("srcset")) {
      dialogImage.removeAttribute("srcset");
      dialogImage.removeAttribute("sizes");
      return;
    }
    dialog.dataset.imageState = "error";
  };

  const render = (nextIndex) => {
    session.index = wrapArchiveIndex(nextIndex, items.length);
    const item = items[session.index];
    dialog.dataset.imageState = "loading";
    dialogImage.removeAttribute?.("src");
    dialogImage.removeAttribute?.("srcset");
    dialogImage.removeAttribute?.("sizes");
    dialogImage.alt = item.alt;
    if (item.srcset) {
      dialogImage.srcset = item.srcset;
      dialogImage.sizes = "(max-width: 760px) 100vw, 85vw";
    }
    dialogImage.src = item.src;
  };

  const close = () => {
    swipeStart = null;
    if (dialog.open) dialog.close();
    dialogImage.removeAttribute?.("src");
    dialogImage.removeAttribute?.("srcset");
    dialogImage.removeAttribute?.("sizes");
    delete dialog.dataset.imageState;
    if (body?.style) body.style.overflow = previousBodyOverflow;
    session.restoreFocus?.focus?.({ preventScroll: true });
    session.restoreFocus = null;
  };

  const open = (index, trigger) => {
    session.restoreFocus = trigger || root.activeElement || null;
    render(index);
    if (body?.style) body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    closeButton?.focus?.({ preventScroll: true });
  };

  const showPrevious = () => render(session.index - 1);
  const showNext = () => render(session.index + 1);

  const onOpen = (event) => {
    const trigger = event.currentTarget;
    if (!shouldOpenArchiveFromClick(event)) return;
    const position = positions.get(trigger.dataset.archiveOpen);
    if (position !== undefined) open(position, trigger);
  };
  const onDialogClick = (event) => {
    if (event.target === dialog || event.target.matches(".archive-dialog-shell, figure")) close();
  };
  const onCancel = (event) => {
    event.preventDefault();
    close();
  };
  const onKeyDown = (event) => {
    if (!dialog.open) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showPrevious();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      showNext();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };
  const onTouchStart = (event) => {
    swipeStart = event.touches.length === 1 ? event.touches[0] : null;
  };
  const onTouchCancel = () => { swipeStart = null; };
  const onTouchEnd = (event) => {
    const start = swipeStart;
    swipeStart = null;
    const end = event.changedTouches[0];
    if (!start || event.touches.length || end?.identifier !== start.identifier) return;
    if (Math.abs(end.clientY - start.clientY) >= Math.abs(end.clientX - start.clientX)) return;
    const direction = getSwipeDirection(start.clientX, end.clientX);
    if (direction === "previous") showPrevious();
    if (direction === "next") showNext();
  };

  openers.forEach((button) => button.addEventListener("click", onOpen));
  previousButton?.addEventListener("click", showPrevious);
  nextButton?.addEventListener("click", showNext);
  closeButton?.addEventListener("click", close);
  dialog.addEventListener("click", onDialogClick);
  dialog.addEventListener("cancel", onCancel);
  dialog.addEventListener("touchstart", onTouchStart, { passive: true });
  dialog.addEventListener("touchend", onTouchEnd, { passive: true });
  dialog.addEventListener("touchcancel", onTouchCancel, { passive: true });
  dialogImage.addEventListener("load", onImageLoad);
  dialogImage.addEventListener("error", onImageError);
  root.addEventListener?.("keydown", onKeyDown);

  return {
    open,
    close,
    cleanup() {
      openers.forEach((button) => button.removeEventListener("click", onOpen));
      previousButton?.removeEventListener("click", showPrevious);
      nextButton?.removeEventListener("click", showNext);
      closeButton?.removeEventListener("click", close);
      dialog.removeEventListener("click", onDialogClick);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("touchstart", onTouchStart);
      dialog.removeEventListener("touchend", onTouchEnd);
      dialog.removeEventListener("touchcancel", onTouchCancel);
      dialogImage.removeEventListener("load", onImageLoad);
      dialogImage.removeEventListener("error", onImageError);
      root.removeEventListener?.("keydown", onKeyDown);
      if (dialog.open) close();
    },
  };
}
