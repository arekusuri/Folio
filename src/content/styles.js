export const FOLIO_STYLES = `
      [data-folio-composer] [data-placeholder]::before{content:var(--folio-placeholder)!important;}
      #folio-composer-menu{position:fixed;z-index:2147483600;min-width:230px;max-width:min(300px,calc(100vw - 24px));border-radius:16px;padding:6px;background:var(--bg-elevated-primary,var(--bg-primary,Canvas));color:var(--text-primary,CanvasText);box-shadow:0 20px 50px rgba(0,0,0,.24);border:1px solid var(--border-light,rgba(127,127,127,.18));font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);font-size:14px;box-sizing:border-box;}
      #folio-composer-menu[hidden]{display:none;}
      #folio-composer-menu .folio-menu-label{font-size:12px;color:var(--text-tertiary,#8f8f8f);padding:6px 10px 4px;font-weight:600;}
      #folio-composer-menu .folio-menu-item{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;border:0;background:transparent;color:inherit;border-radius:10px;padding:9px 10px;text-align:left;font:inherit;cursor:pointer;}
      #folio-composer-menu .folio-menu-item:hover{background:var(--surface-hover,rgba(127,127,127,.12));}
      #folio-composer-menu .folio-menu-item[hidden]{display:none!important;}
      #folio-composer-menu .folio-menu-muted{color:var(--text-tertiary,#8f8f8f);font-size:12px;padding:2px 10px 8px;line-height:1.3;}
      #folio-composer-menu .folio-menu-separator{height:1px;background:var(--border-light,rgba(127,127,127,.18));margin:4px 8px;}
      #folio-composer-menu .folio-check{width:18px;text-align:center;color:#34c759;}
      #folio-workspace-picker-backdrop{position:fixed;inset:0;z-index:2147483400;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.28);backdrop-filter:blur(1.5px);}
      .folio-technical-expander{max-width:48rem;margin:8px auto 12px;padding:0 max(1rem,calc(var(--spacing,.25rem)*4));box-sizing:border-box;font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);}
      @media (min-width:768px){.folio-technical-expander{padding-left:calc(var(--spacing,.25rem)*16);padding-right:calc(var(--spacing,.25rem)*16);}}
      .folio-technical-expander[hidden]{display:none!important;}
      .folio-technical-toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;border:1px solid var(--border-light,rgba(127,127,127,.22));border-radius:14px;background:var(--surface-secondary,rgba(127,127,127,.055));color:var(--text-secondary,inherit);padding:9px 12px;font:inherit;font-size:13px;line-height:18px;text-align:left;cursor:pointer;box-shadow:0 1px 1px rgba(0,0,0,.025);transition:background .15s ease,border-color .15s ease,box-shadow .15s ease;}
      .folio-technical-toggle:hover{background:var(--surface-hover,rgba(127,127,127,.1));border-color:var(--border-default,rgba(127,127,127,.3));}
      .folio-technical-expander[data-expanded="true"] .folio-technical-toggle{border-color:var(--border-default,rgba(127,127,127,.3));background:var(--surface-secondary,rgba(127,127,127,.08));}
      .folio-technical-toggle-label{display:inline-flex;align-items:center;gap:8px;min-width:0;font-weight:600;color:var(--text-primary,inherit);}
      .folio-technical-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-tertiary,#8f8f8f);font-size:12px;font-weight:400;}
      .folio-technical-toggle-right{display:inline-flex;align-items:center;gap:9px;flex:0 0 auto;}
      .folio-technical-chevron{width:7px;height:7px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);transition:transform .15s ease;margin-right:2px;flex:0 0 auto;}
      .folio-technical-expander[data-expanded="true"] .folio-technical-chevron{transform:rotate(-135deg);}
      .folio-technical-panel{position:fixed;left:50%;top:50%;right:auto;bottom:auto;transform:translate(-50%,-50%);z-index:2147483000;display:flex;flex-direction:column;width:min(720px,calc(100vw - 32px));height:min(560px,calc(100dvh - 48px));min-width:min(420px,calc(100vw - 16px));min-height:min(320px,calc(100dvh - 16px));max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);box-sizing:border-box;border:1px solid var(--border-default,rgba(127,127,127,.3));border-radius:16px;background:var(--surface-primary,var(--main-surface-primary,#fff));box-shadow:0 22px 70px rgba(0,0,0,.2),0 4px 18px rgba(0,0,0,.1);overflow:hidden;resize:none;}
      .folio-technical-panel[hidden]{display:none!important;}
      .folio-browser{display:flex;flex-direction:column;min-height:0;flex:1;}
      .folio-browser-toolbar{display:flex;align-items:center;gap:8px;min-height:42px;padding:7px 9px;border-bottom:1px solid var(--border-light,rgba(127,127,127,.18));background:var(--surface-secondary,rgba(127,127,127,.035));cursor:grab;user-select:none;touch-action:none;}
      .folio-browser-toolbar[data-dragging="true"]{cursor:grabbing;}
      .folio-browser-drag-handle{display:inline-flex;align-items:center;justify-content:center;width:14px;height:28px;color:var(--text-tertiary,#8f8f8f);font-size:14px;letter-spacing:-2px;flex:0 0 auto;}
      .folio-browser-nav{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:1px solid var(--border-light,rgba(127,127,127,.22));border-radius:8px;background:var(--surface-primary,transparent);color:var(--text-secondary,inherit);font:inherit;font-size:17px;line-height:1;cursor:pointer;}
      .folio-browser-nav:hover:not(:disabled){background:var(--surface-hover,rgba(127,127,127,.1));}
      .folio-browser-nav:disabled{opacity:.35;cursor:default;}
      .folio-browser-crumbs{display:flex;align-items:center;gap:3px;min-width:0;overflow:hidden;flex:1;}
      .folio-browser-crumb{max-width:13rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:0;border-radius:6px;background:transparent;color:var(--text-secondary,inherit);padding:4px 5px;font:inherit;font-size:12px;cursor:pointer;}
      .folio-browser-crumb:hover{background:var(--surface-hover,rgba(127,127,127,.1));color:var(--text-primary,inherit);}
      .folio-browser-crumb[aria-current="location"]{color:var(--text-primary,inherit);font-weight:600;}
      .folio-browser-crumb-separator{color:var(--text-tertiary,#8f8f8f);font-size:11px;flex:0 0 auto;}
      .folio-browser-count{padding-right:3px;color:var(--text-tertiary,#8f8f8f);font-size:11px;white-space:nowrap;}
      .folio-browser-menu-button{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 7px;border:1px solid var(--border-light,rgba(127,127,127,.22));border-radius:8px;background:var(--surface-primary,transparent);color:var(--text-secondary,inherit);font:inherit;font-size:11px;line-height:1;cursor:pointer;flex:0 0 auto;}
      .folio-browser-menu-button:hover{background:var(--surface-hover,rgba(127,127,127,.1));color:var(--text-primary,inherit);}
      .folio-browser-menu-dot{width:6px;height:6px;border-radius:50%;background:var(--text-tertiary,#8f8f8f);flex:0 0 auto;}
      .folio-browser-menu-button[data-folio-state="active"] .folio-browser-menu-dot{background:#34c759;}
      .folio-browser-menu-button[data-folio-state="running"] .folio-browser-menu-dot{background:#34c759;box-shadow:0 0 0 3px rgba(52,199,89,.16);}
      .folio-browser-menu-button[data-folio-state="error"] .folio-browser-menu-dot{background:#ff453a;}
      .folio-browser-menu-chevron{width:5px;height:5px;margin-top:-2px;border-right:1.4px solid currentColor;border-bottom:1.4px solid currentColor;transform:rotate(45deg);}
      .folio-browser-command{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 7px;border:1px solid var(--border-light,rgba(127,127,127,.22));border-radius:8px;background:var(--surface-primary,transparent);color:var(--text-secondary,inherit);font:inherit;font-size:11px;line-height:1;cursor:pointer;flex:0 0 auto;white-space:nowrap;}
      .folio-browser-command:hover:not(:disabled){background:var(--surface-hover,rgba(127,127,127,.1));color:var(--text-primary,inherit);}
      .folio-browser-command:disabled{opacity:.4;cursor:default;}
      .folio-browser-command[hidden]{display:none!important;}
      .folio-browser-command[data-folio-state="active"]{border-color:rgba(52,199,89,.45);color:#248a3d;}
      .folio-browser-command[data-folio-state="active"] .folio-browser-menu-dot{background:#34c759;}
      .folio-browser-toggle{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px;border:1px solid var(--border-light,rgba(127,127,127,.22));border-radius:8px;background:var(--surface-primary,transparent);color:var(--text-secondary,inherit);font:inherit;font-size:11px;line-height:1;cursor:pointer;flex:0 0 auto;white-space:nowrap;}
      .folio-browser-toggle:hover{background:var(--surface-hover,rgba(127,127,127,.1));color:var(--text-primary,inherit);}
      .folio-browser-toggle:disabled{opacity:.38;filter:grayscale(1);cursor:not-allowed;background:transparent;}
      .folio-browser-toggle:disabled:hover{background:transparent;color:var(--text-secondary,inherit);}
      .folio-browser-toggle-track{position:relative;width:24px;height:14px;border-radius:999px;background:rgba(127,127,127,.3);transition:background .16s ease;flex:0 0 auto;}
      .folio-browser-toggle-thumb{position:absolute;left:2px;top:2px;width:10px;height:10px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .16s ease;}
      .folio-browser-toggle[aria-checked="true"] .folio-browser-toggle-track{background:#34c759;}
      .folio-browser-toggle[aria-checked="true"] .folio-browser-toggle-thumb{transform:translateX(10px);}
      .folio-browser-toggle[data-folio-state="active"]{color:#248a3d;border-color:rgba(52,199,89,.4);}
      .folio-browser-close{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--text-secondary,inherit);font:inherit;font-size:18px;line-height:1;cursor:pointer;flex:0 0 auto;}
      .folio-browser-close:hover{background:var(--surface-hover,rgba(127,127,127,.12));}
      .folio-browser-resize-handle{position:absolute;right:2px;bottom:2px;z-index:3;width:24px;height:24px;padding:0;border:0;background:transparent;cursor:nwse-resize;touch-action:none;}
      .folio-browser-resize-handle::before,.folio-browser-resize-handle::after{content:"";position:absolute;right:3px;bottom:3px;border-style:solid;border-color:var(--text-tertiary,#8f8f8f);border-width:0 1px 1px 0;}
      .folio-browser-resize-handle::before{width:10px;height:10px;opacity:.65;}
      .folio-browser-resize-handle::after{width:5px;height:5px;right:7px;bottom:7px;opacity:.4;}
      .folio-browser-fab{position:fixed;right:max(18px,env(safe-area-inset-right));bottom:max(22px,env(safe-area-inset-bottom));z-index:2147483000;display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;border:1px solid var(--border-default,rgba(127,127,127,.3));border-radius:14px;background:var(--surface-primary,var(--main-surface-primary,#fff));color:#0a84ff;box-shadow:0 10px 30px rgba(0,0,0,.18);cursor:pointer;touch-action:none;}
      .folio-browser-fab[hidden]{display:none!important;}
      .folio-browser-fab:hover{background:var(--surface-hover,rgba(10,132,255,.08));}
      .folio-browser-fab svg{width:24px;height:24px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none;}
      .folio-browser-fab--composer{position:static;right:auto;bottom:auto;width:32px;height:32px;margin-left:2px;border-color:transparent;border-radius:10px;background:transparent;box-shadow:none;flex:0 0 auto;align-self:center;}
      .folio-browser-fab--composer:hover{background:var(--surface-hover,rgba(127,127,127,.12));}
      .folio-browser-fab--composer svg{width:19px;height:19px;stroke-width:1.7;}
      .folio-browser-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;gap:2px;margin:0;padding:7px;list-style:none;min-height:42px;overflow:auto;}
      @media (min-width:640px){.folio-browser-list{grid-template-columns:repeat(3,minmax(0,1fr));}}
      .folio-browser-list{flex:1;min-height:0;}
      .folio-browser-empty-state{grid-column:1/-1;min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:32px 20px;text-align:center;box-sizing:border-box;}
      .folio-browser-empty-title{font-size:16px;line-height:22px;font-weight:650;color:var(--text-primary,inherit);}
      .folio-browser-empty-copy{max-width:340px;font-size:12px;line-height:18px;color:var(--text-tertiary,#8f8f8f);}
      .folio-browser-empty-action{margin-top:6px;border:1px solid #0a84ff;border-radius:11px;background:#0a84ff;color:#fff;padding:10px 16px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;box-shadow:0 5px 16px rgba(10,132,255,.2);}
      .folio-browser-empty-action:hover{filter:brightness(1.04);}
      .folio-browser-entry{display:flex;align-items:center;gap:9px;min-width:0;width:100%;border:0;border-radius:8px;background:transparent;color:var(--text-primary,inherit);padding:8px;text-align:left;font:inherit;font-size:12px;line-height:16px;cursor:pointer;}
      .folio-browser-entry:hover,.folio-browser-entry:focus-visible{background:var(--surface-hover,rgba(127,127,127,.1));outline:none;}
      .folio-browser-entry:focus-visible{box-shadow:inset 0 0 0 2px #0a84ff;}
      .folio-browser[data-folio-mode="paused"] .folio-browser-list,
      .folio-browser[data-folio-mode="paused"] .folio-browser-crumbs,
      .folio-browser[data-folio-mode="paused"] .folio-browser-detail{opacity:.48;filter:grayscale(.55);}
      .folio-browser[data-folio-mode="paused"] .folio-browser-list,
      .folio-browser[data-folio-mode="paused"] .folio-browser-crumbs{pointer-events:none;}
      .folio-browser[data-folio-mode="paused"] .folio-browser-entry,
      .folio-browser[data-folio-mode="paused"] .folio-browser-crumb{cursor:not-allowed;}
      .folio-browser-entry:disabled,.folio-browser-crumb:disabled{color:var(--text-tertiary,#8f8f8f);}
      .folio-browser-entry-icon{position:relative;display:inline-flex;align-items:center;justify-content:center;width:25px;height:22px;flex:0 0 auto;}
      .folio-browser-entry-icon::before{content:"";width:20px;height:15px;border-radius:3px;background:#4f9cf7;box-shadow:inset 0 1px rgba(255,255,255,.3);}
      .folio-browser-entry[data-kind="folder"] .folio-browser-entry-icon::after{content:"";position:absolute;left:3px;top:2px;width:9px;height:5px;border-radius:3px 3px 0 0;background:#73b4ff;}
      .folio-browser-entry[data-kind="file"] .folio-browser-entry-icon::before{width:15px;height:19px;border-radius:2px;background:var(--surface-secondary,#f1f1f1);border:1px solid var(--border-default,rgba(127,127,127,.36));box-shadow:none;}
      .folio-browser-entry[data-kind="file"] .folio-browser-entry-icon::after{content:"";position:absolute;right:4px;top:3px;width:5px;height:5px;border-left:1px solid var(--border-default,rgba(127,127,127,.36));border-bottom:1px solid var(--border-default,rgba(127,127,127,.36));background:var(--surface-primary,transparent);}
      .folio-browser-entry-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .folio-browser-entry-sensitive{flex:0 0 auto;color:#c77b00;font-size:10px;font-weight:600;}
      .folio-browser-empty,.folio-browser-error{grid-column:1/-1;padding:20px 14px;color:var(--text-tertiary,#8f8f8f);font-size:12px;line-height:18px;text-align:center;}
      .folio-browser-error{color:#d33b3b;}
      .folio-browser-error button{margin:9px auto 0;display:block;border:1px solid var(--border-default,rgba(127,127,127,.3));border-radius:8px;background:transparent;color:inherit;padding:5px 9px;font:inherit;cursor:pointer;}
      .folio-browser-detail{margin:7px;padding:12px;border-radius:9px;background:var(--surface-secondary,rgba(127,127,127,.05));color:var(--text-secondary,inherit);font-size:12px;line-height:20px;white-space:pre-wrap;}
      .folio-technical-metadata{padding:12px;color:var(--text-secondary,inherit);font-size:12px;line-height:19px;white-space:pre-wrap;}
      .folio-hidden-technical-turn,[data-folio-hidden-technical-container="true"]{display:none!important;}
      [data-folio-hidden-technical-actions="true"]{display:none!important;}
      #folio-engine-status{width:100%;box-sizing:border-box;color:var(--text-tertiary,#8f8f8f);font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);pointer-events:none;}
      #folio-engine-status .folio-engine-inner{max-width:48rem;margin:0 auto;padding:10px max(1rem,calc(var(--spacing,.25rem)*4));display:flex;align-items:center;gap:6px;font-size:14px;line-height:20px;}
      @media (min-width: 768px){#folio-engine-status .folio-engine-inner{padding-left:calc(var(--spacing,.25rem)*16);padding-right:calc(var(--spacing,.25rem)*16);}}
      #folio-engine-status .hgi{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;font-size:16px;line-height:16px;flex:0 0 auto;position:relative;}
      #folio-engine-status .folio-engine-svg{width:16px;height:16px;display:block;color:currentColor;fill:none;stroke:currentColor;flex:0 0 auto;}
    `;

export function installFolioStyles() {
  if (document.getElementById("folio-composer-styles")) return;
  const style = document.createElement("style");
  style.id = "folio-composer-styles";
  style.textContent = FOLIO_STYLES;
  document.documentElement.appendChild(style);
}
