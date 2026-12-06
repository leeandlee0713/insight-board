// Native dialog handles focus containment and Escape; only the image canvas captures touch.
export function initLightbox() {
  const dialog = document.querySelector("#supply-lightbox");
  if (!dialog) return;
  const viewport = dialog.querySelector(".lightbox-viewport"),
    image = viewport.querySelector("img"),
    output = dialog.querySelector("output");
  let opener,
    zoom = 1,
    baseWidth = 1,
    previousOverflow = "",
    pan,
    gesture;
  const pointers = new Map();
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const center = () => {
    const [a, b] = [...pointers.values()];
    const r = viewport.getBoundingClientRect();
    return { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
  };
  function setZoom(
    value,
    anchor = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 },
  ) {
    const next = Math.min(6, Math.max(1, value)),
      ratio = next / zoom;
    const left = (viewport.scrollLeft + anchor.x) * ratio - anchor.x,
      top = (viewport.scrollTop + anchor.y) * ratio - anchor.y;
    zoom = next;
    image.style.width = `${baseWidth * zoom}px`;
    output.value = `${Math.round(zoom * 100)}%`;
    viewport.scrollLeft = left;
    viewport.scrollTop = top;
  }
  function fit() {
    baseWidth = Math.min(
      viewport.clientWidth,
      viewport.clientHeight *
        (image.naturalWidth / image.naturalHeight || 16 / 9),
    );
    zoom = 1;
    image.style.width = `${baseWidth}px`;
    output.value = "100%";
    viewport.scrollTo(0, 0);
  }
  function close() {
    dialog.close();
  }
  dialog.addEventListener("close", () => {
    document.body.style.overflow = previousOverflow;
    pointers.clear();
    pan = gesture = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  document.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (button?.hasAttribute("data-open-lightbox")) {
      opener = button;
      previousOverflow = document.body.style.overflow;
      dialog.showModal();
      document.body.style.overflow = "hidden";
      fit();
    }
    if (button?.hasAttribute("data-close-lightbox")) close();
    if (button?.dataset.zoom === "fit") fit();
    if (button?.dataset.zoom === "in") setZoom(zoom * 1.5);
    if (button?.dataset.zoom === "out") setZoom(zoom / 1.5);
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setZoom(zoom * 1.5);
    }
    if (e.key === "-") {
      e.preventDefault();
      setZoom(zoom / 1.5);
    }
    if (e.key === "0") {
      e.preventDefault();
      fit();
    }
  });
  viewport.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewport.setPointerCapture(e.pointerId);
    pan = {
      x: e.clientX,
      y: e.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    if (pointers.size === 2) gesture = { distance: distance(), zoom };
  });
  viewport.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && gesture)
      setZoom(
        (gesture.zoom * distance()) / Math.max(gesture.distance, 1),
        center(),
      );
    else if (pointers.size === 1 && pan) {
      viewport.scrollLeft = pan.left + pan.x - e.clientX;
      viewport.scrollTop = pan.top + pan.y - e.clientY;
    }
  });
  function release(e) {
    pointers.delete(e.pointerId);
    gesture = null;
    const remaining = [...pointers.values()][0];
    pan = remaining
      ? { ...remaining, left: viewport.scrollLeft, top: viewport.scrollTop }
      : null;
  }
  viewport.addEventListener("pointerup", release);
  viewport.addEventListener("pointercancel", release);
  window.addEventListener("resize", () => {
    if (dialog.open) fit();
  });
  image.addEventListener("load", () => {
    if (dialog.open) fit();
  });
  document.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.("[data-supply-image]"))
        e.target.closest(".supply-figure").hidden = true;
      if (e.target === image && dialog.open) close();
    },
    true,
  );
}
