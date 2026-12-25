// 组合根（阶段 2.2 集成）：全仓库唯一同时感知引擎与客户端的装配点。
// 职责仅限三件事——构造真实引擎工厂、注入场景目录、挂载客户端应用；
// 任何对局逻辑、渲染细节或 DOM 结构都不得出现在这里。
import { MatchEngine } from './engine/MatchEngine.js';
import { listScenarios } from './engine/scenarios/index.js';
import { mountApp } from './client/app.js';

/**
 * 组合真实引擎与真实客户端，返回应用句柄（供测试断言与手动卸载）。
 * @param {Document|null} [root] DOM 根；缺省回落到 globalThis.document。
 */
export function boot(root, { seed } = {}) {
  return mountApp({
    root,
    seed,
    createEngine: (options) => new MatchEngine(options),
    listScenarios,
    createScenarioEngine: (scenarioId, options) =>
      MatchEngine.createScenarioEngine(scenarioId, options),
    inspectMap: MatchEngine.inspectMap,
  });
}

// 浏览器环境自动挂载：页面存在 #arena 画布时立即启动；
// Node 测试环境没有 document，导入本模块不会产生副作用。
if (globalThis.document?.getElementById?.('arena')) {
  boot(globalThis.document);
}
