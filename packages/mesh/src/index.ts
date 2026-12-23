/**
 * @vspark/mesh — schema-agnostic replicated store.
 *
 * In-memory replica + pub/sub on every peer; no durability in the package
 * (durable peers hydrate via `put` and persist via `onCommitted` taps).
 * Design: dev-notes/plans/mesh-sync-refactor.md §8.
 */
export { createMeshPeer, MeshPeer, MeshValue } from './peer.js';
export type {
  MeshPeerConfig,
  MeshStatus,
  MeshIncompatible,
  MeshSubscription,
  UndoEntry,
  UndoStep,
  UndoOp,
  UndoPolicy,
  UndoStatus,
} from './peer.js';
export { Collection } from './collection.js';
export { HOME_MODEL, HOME_RTYPE } from './home.js';
export type { HomeDoc } from './home.js';
export type {
  CollectionConfig,
  RequestOutcome,
  Selector,
  TxOp,
  TxVerdict,
  TxView,
  ValidateContext,
  WriteHandle,
  WriteOpts,
  WriteOutcome,
} from './collection.js';
export { ChannelRegistry, BUILTIN_CHANNELS } from './channels.js';
export { projectOp, projectValue, readScope } from './grants.js';
export type { ReadScope } from './grants.js';
export type { ChannelProps } from './channels.js';
export { Replica } from './replica.js';
export type { AppliedChange, ApplyMeta, DocState } from './replica.js';
export { HlcClock } from './clock.js';
export type {
  MeshTransport,
  PeerDirectory,
  PeerLink,
  TransportHandlers,
} from './transport.js';
export { encode, MESH_PROTOCOL } from './wire.js';
export type {
  AckMsg,
  BlobCancelMsg,
  BlobErrMsg,
  BlobGetMsg,
  BlobMoreMsg,
  VersionMsg,
  DocOp,
  MeshMessage,
  OpEnvelope,
  RosterMsg,
  SignalMsg,
  SubscribeMsg,
  SubOkMsg,
  SubscriptionRequest,
  TxMsg,
  EvictMsg,
} from './wire.js';
export {
  BlobError,
  BlobObjectStore,
  LruStore,
  MemoryBlobStore,
  blobSource,
  bytesSource,
  createSha256,
  MAX_INLINE_BLOB_BYTES,
  collectBlobRefs,
  isBlobRef,
  sha256Hex,
  BLOB_CHUNK_BYTES,
  MAX_BLOB_BYTES,
} from './blobs.js';
export type {
  BlobRef,
  BlobSource,
  BlobStat,
  BlobStore,
  BlobWriter,
  EnsureOptions,
  Hasher,
  MeshBlobs,
  StoredBlob,
} from './blobs.js';
export { createLoopbackPair } from './loopback.js';
export type { LoopbackPair } from './loopback.js';
export { deepEqual, flattenToLeaves, getPath, setPath } from './paths.js';
// Re-exported for convenience — the grant/subscription model is shared.
export {
  compareHLC,
  type Grant,
  type HLC,
  type Subscription,
} from '@vspark/shared/sync';
