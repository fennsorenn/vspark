/** Mesh blob references. Re-exported from `types.ts`. */

/** A reference to bytes held on the mesh (`@fennsorenn/mesh` blobs): documents
 *  carry this value, and a peer fetches the bytes by hash. */
export interface BlobRefValue {
  /** sha256 of the bytes, lowercase hex. */
  $blob: string;
  mime: string;
  size: number;
}
