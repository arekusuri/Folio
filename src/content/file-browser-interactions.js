import { createBrowserGeometryLimits } from "./geometry.js";

export function installFloatingDrag(element, handle, onDragEnd) {
  let drag = null;
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest?.(
      "button, a, input, textarea, select, [contenteditable=\"true\"]"
    )) return;
    const rect = element.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
      rect,
      moved: false
    };
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
  });

  handle.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3) {
      drag.moved = true;
      handle.closest(".folio-browser-toolbar")?.setAttribute("data-dragging", "true");
      element.style.left = `${drag.rect.left}px`;
      element.style.top = `${drag.rect.top}px`;
      element.style.right = "auto";
      element.style.bottom = "auto";
      element.style.width = `${drag.rect.width}px`;
      element.style.height = `${drag.rect.height}px`;
      element.style.transform = "none";
    }
    if (!drag.moved) return;
    event.preventDefault();
    const maxLeft = Math.max(8, window.innerWidth - element.offsetWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - element.offsetHeight - 8);
    const left = Math.min(Math.max(8, event.clientX - drag.offsetX), maxLeft);
    const top = Math.min(Math.max(8, event.clientY - drag.offsetY), maxTop);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  });

  const finishDrag = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const moved = drag.moved;
    drag = null;
    handle.closest(".folio-browser-toolbar")?.removeAttribute("data-dragging");
    if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    if (moved) onDragEnd?.(element);
  };
  handle.addEventListener("pointerup", finishDrag);
  handle.addEventListener("pointercancel", finishDrag);
}

export function installFloatingResize(element, handle, onResizeEnd) {
  let resize = null;
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const rect = element.getBoundingClientRect();
    const limits = createBrowserGeometryLimits(
      Math.max(1, document.documentElement.clientWidth || window.innerWidth || 0),
      Math.max(1, document.documentElement.clientHeight || window.innerHeight || 0)
    );
    resize = {
      pointerId: event.pointerId,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      limits
    };
    element.style.left = `${rect.left}px`;
    element.style.top = `${rect.top}px`;
    element.style.right = "auto";
    element.style.bottom = "auto";
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
    element.style.transform = "none";
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture?.(event.pointerId);
  });

  handle.addEventListener("pointermove", (event) => {
    if (!resize || event.pointerId !== resize.pointerId) return;
    if (!resize.moved && Math.hypot(event.clientX - resize.startX, event.clientY - resize.startY) > 2) {
      resize.moved = true;
    }
    if (!resize.moved) return;
    event.preventDefault();
    const width = Math.min(
      resize.limits.maxWidth,
      Math.max(resize.limits.minWidth, event.clientX - resize.left)
    );
    const height = Math.min(
      resize.limits.maxHeight,
      Math.max(resize.limits.minHeight, event.clientY - resize.top)
    );
    element.style.width = `${Math.round(width)}px`;
    element.style.height = `${Math.round(height)}px`;
  });

  const finishResize = (event) => {
    if (!resize || event.pointerId !== resize.pointerId) return;
    const moved = resize.moved;
    resize = null;
    if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    if (moved) onResizeEnd?.(element);
  };
  handle.addEventListener("pointerup", finishResize);
  handle.addEventListener("pointercancel", finishResize);
}
