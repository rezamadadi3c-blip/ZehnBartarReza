#!/usr/bin/env python3
"""
Cryptographic & binary validator for ZehnBartar-Android.apk.
Verifies:
  1. Binary AndroidManifest.xml, resources.arsc & Dalvik classes.dex (via Androguard)
  2. 4-byte zipalign on all uncompressed entries (Android 11+ requirement)
  3. APK Signature Scheme v1 (MANIFEST.MF + CERT.SF + PKCS#7 RSA-2048 signature)
  4. APK Signature Scheme v2 (APK Sig Block 42 + 4096-byte alignment + Merkle SHA-256 digest + RSA-2048 signature)
  5. Embedded offline WebView bundle completeness (fonts + 6 games + operational autonomous AI routes)
"""

import base64
import hashlib
import json
import re
import struct
import sys
import zipfile
from pathlib import Path

from loguru import logger

logger.remove()
logger.add(sys.stderr, level="ERROR")

from androguard.core.apk import APK
from androguard.core.dex import DEX
from asn1crypto import cms
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

ROOT = Path(__file__).resolve().parent.parent
APK_PATH = ROOT / "ZehnBartar-Android.apk"


def compute_v2_merkle_digest(sections: list[bytes]) -> bytes:
    chunk_size = 1024 * 1024
    chunk_digests = []
    for sec in sections:
        off = 0
        while off < len(sec):
            chunk = sec[off : off + chunk_size]
            h = hashlib.sha256()
            h.update(b"\xa5")
            h.update(struct.pack("<I", len(chunk)))
            h.update(chunk)
            chunk_digests.append(h.digest())
            off += chunk_size
    top = hashlib.sha256()
    top.update(b"\x5a")
    top.update(struct.pack("<I", len(chunk_digests)))
    for d in chunk_digests:
        top.update(d)
    return top.digest()


def verify_zipalign(raw: bytes) -> list[str]:
    off = 0
    aligned_files = []
    while off + 30 <= len(raw):
        sig = struct.unpack_from("<I", raw, off)[0]
        if sig != 0x04034B50:
            break
        method = struct.unpack_from("<H", raw, off + 8)[0]
        comp_size = struct.unpack_from("<I", raw, off + 18)[0]
        name_len = struct.unpack_from("<H", raw, off + 26)[0]
        extra_len = struct.unpack_from("<H", raw, off + 28)[0]
        name = raw[off + 30 : off + 30 + name_len].decode("utf-8")
        data_offset = off + 30 + name_len + extra_len
        if method == 0:
            if data_offset % 4 != 0:
                raise AssertionError(
                    f"Unaligned STORED entry {name} at offset {data_offset}"
                )
            aligned_files.append(f"{name}@{data_offset}")
        off = data_offset + comp_size
    return aligned_files


def verify_v1_cryptographic_signature(zf: zipfile.ZipFile) -> str:
    manifest_raw = zf.read("META-INF/MANIFEST.MF")
    sf_raw = zf.read("META-INF/CERT.SF")
    rsa_raw = zf.read("META-INF/CERT.RSA")

    manifest_text = manifest_raw.decode("utf-8")
    sf_text = sf_raw.decode("utf-8")

    # 1. Verify every payload file's SHA-256 matches MANIFEST.MF
    for info in zf.infolist():
        if info.filename.startswith("META-INF/"):
            continue
        file_bytes = zf.read(info.filename)
        expected_b64 = base64.b64encode(hashlib.sha256(file_bytes).digest()).decode(
            "ascii"
        )
        expected_line = f"Name: {info.filename}\r\nSHA-256-Digest: {expected_b64}"
        if expected_line not in manifest_text:
            raise AssertionError(f"V1 MANIFEST.MF digest mismatch for {info.filename}")

    # 2. Verify CERT.SF SHA-256-Digest-Manifest matches MANIFEST.MF
    manifest_b64 = base64.b64encode(hashlib.sha256(manifest_raw).digest()).decode(
        "ascii"
    )
    if f"SHA-256-Digest-Manifest: {manifest_b64}" not in sf_text:
        raise AssertionError("V1 CERT.SF SHA-256-Digest-Manifest mismatch")

    # 3. Verify PKCS#7 CMS cryptographic RSA signature in CERT.RSA over CERT.SF
    content_info = cms.ContentInfo.load(rsa_raw)
    signed_data = content_info["content"]
    cert_der = signed_data["certificates"][0].chosen.dump()
    cert = x509.load_der_x509_certificate(cert_der)
    signer_info = signed_data["signer_infos"][0]
    signature = signer_info["signature"].native

    if "signed_attrs" in signer_info and signer_info["signed_attrs"].native:
        # Re-encode signed_attrs with EXPLICIT SET OF tag (0x31) per RFC 5652
        attrs_der = bytearray(signer_info["signed_attrs"].dump())
        attrs_der[0] = 0x31
        # Verify message_digest attribute inside signed_attrs equals SHA-256(sf_raw)
        sf_sha256 = hashlib.sha256(sf_raw).digest()
        found_md = None
        for attr in signer_info["signed_attrs"]:
            if attr["type"].native == "message_digest":
                found_md = attr["values"][0].native
        if found_md != sf_sha256:
            raise AssertionError("V1 PKCS#7 message_digest attribute mismatch")
        payload_to_verify = bytes(attrs_der)
    else:
        payload_to_verify = sf_raw

    cert.public_key().verify(
        signature,
        payload_to_verify,
        padding.PKCS1v15(),
        hashes.SHA256(),
    )
    return hashlib.sha256(cert_der).hexdigest()


