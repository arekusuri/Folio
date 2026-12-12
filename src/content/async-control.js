import { findComposerInput } from "./chatgpt-dom.js";

export function createAsyncControl({ getCurrentTask, createTaskError }) {
  function waitForElement(selector, timeoutMs, signal) {
    return waitUntil(() => document.querySelector(selector), timeoutMs, signal);
  }

  function waitForComposer(timeoutMs, signal) {
    return waitUntil(findComposerInput, timeoutMs, signal);
  }

  function waitUntil(predicate, timeoutMs, signal) {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      let timer = null;
      const cleanup = () => {
        if (timer) clearInterval(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        cleanup();
        reject(createTaskError(getCurrentTask(), "Folio task was stopped."));
      };
      const check = () => {
        if (signal?.aborted) {
          onAbort();
          return;
        }
        const value = predicate();
        if (value) {
          cleanup();
          resolve(value);
          return;
        }
        if (Date.now() - started > timeoutMs) {
          cleanup();
          reject(new Error("Timed out waiting for condition."));
        }
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      timer = setInterval(check, 100);
      signal?.addEventListener("abort", onAbort, { once: true });
      check();
    });
  }

  function delay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(createTaskError(getCurrentTask(), "Folio task was stopped."));
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(createTaskError(getCurrentTask(), "Folio task was stopped."));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  return { delay, waitForComposer, waitForElement, waitUntil };
}
