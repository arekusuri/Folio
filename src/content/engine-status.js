import { FOLIO_ENGINE_ICON_CLASSES, FOLIO_ENGINE_ICON_SVGS } from "./engine-icons.js";
import { isElementVisible } from "./chatgpt-dom.js";
import { installFolioStyles } from "./styles.js";

export function createEngineStatusUi() {
  let iconIndex = 0;
  let iconTimer = null;

  function updateIcon() {
    const icon = document.getElementById("folio-engine-icon");
    if (!icon) return;
    const className = FOLIO_ENGINE_ICON_CLASSES[iconIndex % FOLIO_ENGINE_ICON_CLASSES.length];
    icon.className = `hgi hgi-stroke hgi-rounded ${className}`;
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = FOLIO_ENGINE_ICON_SVGS[className] || "";
    iconIndex = (iconIndex + 1) % FOLIO_ENGINE_ICON_CLASSES.length;
  }

  function place(existingStatus) {
    const status = existingStatus || document.getElementById("folio-engine-status");
    if (!status) return;
    const modernTurns = Array.from(document.querySelectorAll("[data-content-search-turn-key]"))
      .filter(isElementVisible);
    const modernLastTurn = modernTurns[modernTurns.length - 1];
    if (modernLastTurn?.parentElement) {
      if (modernLastTurn.nextSibling !== status) {
        modernLastTurn.parentElement.insertBefore(status, modernLastTurn.nextSibling);
      }
      return;
    }

    const userTurns = Array.from(document.querySelectorAll('section[data-turn="user"]'));
    const lastUserTurn = userTurns[userTurns.length - 1];
    const lastTurn = Array.from(document.querySelectorAll("section[data-turn]")).pop();
    const anchor = lastUserTurn?.closest("[data-turn-id-container]") || lastTurn?.closest("[data-turn-id-container]") || lastUserTurn || lastTurn;
    if (anchor?.parentElement) {
      if (anchor.nextSibling !== status) anchor.parentElement.insertBefore(status, anchor.nextSibling);
      return;
    }
    document.body.appendChild(status);
  }

  function show() {
    installFolioStyles();
    let status = document.getElementById("folio-engine-status");
    if (!status) {
      status = document.createElement("div");
      status.id = "folio-engine-status";
      status.setAttribute("aria-live", "polite");
      status.innerHTML = `<div class="folio-engine-inner"><i id="folio-engine-icon" class="hgi hgi-stroke hgi-rounded ${FOLIO_ENGINE_ICON_CLASSES[iconIndex]}" aria-hidden="true"></i><span>Folio engine...</span></div>`;
    }
    place(status);
    updateIcon();
    if (!iconTimer) iconTimer = setInterval(updateIcon, 2000);
  }

  function remove() {
    document.getElementById("folio-engine-status")?.remove();
    if (iconTimer) clearInterval(iconTimer);
    iconTimer = null;
  }

  return { place, remove, show, updateIcon };
}