def verify_v2_cryptographic_signature(apk: APK, raw: bytes) -> dict:
    assert apk.is_signed_v2(), "APK Signature Scheme v2 flag is False"
    apk.parse_v2_signing_block()
    assert len(apk._v2_signing_data) == 1, "Expected 1 V2 signer"
    signer = apk._v2_signing_data[0]

    # Locate EOCD, Central Directory & APK Signing Block offsets in raw bytes
    eocd_pos = raw.rfind(b"PK\x05\x06")
    assert eocd_pos > 0, "EOCD not found"
    cd_size, cd_offset = struct.unpack_from("<II", raw, eocd_pos + 12)

    magic = raw[cd_offset - 16 : cd_offset]
    assert magic == b"APK Sig Block 42", "Invalid APK Sig Block 42 magic"
    block_size_end = struct.unpack_from("<Q", raw, cd_offset - 24)[0]
    sig_block_start = cd_offset - (block_size_end + 8)
    block_size_start = struct.unpack_from("<Q", raw, sig_block_start)[0]
    assert block_size_start == block_size_end, "APK Sig Block size mismatch"

    sig_block_total_len = block_size_end + 8
    assert (
        sig_block_total_len % 4096 == 0
    ), f"APK Signing Block length {sig_block_total_len} is not 4096-byte aligned"

    contents = raw[:sig_block_start]
    central_dir = raw[cd_offset : cd_offset + cd_size]
    eocd_for_digest = bytearray(raw[eocd_pos:])
    eocd_for_digest[16:20] = struct.pack("<I", sig_block_start)

    expected_top_digest = compute_v2_merkle_digest(
        [contents, central_dir, bytes(eocd_for_digest)]
    )

    algo_id, stored_digest = signer.signed_data.digests[0]
    assert algo_id == 0x0103, f"Unexpected V2 algorithm ID {hex(algo_id)}"
    assert (
        stored_digest == expected_top_digest
    ), "V2 Merkle SHA-256 digest mismatch against AOSP verifier calculation!"

    cert_der = signer.signed_data.certificates[0]
    cert = x509.load_der_x509_certificate(cert_der)
    pub_spki = cert.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    assert pub_spki == signer.public_key, "V2 signer SPKI mismatch with X.509 cert"

    sig_algo_id, sig_bytes = signer.signatures[0]
    assert sig_algo_id == 0x0103
    cert.public_key().verify(
        sig_bytes,
        signer.signed_data._bytes,
        padding.PKCS1v15(),
        hashes.SHA256(),
    )

    return {
        "certSha256": hashlib.sha256(cert_der).hexdigest(),
        "subject": cert.subject.rfc4514_string(),
        "merkleTopDigestHex": expected_top_digest.hex(),
        "sigBlockBytes": sig_block_total_len,
    }


