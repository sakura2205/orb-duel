// 耐久测试分片的 worker 入口：执行一片任务并回报局数，断言失败经 error 事件上抛。
import { parentPort, workerData } from 'node:worker_threads';
import { runArena, runDuels } from './soak.js';

const TASKS = { duels: runDuels, arena: runArena };
parentPort.postMessage(TASKS[workerData.task](workerData));
