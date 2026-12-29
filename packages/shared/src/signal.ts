/**
 * Signal graph type system.
 *
 * Data types, the Event<T> push-signal wrapper, typed port machinery,
 * the @SignalNode class decorator, and graph descriptor types.
 *
 * A re-export barrel (the `@vspark/shared/signal` entry point): the
 * declarations live per domain under `signal/`.
 */
export * from './signal/bones.js';
export * from './signal/quaternion.js';
export * from './signal/pose.js';
export * from './signal/ports.js';
export * from './signal/nodeClass.js';
export * from './signal/descriptor.js';
export * from './signal/nodeKindMeta.js';
export * from './signal/graphUpgrades.js';