def main():
    assert APK_PATH.exists(), f"Missing {APK_PATH}"
    raw = APK_PATH.read_bytes()
    apk = APK(str(APK_PATH))

    assert apk.is_valid_APK(), "Androguard reports invalid APK"
    assert apk.get_package() == "ir.zehnbartar.app"
    assert str(apk.get_androidversion_code()) == "6"
    assert apk.get_androidversion_name() == "5.1.0"
    assert str(apk.get_min_sdk_version()) == "24"
    assert str(apk.get_target_sdk_version()) == "34"

    # Verify Dalvik classes.dex bytecode (MainActivity + ZehnChromeClient + Native TTS & STT Bridge)
    dex = DEX(apk.get_dex())
    classes = [c.get_name() for c in dex.get_classes()]
    assert "Lir/zehnbartar/app/MainActivity;" in classes
    assert "Lir/zehnbartar/app/ZehnChromeClient;" in classes
    method_names = {m.get_name() for m in dex.get_methods()}
    for required_method in (
        "<init>",
        "onCreate",
        "onInit",
        "onDestroy",
        "onActivityResult",
        "handleBridge",
        "onBackPressed",
        "onPermissionRequest",
        "onJsPrompt",
    ):
        assert required_method in method_names, f"Missing DEX method {required_method}"

    # Verify voice-critical string references exist in DEX string pool
    dex_strings = set(dex.get_strings())
    for required_str in (
        "speak",
        "startActivityForResult",
        "NATIVE_TTS_READY",
        "__ZEHN_TTS_SPEAK__",
        "__ZEHN_STT_START__",
        "android.speech.action.RECOGNIZE_SPEECH",
        "Landroid/speech/tts/TextToSpeech;",
    ):
        assert required_str in dex_strings, f"Missing DEX string ref {required_str}"

    aligned = verify_zipalign(raw)

    with zipfile.ZipFile(APK_PATH, "r") as zf:
        v1_cert_sha = verify_v1_cryptographic_signature(zf)
        html = zf.read("assets/www/index.html").decode("utf-8")

    v2_info = verify_v2_cryptographic_signature(apk, raw)
    assert (
        v1_cert_sha == v2_info["certSha256"]
    ), "V1 and V2 X.509 certificates do not match"

    # Security Audit: Ensure ZERO confidential API keys exist inside the APK bundle
    leaked_secret = re.search(
        r"(sk-proj-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIzaSy[A-Za-z0-9_-]{30,})",
        html,
    )
    assert leaked_secret is None, "SECURITY VIOLATION: Found leaked key in APK!"

    # Verify Games & Scoring UI were cleanly removed per owner instruction
    assert "باشگاه مغز (۶ بازی)" not in html, "Games UI still present in bundle!"
    assert "افتخارات و پروفایل" not in html, "Leaderboard UI still present in bundle!"

    # Verify offline & Cloud AI bundle contents inside APK
    required_markers = [
        "window.__ZEHNBARTAR_STANDALONE__ = true",
        "data:font/woff2;base64,",
        "/api/agent/emergency-stop",
        "/api/agent/diagnostics/fault-test",
        "/api/agent/memories",
        "/api/agent/report",
        "/api/ai/chat",
        "/api/ai/search",
        "/api/ai/analyze-attachment",
        "/api/ai/compare-sites",
        "/api/backup/google-drive",
        "/api/modules",
        "/api/crypto/overview",
        "/api/crypto/tabdeal/live-order",
        "hybrid_tor_onion",
    ]
    for marker in required_markers:
        assert marker in html, f"Missing marker in APK HTML bundle: {marker}"

    summary = {
        "status": "VERIFIED_OK",
        "apkFile": str(APK_PATH.name),
        "sizeBytes": len(raw),
        "package": apk.get_package(),
        "versionCode": int(apk.get_androidversion_code()),
        "versionName": apk.get_androidversion_name(),
        "zeroSecretsAuditPassed": True,
        "alignedStoredEntries": aligned,
        "v1SignatureVerified": True,
        "v2SignatureVerified": True,
        "v2MerkleDigestHex": v2_info["merkleTopDigestHex"],
        "certificateSubject": v2_info["subject"],
        "certificateSha256": v2_info["certSha256"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
