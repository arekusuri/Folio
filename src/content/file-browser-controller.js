import {
  createFileBrowserState,
  getParentBrowserPath,
  normalizeBrowserPath,
  resetFileBrowserState
} from "./file-browser-model.js";
import {
  renderFolderBrowser,
  renderFolderError,
  renderFolderLoading,
  renderFolderSetupPrompt
} from "./file-browser-render.js";
import { installFloatingDrag, installFloatingResize } from "./file-browser-interactions.js";

export function createFileBrowserController({
  executeTool,
  applyBrowserPanelGeometry,
  saveBrowserPanelGeometry,
  toggleMenu,
  closeMenu,
  updateMenu,
  onMinimize,
  onChooseWorkspace,
  getConversationMode,
  hasWorkspace,
  getChatWorkMode,
  onToggleActive,
  onUnselectWorkspace,
  onToggleChatWork
}) {
  function buildFolderBrowser(expander, panel, technical) {
    const rootPath = normalizeBrowserPath(technical?.path || ".");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Folio file browser");
    panel.setAttribute("aria-modal", "false");
    const browser = document.createElement("div");
    browser.className = "folio-browser";
    browser.innerHTML = `
      <div class="folio-browser-toolbar">
        <span class="folio-browser-drag-handle" title="Drag file browser" aria-hidden="true">⣿</span>
        <button type="button" class="folio-browser-nav" data-folio-browser-action="up" aria-label="Go to parent folder" title="Parent folder">↑</button>
        <div class="folio-browser-crumbs" aria-label="Folder path"></div>
        <span class="folio-browser-count"></span>
        <button type="button" class="folio-browser-toggle" data-folio-browser-action="toggle-active" role="switch" aria-checked="true">
          <span class="folio-browser-toggle-track" aria-hidden="true">
            <span class="folio-browser-toggle-thumb"></span>
          </span>
          <span data-folio-active-label>Actived</span>
        </button>
        <button type="button" class="folio-browser-command" data-folio-browser-action="unselect-workspace" title="Unselect workspace">Unlink</button>
        <button type="button" class="folio-browser-command" data-folio-browser-action="toggle-chat-work" hidden></button>
        <button type="button" class="folio-browser-menu-button" data-folio-browser-action="folio-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Folio menu">
          <span class="folio-browser-menu-dot" aria-hidden="true"></span>
          <span class="folio-browser-menu-label">Folio</span>
          <span class="folio-browser-menu-chevron" aria-hidden="true"></span>
        </button>
        <button type="button" class="folio-browser-close" data-folio-browser-action="close" aria-label="Minimize file browser" title="Minimize">×</button>
      </div>
      <div class="folio-browser-list" role="list" aria-live="polite"></div>
      <div class="folio-browser-detail" hidden></div>`;
    const resizeHandle = document.createElement("button");
    resizeHandle.type = "button";
    resizeHandle.className = "folio-browser-resize-handle";
    resizeHandle.setAttribute("aria-label", "Resize file explorer");
    resizeHandle.title = "Drag to resize";
    panel.append(browser, resizeHandle);
    applyBrowserPanelGeometry(panel);
    installFloatingDrag(
      panel,
      browser.querySelector(".folio-browser-toolbar"),
      saveBrowserPanelGeometry
    );
    installFloatingResize(panel, resizeHandle, saveBrowserPanelGeometry);

    const state = createFileBrowserState({
      rootPath,
      content: technical?.content,
      ui: {
        up: browser.querySelector('[data-folio-browser-action="up"]'),
        crumbs: browser.querySelector(".folio-browser-crumbs"),
        count: browser.querySelector(".folio-browser-count"),
        list: browser.querySelector(".folio-browser-list"),
        detail: browser.querySelector(".folio-browser-detail")
      }
    });
    expander.__folioBrowserState = state;
    updateToolbarControls();
    updateMenu();
    if (technical?.content) {
      renderFolderBrowser(expander, rootPath);
    } else {
      renderFolderLoading(expander, "Preparing file explorer…");
    }
  }

  async function onTechnicalExpanderContentClick(event, expander) {
    const control = event.target.closest("[data-folio-browser-action]");
    if (!control) return;
    event.preventDefault();
    event.stopPropagation();
    const state = expander.__folioBrowserState;

    const action = control.dataset.folioBrowserAction;
    if (action === "close") {
      closeMenu();
      onMinimize(expander);
      return;
    }
    if (action === "folio-menu") {
      toggleMenu(control);
      return;
    }
    if (action === "toggle-active") {
        if (!hasWorkspace()) return;
      closeMenu();
      await onToggleActive();
      updateToolbarControls();
      return;
    }
    if (action === "unselect-workspace") {
      closeMenu();
      await onUnselectWorkspace(expander);
      updateToolbarControls();
      return;
    }
    if (action === "toggle-chat-work") {
      closeMenu();
      await onToggleChatWork();
      updateToolbarControls();
      return;
    }
    if (action === "workspace-setup") {
      closeMenu();
      await onChooseWorkspace(control.dataset.folioSetupMode || "select", expander);
      return;
    }
    if (!state || state.loading) return;
    const isBrowseAction = ["up", "folder", "crumb", "file"].includes(action);
    if (isBrowseAction && getConversationMode() !== "active") return;
    if (action === "up") {
      await openFolderBrowserPath(expander, getParentBrowserPath(state.currentPath));
      return;
    }
    if (action === "folder" || action === "crumb") {
      await openFolderBrowserPath(expander, normalizeBrowserPath(control.dataset.path));
      return;
    }
    if (action === "file") {
      await showFileDetails(expander, control.dataset.path);
      return;
    }
    if (action === "retry") {
      await openFolderBrowserPath(expander, control.dataset.path || state.currentPath, true);
    }
  }

  async function openFolderBrowserPath(expander, path, force = false) {
    const state = expander.__folioBrowserState;
    if (!state || state.loading) return;
    const normalizedPath = normalizeBrowserPath(path);
    const cached = state.cache.get(normalizedPath);
    if (cached && !force) {
      renderFolderBrowser(expander, normalizedPath);
      return;
    }

    state.loading = true;
    renderFolderLoading(expander);
    try {
      const result = await executeTool({ tool: "list_files", path: normalizedPath, depth: 1 });
      if (result?.status !== "success") throw new Error(result?.message || "Folder could not be opened.");
      state.cache.set(normalizedPath, { content: result.content || "[empty directory]" });
      renderFolderBrowser(expander, normalizedPath);
    } catch (error) {
      console.error("[Folio] Could not open folder", { path: normalizedPath, error });
      state.loading = false;
      renderFolderError(expander, {
        path: normalizedPath,
        message: String(error?.message || error)
      });
    }
  }

  async function showFileDetails(expander, path) {
    const state = expander.__folioBrowserState;
    if (!state || state.loading) return;
    state.loading = true;
    state.ui.detail.hidden = false;
    state.ui.detail.textContent = `Loading ${path}…`;
    try {
      const result = await executeTool({ tool: "get_file_info", path });
      state.ui.detail.textContent = result?.status === "success"
        ? result.content
        : result?.message || "File information is unavailable.";
    } catch (error) {
      console.error("[Folio] Could not inspect file", { path, error });
      state.ui.detail.textContent = String(error?.message || error);
    } finally {
      state.loading = false;
    }
  }

  function updateToolbarControls() {
    document.querySelectorAll(".folio-browser").forEach((browser) => {
      const activeButton = browser.querySelector('[data-folio-browser-action="toggle-active"]');
      const activeLabel = activeButton?.querySelector("[data-folio-active-label]");
      const active = getConversationMode() === "active";
      const paused = !active;
      const workspaceSelected = hasWorkspace();
      if (activeButton) {
        activeButton.dataset.folioState = active ? "active" : "paused";
        activeButton.setAttribute("aria-checked", String(active));
        activeButton.setAttribute("aria-label", active ? "Folio actived for this chat" : "Folio deactived for this chat");
        activeButton.title = active ? "Pause Folio for this chat" : "Enable Folio for this chat";
        activeButton.disabled = !workspaceSelected;
        activeButton.setAttribute("aria-disabled", String(!workspaceSelected));
      }
      if (activeLabel) activeLabel.textContent = active ? "Actived" : "Deactived";

      const menuLabel = browser.querySelector(".folio-browser-menu-label");
      if (menuLabel) menuLabel.textContent = workspaceSelected ? "Folio" : "Folio w/ no workspace";
      browser.dataset.folioMode = active ? "active" : "paused";

      const state = browser.closest(".folio-technical-panel")?.__folioBrowserState;
      const upButton = browser.querySelector('[data-folio-browser-action="up"]');
      if (upButton) {
        upButton.disabled = paused || !state || state.loading || state.currentPath === ".";
        upButton.setAttribute("aria-disabled", String(upButton.disabled));
      }
      browser.querySelectorAll(".folio-browser-entry, .folio-browser-crumb").forEach((entry) => {
        entry.disabled = paused;
        entry.setAttribute("aria-disabled", String(paused));
      });
      browser.querySelector(".folio-browser-list")?.setAttribute("aria-disabled", String(paused));

      const unselectButton = browser.querySelector('[data-folio-browser-action="unselect-workspace"]');
      if (unselectButton) unselectButton.disabled = !hasWorkspace();

      const chatWorkButton = browser.querySelector('[data-folio-browser-action="toggle-chat-work"]');
      const chatWorkState = getChatWorkMode();
      if (chatWorkButton) {
        chatWorkButton.hidden = !chatWorkState.available;
        if (chatWorkState.available) {
          chatWorkButton.textContent = chatWorkState.mode === "work" ? "Chat" : "Work";
          chatWorkButton.title = chatWorkState.mode === "work" ? "Switch to Chat" : "Switch to Work";
          chatWorkButton.setAttribute("aria-label", chatWorkButton.title);
        }
      }
    });
  }

  function showWorkspaceSetup(expander, prompt) {
    renderFolderSetupPrompt(expander, prompt);
  }

  function resetBrowserState(expander) {
    resetFileBrowserState(expander?.__folioBrowserState);
  }

  return {
    buildFolderBrowser,
    onTechnicalExpanderContentClick,
    openFolderBrowserPath,
    showFileDetails,
    updateToolbarControls,
    showWorkspaceSetup,
    resetBrowserState
  };
}
