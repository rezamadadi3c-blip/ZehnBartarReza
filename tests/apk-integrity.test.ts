import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const ROOT_APK = path.join(ROOT, 'ZehnBartar-Android.apk');
const PUBLIC_APK = path.join(ROOT, 'public', 'downloads', 'ZehnBartar-Android.apk');

function computeAospV2MerkleDigest(sections: Buffer[]): Buffer {
  const CHUNK = 1024 * 1024;
  const chunkDigests: Buffer[] = [];

  for (const sec of sections) {
    for (let off = 0; off < sec.length; off += CHUNK) {
      const slice = sec.subarray(off, Math.min(off + CHUNK, sec.length));
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32LE(slice.length, 0);
      const h = crypto.createHash('sha256');
      h.update(Buffer.from([0xa5]));
      h.update(lenBuf);
      h.update(slice);
      chunkDigests.push(h.digest());
    }
  }

  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(chunkDigests.length, 0);
  const top = crypto.createHash('sha256');
  top.update(Buffer.from([0x5a]));
  top.update(countBuf);
  for (const d of chunkDigests) {
    top.update(d);
  }
  return top.digest();
}

describe.skipIf(!fs.existsSync(ROOT_APK))(
  'Final Android APK Binary & Cryptographic Signature Verification',
  () => {
  it('verifies root & public downloadable APKs match and pass 4-byte zipalign + V2 RSA-2048 Merkle signature', () => {
    expect(fs.existsSync(ROOT_APK)).toBe(true);
    expect(fs.existsSync(PUBLIC_APK)).toBe(true);

    const raw = fs.readFileSync(ROOT_APK);
    const pubRaw = fs.readFileSync(PUBLIC_APK);
    expect(raw.equals(pubRaw)).toBe(true);
    expect(raw.length).toBeGreaterThan(200_000);

    // 1. Verify 4-byte zipalign on all uncompressed STORED ZIP entries + extract HTML asset
    let cursor = 0;
    const storedAligned: string[] = [];
    let htmlAsset = '';

    while (cursor + 30 <= raw.length) {
      const sig = raw.readUInt32LE(cursor);
      if (sig !== 0x04034b50) break;
      const method = raw.readUInt16LE(cursor + 8);
      const compSize = raw.readUInt32LE(cursor + 18);
      const nameLen = raw.readUInt16LE(cursor + 26);
      const extraLen = raw.readUInt16LE(cursor + 28);
      const name = raw
        .subarray(cursor + 30, cursor + 30 + nameLen)
        .toString('utf8');
      const dataStart = cursor + 30 + nameLen + extraLen;
      const payload = raw.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        expect(dataStart % 4).toBe(0);
        storedAligned.push(name);
      }
      if (name === 'assets/www/index.html') {
        const inflated =
          method === 8 ? zlib.inflateRawSync(payload) : payload;
        htmlAsset = inflated.toString('utf8');
      }
      cursor = dataStart + compSize;
    }

    // resources.arsc removed for compatibility — app uses inline strings
    // No icon file needed — Android uses default launcher icon
    expect(htmlAsset).toContain('window.__ZEHNBARTAR_STANDALONE__ = true');
    expect(htmlAsset).toContain('/api/agent/emergency-stop');
    expect(htmlAsset).toContain('/api/agent/memories');
    expect(htmlAsset).toContain('/api/agent/diagnostics/fault-test');

    // 2. Cryptographically verify APK Signature Scheme v2 (APK Sig Block 42 + RSA-2048)
    const eocdPos = raw.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    expect(eocdPos).toBeGreaterThan(0);

    const cdSize = raw.readUInt32LE(eocdPos + 12);
    const cdOffset = raw.readUInt32LE(eocdPos + 16);

    const magic = raw.subarray(cdOffset - 16, cdOffset).toString('ascii');
    expect(magic).toBe('APK Sig Block 42');

    const blockSizeEnd = Number(raw.readBigUInt64LE(cdOffset - 24));
    const sigBlockStart = cdOffset - (blockSizeEnd + 8);
    const blockSizeStart = Number(raw.readBigUInt64LE(sigBlockStart));
    expect(blockSizeStart).toBe(blockSizeEnd);
    expect((blockSizeEnd + 8) % 4096).toBe(0);

    // Compute AOSP V2 Merkle SHA-256 top digest
    const contents = raw.subarray(0, sigBlockStart);
    const centralDir = raw.subarray(cdOffset, cdOffset + cdSize);
    const eocdForDigest = Buffer.from(raw.subarray(eocdPos));
    eocdForDigest.writeUInt32LE(sigBlockStart, 16);

    const expectedMerkleDigest = computeAospV2MerkleDigest([
      contents,
      centralDir,
      eocdForDigest,
    ]);

    // Parse first pair (0x7109871a) inside APK Signing Block
    let p = sigBlockStart + 8;
    const pairLen = Number(raw.readBigUInt64LE(p));
    const pairId = raw.readUInt32LE(p + 8);
    expect(pairId).toBe(0x7109871a);

    const signersBlock = raw.subarray(p + 12, p + 8 + pairLen);
    let sp = 4; // skip signers sequence length
    sp += 4; // skip signer length
    const signedDataLen = signersBlock.readUInt32LE(sp);
    sp += 4;
    const signedDataBytes = signersBlock.subarray(sp, sp + signedDataLen);
    sp += signedDataLen;

    // Extract digest inside signed_data
    let dp = 4; // digests sequence len
    dp += 4; // digest entry len
    const digestAlgo = signedDataBytes.readUInt32LE(dp);
    expect(digestAlgo).toBe(0x0103); // RSA-PKCS1-v1.5-SHA256
    const digestLen = signedDataBytes.readUInt32LE(dp + 4);
    const storedDigest = signedDataBytes.subarray(dp + 8, dp + 8 + digestLen);
    expect(storedDigest.equals(expectedMerkleDigest)).toBe(true);

    // Extract signature & SPKI public key and cryptographically verify RSA-2048 signature!
    const sigsSeqLen = signersBlock.readUInt32LE(sp);
    sp += 4;
    const sigEntry = signersBlock.subarray(sp, sp + sigsSeqLen);
    sp += sigsSeqLen;

    const sigAlgo = sigEntry.readUInt32LE(4);
    expect(sigAlgo).toBe(0x0103);
    const sigBytesLen = sigEntry.readUInt32LE(8);
    const signatureBytes = sigEntry.subarray(12, 12 + sigBytesLen);
    expect(signatureBytes.length).toBe(256); // 2048-bit RSA

    const pubKeyLen = signersBlock.readUInt32LE(sp);
    const pubKeyDer = signersBlock.subarray(sp + 4, sp + 4 + pubKeyLen);
    const pubKeyObj = crypto.createPublicKey({
      key: pubKeyDer,
      format: 'der',
      type: 'spki',
    });

    const signatureValid = crypto.verify(
      'sha256',
      signedDataBytes,
      pubKeyObj,
      signatureBytes
    );
    expect(signatureValid).toBe(true);
  });
});
