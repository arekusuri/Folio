import { findComposerInsertionPoint } from "./chatgpt-dom.js";

export function createFileBrowserSurfaces({
  buildFolderBrowser,
  onTechnicalExpanderContentClick,
  openFolderBrowserPath,
  showWorkspaceSetup,
  applyBrowserPanelGeometry,
  resolveWorkspaceStatus,
  onOpenTechnicalExpander,
  onCloseTechnicalExpander,
  collapseTechnicalTurn
}) {
  let standaloneHost = null;
  let activeMinimizedExpander = null;
  let pendingStandaloneOpen = false;
  let pendingExpander = null;

  function getStandalonePanel() {
    return standaloneHost?.querySelector(".folio-technical-panel") || null;
  }

  function ensureComposerBrowserButton() {
    document.getElementById("folio-header-browser-button")?.remove();
    let button = document.getElementById("folio-composer-browser-button");
    if (!button) {
      button = document.createElement("button");
      button.id = "folio-composer-browser-button";
      button.type = "button";
      button.className = "folio-browser-fab folio-browser-fab--composer";
      button.setAttribute("aria-label", "Open Folio files");
      button.title = "Open Folio files";
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z"/></svg>`;
      button.addEventListener("click", () => {
        handleComposerBrowserButtonClick().catch((error) => {
          console.error("[Folio] Could not open file browser", error);
        });
      });
    }

    const insertionPoint = findComposerInsertionPoint();
    if (insertionPoint?.anchor?.parentElement) {
      if (!button.isConnected || button.previousElementSibling !== insertionPoint.anchor) {
        insertionPoint.anchor.insertAdjacentElement("afterend", button);
      }
      button.classList.add("folio-browser-fab--composer");
    } else {
      if (!button.isConnected) document.body.appendChild(button);
      button.classList.remove("folio-browser-fab--composer");
    }
    button.hidden = false;
    return button;
  }

  function renderWorkspaceSetupPrompt(status) {
    if (!standaloneHost) return;
    if (status.status === "permission") {
      showWorkspaceSetup(standaloneHost, {
        title: "Folder permission required",
        description: `${status.workspace?.name || "The selected workspace"} needs read access before it can be browsed.`,
        action: "Grant folder access",
        mode: "reauthorize"
      });
      return;
    }
    showWorkspaceSetup(standaloneHost, {
      title: "No folder selected",
      description: status.status === "missing"
        ? "This chat does not have a working folder yet."
        : "Choose a local workspace to browse files directly from Chrome.",
      action: "Choose workspace folder",
      mode: "select"
    });
  }

  async function openStandaloneBrowser(resolvedStatus = null) {
    if (!standaloneHost) {
      const host = document.createElement("div");
      host.id = "folio-standalone-browser";
      host.dataset.folioStandalone = "true";
      const panel = document.createElement("div");
      panel.className = "folio-technical-panel";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "Folio file browser");
      panel.addEventListener("click", (event) => {
        onTechnicalExpanderContentClick(event, host);
      });
      host.appendChild(panel);
      document.body.appendChild(host);
      buildFolderBrowser(host, panel, null);
      standaloneHost = host;
    }

    const panel = getStandalonePanel();
    if (!panel) return;
    panel.hidden = false;
    applyBrowserPanelGeometry(panel);
    panel.setAttribute("aria-hidden", "false");

    const status = resolvedStatus || await resolveWorkspaceStatus();
    if (status.status !== "ready") {
      renderWorkspaceSetupPrompt(status);
      return;
    }

    const state = standaloneHost.__folioBrowserState;
    if (state?.cache.has(state.currentPath)) return;
    await openFolderBrowserPath(standaloneHost, state?.currentPath || ".");
  }

  async function openBrowserOrWorkspaceSetup(expander) {
    const status = await resolveWorkspaceStatus();
    if (status.status === "ready" && expander) {
      openTechnicalExpander(expander);
      return;
    }
    await openStandaloneBrowser(status);
  }

  function handleComposerBrowserButtonClick() {
    const expanded = document.querySelector('.folio-technical-expander[data-expanded="true"]');
    if (expanded) {
      onCloseTechnicalExpander(expanded);
      return Promise.resolve();
    }

    const standalonePanel = getStandalonePanel();
    if (standalonePanel && !standalonePanel.hidden) {
      hideStandaloneBrowser();
      return Promise.resolve();
    }
    if (standalonePanel) {
      return openStandaloneBrowser();
    }
    if (activeMinimizedExpander?.isConnected) {
      return openBrowserOrWorkspaceSetup(activeMinimizedExpander);
    }
    return openBrowserOrWorkspaceSetup(null);
  }

  function openTechnicalExpander(expander) {
    releaseMinimizedExpander(expander);
    hideStandaloneBrowser();
    onOpenTechnicalExpander(expander);
  }

  function minimizeExpander(expander) {
    if (!expander) return;
    if (expander.dataset.folioStandalone === "true") {
      hideStandaloneBrowser();
      return;
    }
    const panel = expander.querySelector(".folio-technical-panel");
    if (!panel) {
      hideStandaloneBrowser();
      return;
    }
    releaseMinimizedExpander();
    activeMinimizedExpander = expander;
    hideStandaloneBrowser();
    panel.hidden = true;
    panel.setAttribute("aria-hidden", "true");
    expander.dataset.expanded = "false";
    expander.dataset.minimized = "true";
    expander.querySelector(".folio-technical-toggle")?.setAttribute("aria-expanded", "false");
    collapseTechnicalTurn(expander);
    ensureComposerBrowserButton()?.focus();
  }

  function releaseMinimizedExpander(expander = null) {
    if (!activeMinimizedExpander || (expander && activeMinimizedExpander !== expander)) return;
    activeMinimizedExpander.dataset.minimized = "false";
    activeMinimizedExpander = null;
  }

  function hideStandaloneBrowser() {
    const panel = getStandalonePanel();
    if (!panel) return;
    if (panel.contains(document.activeElement)) ensureComposerBrowserButton()?.focus();
    panel.hidden = true;
    panel.setAttribute("aria-hidden", "true");
  }

  function isStandaloneVisible() {
    const panel = getStandalonePanel();
    return Boolean(panel && !panel.hidden);
  }

  function markWorkspaceSetupRequested(expander) {
    if (expander?.dataset.folioStandalone === "true") {
      pendingStandaloneOpen = true;
      pendingExpander = null;
      return;
    }
    pendingStandaloneOpen = !expander;
    pendingExpander = expander || null;
  }

  function clearPendingWorkspaceSetup() {
    pendingStandaloneOpen = false;
    pendingExpander = null;
  }

  async function completeWorkspaceSetup() {
    const expander = pendingExpander;
    const reopenStandalone = pendingStandaloneOpen || isStandaloneVisible();
    clearPendingWorkspaceSetup();
    if (expander?.isConnected) {
      openTechnicalExpander(expander);
      return;
    }
    if (reopenStandalone) await openStandaloneBrowser();
  }

  function closeAll() {
    hideStandaloneBrowser();
    releaseMinimizedExpander();
  }

  return {
    ensureComposerBrowserButton,
    minimizeExpander,
    releaseMinimizedExpander,
    hideStandaloneBrowser,
    isStandaloneVisible,
    openStandaloneBrowser,
    markWorkspaceSetupRequested,
    clearPendingWorkspaceSetup,
    completeWorkspaceSetup,
    closeAll
  };
}
