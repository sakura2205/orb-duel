import { createVisualFlags } from './design/visual-flags.js';
import { GameController } from './runtime/controller.js';

export function mountApp({
  root = globalThis.document,
  seed,
  createEngine,
  listScenarios,
  createScenarioEngine,
  inspectMap,
  visualFlags,
} = {}) {
  const normalizedFlags = createVisualFlags(visualFlags);
  const controller = new GameController({
    root,
    seed,
    createEngine,
    listScenarios,
    createScenarioEngine,
    inspectMap,
    visualFlags: normalizedFlags,
  });

  controller.start();

  return {
    controller,
    destroy: () => controller.destroy(),
    getSnapshot: () => controller.getSnapshot(),
    getPreviewSnapshot: () => controller.getPreviewSnapshot(),
    tickFrame: (now) => controller.tickFrame(now),
    dispatch: (command) => controller.dispatch(command),
  };
}
