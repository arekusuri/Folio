export function createApprovalUi({ getCurrentTask, createTaskError }) {
  let pendingCancel = null;

  function showApprovalModal({ title, body, path, reason, buttons }) {
    return new Promise((resolve, reject) => {
      const task = getCurrentTask();
      document.getElementById("folio-approval-modal")?.remove();
      const overlay = document.createElement("div");
      overlay.id = "folio-approval-modal";
      overlay.innerHTML = `
        <style>
          #folio-approval-modal{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif}
          #folio-approval-modal .folio-modal-card{width:min(460px,calc(100vw - 32px));background:Canvas;color:CanvasText;border:1px solid rgba(127,127,127,.35);border-radius:18px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.35)}
          #folio-approval-modal h2{margin:0 0 10px;font-size:18px} #folio-approval-modal p{margin:8px 0;line-height:1.35}
          #folio-approval-modal code{display:block;padding:10px;border-radius:10px;background:rgba(127,127,127,.15);overflow-wrap:anywhere}
          #folio-approval-modal .folio-muted{opacity:.75;font-size:13px}.folio-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap}
          #folio-approval-modal button{border:0;border-radius:999px;padding:9px 12px;cursor:pointer;background:#0071e3;color:white;font:inherit} #folio-approval-modal button[data-choice="deny"]{background:#b42318}
        </style>
        <div class="folio-modal-card" role="dialog" aria-modal="true"><h2></h2><p class="folio-body"></p><code></code><p class="folio-muted"></p><p>This approval is valid only for this single action.</p><div class="folio-actions"></div></div>`;
      overlay.querySelector("h2").textContent = title;
      overlay.querySelector(".folio-body").textContent = body;
      overlay.querySelector("code").textContent = path;
      overlay.querySelector(".folio-muted").textContent = `Reason: ${reason || "confirmation_required"}`;
      const actions = overlay.querySelector(".folio-actions");
      for (const [choice, label] of buttons) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.choice = choice;
        button.textContent = label;
        actions.appendChild(button);
      }

      const cancelApproval = () => {
        task?.controller?.signal.removeEventListener("abort", cancelApproval);
        pendingCancel = null;
        overlay.remove();
        reject(createTaskError(task, "Folio task was stopped."));
      };
      overlay.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-choice]");
        if (!button) return;
        task?.controller?.signal.removeEventListener("abort", cancelApproval);
        pendingCancel = null;
        overlay.remove();
        resolve(button.dataset.choice);
      });
      pendingCancel = cancelApproval;
      task?.controller?.signal.addEventListener("abort", cancelApproval, { once: true });
      document.documentElement.appendChild(overlay);
    });
  }

  function askSensitiveTextApproval(request) {
    return showApprovalModal({
      title: "Folio wants confirmation",
      body: "ChatGPT requested a potentially sensitive text file.",
      path: request.path,
      reason: request.reason,
      buttons: [
        ["full", "Send full once"],
        ["always", "Always allow in this chat"],
        ["masked", "Send masked"],
        ["deny", "Deny"]
      ]
    });
  }

  function askAttachApproval(request) {
    const info = request.fileInfo || {};
    const details = [`Type: ${info.type || "unknown"}`, `Size: ${formatBytes(info.size || 0)}`, `Kind: ${info.kind || "unknown"}`];
    if (info.sensitive) details.push("Sensitive: yes");
    return showApprovalModal({
      title: "Attach file to ChatGPT?",
      body: `Folio is about to attach a local file to ChatGPT. ${details.join(" · ")}`,
      path: request.path,
      reason: request.reason,
      buttons: [["attach", "Attach once"], ["deny", "Deny"]]
    });
  }

  function askToolApproval(request) {
    if (request.approvalKind === "attach_file") return askAttachApproval(request);
    return askSensitiveTextApproval(request);
  }

  function cancelPendingApproval() {
    pendingCancel?.();
  }

  return { askToolApproval, cancelPendingApproval };
}

export function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
