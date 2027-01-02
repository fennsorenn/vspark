/**
 * The mesh's Ed25519 signatures by node:crypto instead of JavaScript: same
 * keys, same signatures, several times faster (`MeshPeerConfig.signatures`).
 */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from 'node:crypto';
import type { KeyPair, SignatureScheme } from '@fennsorenn/mesh';

// The DER headers of a raw 32 byte key.
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');

export const nodeEd25519: SignatureScheme = {
  alg: 'ed25519',
  generate: () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    return {
      public: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32),
      secret: privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32),
    };
  },
  sign: (message, secret) =>
    sign(
      null,
      message,
      createPrivateKey({
        key: Buffer.concat([PKCS8, secret]),
        format: 'der',
        type: 'pkcs8',
      })
    ),
  verify: (signature, message, key) =>
    verify(
      null,
      message,
      createPublicKey({
        key: Buffer.concat([SPKI, key]),
        format: 'der',
        type: 'spki',
      }),
      signature
    ),
};

/** A new key pair, as the text the mesh takes (`identity.keys`). */
export function newMeshKeys(): KeyPair {
  const { public: pub, secret } = nodeEd25519.generate();
  const text = (b: Uint8Array) =>
    `${nodeEd25519.alg}:${Buffer.from(b).toString('base64url')}`;
  return { public: text(pub), secret: text(secret) };
}
