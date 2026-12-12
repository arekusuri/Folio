import { parseDirectoryEntries } from "./file-browser-model.js";

export function renderFolderLoading(expander, message = "Loading folder…") {
  const state = expander.__folioBrowserState;
  if (!state) return;
  const { up, list, count, detail } = state.ui;
  detail.hidden = true;
  detail.textContent = "";
  count.textContent = "";
  up.disabled = true;
  const loading = document.createElement("div");
  loading.className = "folio-browser-empty";
  loading.textContent = message;
  list.replaceChildren(loading);
}

export function renderFolderError(expander, { path, message }) {
  const state = expander.__folioBrowserState;
  if (!state) return;
  const { up, list } = state.ui;
  if (String(message || "").includes("No workspace is selected")) {
    renderFolderSetupPrompt(expander, {
      title: "Set up a folder",
      description: "Choose a local workspace to browse files in this chat.",
      action: "Set up folder",
      mode: "select"
    });
    return;
  }
  const failure = document.createElement("div");
  failure.className = "folio-browser-error";
  failure.textContent = message;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.dataset.folioBrowserAction = "retry";
  retry.dataset.path = path;
  retry.textContent = "Try again";
  failure.appendChild(retry);
  list.replaceChildren(failure);
  up.disabled = state.currentPath === ".";
}

export function renderFolderSetupPrompt(expander, {
  title,
  description,
  action,
  mode = "select"
}) {
  const state = expander.__folioBrowserState;
  if (!state) return;
  const { up, crumbs, count, list, detail } = state.ui;
  up.disabled = true;
  crumbs.replaceChildren();
  count.textContent = "";
  detail.hidden = true;
  detail.textContent = "";

  const empty = document.createElement("div");
  empty.className = "folio-browser-empty-state";
  const heading = document.createElement("div");
  heading.className = "folio-browser-empty-title";
  heading.textContent = title;
  const copy = document.createElement("div");
  copy.className = "folio-browser-empty-copy";
  copy.textContent = description;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "folio-browser-empty-action";
  button.dataset.folioBrowserAction = "workspace-setup";
  button.dataset.folioSetupMode = mode;
  button.textContent = action;
  empty.append(heading, copy, button);
  list.replaceChildren(empty);
}

export function renderFolderBrowser(expander, path) {
  const state = expander.__folioBrowserState;
  if (!state) return;
  const cached = state.cache.get(path);
  if (!cached) return;
  state.currentPath = path;
  state.loading = false;
  const { up, crumbs, count, list, detail } = state.ui;
  detail.hidden = true;
  detail.textContent = "";
  up.disabled = path === ".";
  renderFolderBreadcrumbs(crumbs, path);

  const entries = parseDirectoryEntries(cached.content);
  count.textContent = `${entries.length} item${entries.length === 1 ? "" : "s"}`;
  list.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "folio-browser-empty";
    empty.textContent = "This folder is empty.";
    list.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "folio-browser-entry";
    button.dataset.kind = entry.isDirectory ? "folder" : "file";
    button.dataset.folioBrowserAction = entry.isDirectory ? "folder" : "file";
    button.dataset.path = entry.path;
    button.title = entry.path;

    const icon = document.createElement("span");
    icon.className = "folio-browser-entry-icon";
    icon.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "folio-browser-entry-name";
    name.textContent = entry.name;
    button.append(icon, name);
    if (entry.sensitive) {
      const sensitive = document.createElement("span");
      sensitive.className = "folio-browser-entry-sensitive";
      sensitive.textContent = "Sensitive";
      button.appendChild(sensitive);
    }
    list.appendChild(button);
  }
}

export function renderFolderBreadcrumbs(container, path) {
  container.replaceChildren();
  const root = document.createElement("button");
  root.type = "button";
  root.className = "folio-browser-crumb";
  root.dataset.folioBrowserAction = "crumb";
  root.dataset.path = ".";
  root.textContent = "Workspace";
  if (path === ".") root.setAttribute("aria-current", "location");
  container.appendChild(root);
  if (path === ".") return;

  let current = "";
  for (const segment of path.split("/").filter(Boolean)) {
    const separator = document.createElement("span");
    separator.className = "folio-browser-crumb-separator";
    separator.textContent = "/";
    separator.setAttribute("aria-hidden", "true");
    container.appendChild(separator);

    current = current ? `${current}/${segment}` : segment;
    const crumb = document.createElement("button");
    crumb.type = "button";
    crumb.className = "folio-browser-crumb";
    crumb.dataset.folioBrowserAction = "crumb";
    crumb.dataset.path = current;
    crumb.textContent = segment;
    if (current === path) crumb.setAttribute("aria-current", "location");
    container.appendChild(crumb);
  }
}
