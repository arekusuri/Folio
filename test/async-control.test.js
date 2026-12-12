import assert from "node:assert/strict";
import test from "node:test";
import { createAsyncControl } from "../src/content/async-control.js";

function createTask(id = "task-1") {
  return { id, controller: new AbortController() };
}

function createControl(task) {
  return createAsyncControl({
    getCurrentTask: () => task,
    createTaskError(currentTask, message) {
      const error = new DOMException(message, "AbortError");
      error.taskId = currentTask?.id || null;
      return error;
    }
  });
}

test("abortable delay rejects with the active task identity", async () => {
  const task = createTask();
  const { delay } = createControl(task);
  const pending = delay(1000, task.controller.signal);
  task.controller.abort();

  await assert.rejects(pending, (error) => (
    error.name === "AbortError"
    && error.taskId === task.id
  ));
});

test("waitUntil resolves when its predicate becomes true", async () => {
  const task = createTask();
  const { waitUntil } = createControl(task);
  let ready = false;
  setTimeout(() => { ready = true; }, 15);

  assert.equal(await waitUntil(() => ready && "ready", 500, task.controller.signal), "ready");
});

test("waitUntil honors an already-aborted signal", async () => {
  const task = createTask("task-2");
  task.controller.abort();
  const { waitUntil } = createControl(task);

  await assert.rejects(
    waitUntil(() => true, 500, task.controller.signal),
    (error) => error.name === "AbortError" && error.taskId === "task-2"
  );
});
