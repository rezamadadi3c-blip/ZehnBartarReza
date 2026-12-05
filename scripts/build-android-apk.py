#!/usr/bin/env python3
"""
Builds a standalone, offline-ready, V1 + V2 signed Android APK (ZehnBartar-Android.apk)
and standalone HTML bundle from the built Vite client (dist/client).
"""

import base64
import datetime
import hashlib
import io
import os
import re
import struct
import zlib
from pathlib import Path

from PIL import Image, ImageDraw
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import pkcs7
from cryptography.x509.oid import NameOID

ROOT = Path(__file__).resolve().parent.parent
DIST_CLIENT = ROOT / "dist" / "client"
OUTPUT_DIR = ROOT / "public" / "downloads"
APK_FILENAME = "ZehnBartar-Android.apk"


# ==============================================================================
# 1. BUILD SELF-CONTAINED OFFLINE HTML FOR ANDROID WEBVIEW
# ==============================================================================
def build_self_contained_html() -> bytes:
    assets_dir = DIST_CLIENT / "assets"
    css_files = sorted(assets_dir.glob("*.css"))
    js_files = sorted(assets_dir.glob("*.js"))

    if not css_files or not js_files:
        raise RuntimeError("Run `npm run build` before building the Android APK.")

    css_text = "\n".join(p.read_text("utf-8") for p in css_files)

    # Inline woff2 fonts as data URLs so Persian Vazirmatn font works 100% offline in WebView
    def replace_font_url(match: re.Match) -> str:
        raw_url = match.group(1).strip("'\"")
        font_name = raw_url.split("/")[-1]
        font_path = assets_dir / font_name
        if font_path.exists():
            b64 = base64.b64encode(font_path.read_bytes()).decode("ascii")
            return f"url(data:font/woff2;base64,{b64})"
        return match.group(0)

    css_text = re.sub(r"url\(([^)]+\.woff2)\)", replace_font_url, css_text)

    js_text = "\n".join(p.read_text("utf-8") for p in js_files)
    # Escape closing script tags inside JS string literals safely
    js_safe = js_text.replace("</script>", "<\\/script>")

    html = f"""<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#080c16" />
    <title>ذهن برتر | نسخه اندروید</title>
    <style>{css_text}</style>
    <script>window.__ZEHNBARTAR_STANDALONE__ = true;</script>
  </head>
  <body class="antialiased selection:bg-indigo-500/30 selection:text-indigo-200">
    <div id="root"></div>
    <script>{js_safe}</script>
  </body>
</html>
"""
    return html.encode("utf-8")


# ==============================================================================
# 2. GENERATE CRISP LAUNCHER ICON PNG
# ==============================================================================
def build_launcher_icon_png(size: int = 192) -> bytes:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Smooth diagonal gradient rounded rectangle
    grad = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gpx = grad.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2.0 * (size - 1))
            if t < 0.5:
                u = t * 2.0
                r = int(79 * (1 - u) + 124 * u)
                g = int(70 * (1 - u) + 58 * u)
                b = int(229 * (1 - u) + 237 * u)
            else:
                u = (t - 0.5) * 2.0
                r = int(124 * (1 - u) + 6 * u)
                g = int(58 * (1 - u) + 182 * u)
                b = int(237 * (1 - u) + 212 * u)
            gpx[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    radius = int(size * 0.23)
    mdraw.rounded_rectangle([4, 4, size - 5, size - 5], radius=radius, fill=255)
    img.paste(grad, (0, 0), mask)

    # Stylized symmetrical brain hemispheres & neural nodes
    cx, cy = size // 2, size // 2
    s = size / 128.0

    # Left & right hemisphere lobes
    lobes = [
        (46, 46, 18),
        (40, 66, 20),
        (48, 84, 17),
        (82, 46, 18),
        (88, 66, 20),
        (80, 84, 17),
    ]
    for lx, ly, lr in lobes:
        x0 = int((lx - lr) * s)
        y0 = int((ly - lr) * s)
        x1 = int((lx + lr) * s)
        y1 = int((ly + lr) * s)
        draw.ellipse([x0, y0, x1, y1], fill=(255, 255, 255, 238))

    # Central fissure line
    draw.rounded_rectangle(
        [int(62 * s), int(30 * s), int(66 * s), int(98 * s)],
        radius=int(2 * s),
        fill=(79, 70, 229, 255),
    )

    # Neural circuit connections & nodes
    nodes = [(48, 52), (80, 52), (44, 74), (84, 74), (64, 63)]
    edges = [(0, 4), (1, 4), (0, 2), (1, 3), (2, 4), (3, 4)]
    for i, j in edges:
        p1 = (int(nodes[i][0] * s), int(nodes[i][1] * s))
        p2 = (int(nodes[j][0] * s), int(nodes[j][1] * s))
        draw.line([p1, p2], fill=(79, 70, 229, 255), width=max(2, int(3 * s)))

    for nx, ny in nodes:
        r_node = max(3, int(4.5 * s))
        draw.ellipse(
            [int(nx * s) - r_node, int(ny * s) - r_node, int(nx * s) + r_node, int(ny * s) + r_node],
            fill=(6, 182, 212, 255),
            outline=(79, 70, 229, 255),
            width=max(1, int(1.5 * s)),
        )

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ==============================================================================
# 3. BUILD VALID BINARY ANDROID RESOURCES.ARSC (UTF-8 String Pool)
# ==============================================================================
def encode_utf8_len(val: int) -> bytes:
    if val >= 0x80:
        return bytes([((val >> 8) & 0x7F) | 0x80, val & 0xFF])
    return bytes([val])


def build_string_pool_utf16(strings: list[str]) -> bytes:
    offsets = []
    encoded_blobs = []
    cur = 0
    for s in strings:
        offsets.append(cur)
        u16 = s.encode("utf-16-le")
        char_len = len(u16) // 2
        if char_len >= 0x8000:
            header = struct.pack("<HH", 0x8000 | (char_len >> 16), char_len & 0xFFFF)
        else:
            header = struct.pack("<H", char_len)
        blob = header + u16 + b"\x00\x00"
        encoded_blobs.append(blob)
        cur += len(blob)

    strings_data = b"".join(encoded_blobs)
    while len(strings_data) % 4 != 0:
        strings_data += b"\x00"

    header_size = 28
    offsets_bytes = b"".join(struct.pack("<I", o) for o in offsets)
    strings_start = header_size + len(offsets_bytes)
    total_size = strings_start + len(strings_data)

    header = struct.pack(
        "<HHIIIIII",
        0x0001,  # RES_STRING_POOL_TYPE
        header_size,
        total_size,
        len(strings),
        0,  # styleCount
        0,  # flags (UTF-16)
        strings_start,
        0,  # stylesStart
    )
    return header + offsets_bytes + strings_data


def build_resources_arsc() -> bytes:
    # Global string pool:
    # 0: "res/drawable/ic_launcher.png"
    # 1: "ذهن برتر"
    global_pool = build_string_pool_utf16(["res/drawable/ic_launcher.png", "ذهن برتر"])

    # Type strings: 0 -> "drawable" (id=1), 1 -> "string" (id=2)
    type_pool = build_string_pool_utf16(["drawable", "string"])
    # Key strings: 0 -> "ic_launcher", 1 -> "app_name"
    key_pool = build_string_pool_utf16(["ic_launcher", "app_name"])

    # Type 1: drawable (id=1, count=1)
    type1_spec = struct.pack("<HHIBBHI", 0x0202, 16, 20, 1, 0, 0, 1) + struct.pack("<I", 0)

    # ResTable_type for drawable/ic_launcher -> string ref 0 ("res/drawable/ic_launcher.png")
    config_size = 36
    config_bytes = struct.pack("<I", config_size) + b"\x00" * (config_size - 4)
    type1_header_size = 20 + config_size  # 56
    entry1 = struct.pack("<HH", 8, 0) + struct.pack("<I", 0)  # key=0 ("ic_launcher")
    val1 = struct.pack("<HBBI", 8, 0, 0x03, 0)  # TYPE_STRING -> global_pool[0]
    entries1_start = type1_header_size + 4
    type1_data = entry1 + val1
    type1_total = entries1_start + len(type1_data)
    type1_chunk = (
        struct.pack("<HHIBBHII", 0x0201, type1_header_size, type1_total, 1, 0, 0, 1, entries1_start)
        + config_bytes
        + struct.pack("<I", 0)
        + type1_data
    )

    # Type 2: string (id=2, count=1)
    type2_spec = struct.pack("<HHIBBHI", 0x0202, 16, 20, 2, 0, 0, 1) + struct.pack("<I", 0)
    entry2 = struct.pack("<HH", 8, 0) + struct.pack("<I", 1)  # key=1 ("app_name")
    val2 = struct.pack("<HBBI", 8, 0, 0x03, 1)  # TYPE_STRING -> global_pool[1] ("ذهن برتر")
    type2_data = entry2 + val2
    type2_total = entries1_start + len(type2_data)
    type2_chunk = (
        struct.pack("<HHIBBHII", 0x0201, type1_header_size, type2_total, 2, 0, 0, 1, entries1_start)
        + config_bytes
        + struct.pack("<I", 0)
        + type2_data
    )

    pkg_name = "ir.zehnbartar.app"
    pkg_name_u16 = pkg_name.encode("utf-16-le").ljust(256, b"\x00")
    pkg_header_size = 288  # standard ResTable_package header size (with typeIdOffset)
    type_strings_offset = pkg_header_size
    key_strings_offset = pkg_header_size + len(type_pool)
    pkg_body = type_pool + key_pool + type1_spec + type1_chunk + type2_spec + type2_chunk
    pkg_total_size = pkg_header_size + len(pkg_body)

    pkg_header = (
        struct.pack("<HHII", 0x0200, pkg_header_size, pkg_total_size, 0x7F)
        + pkg_name_u16
        + struct.pack("<IIIII", type_strings_offset, 2, key_strings_offset, 2, 0)
    )
    pkg_chunk = pkg_header + pkg_body

    table_header_size = 12
    table_total_size = table_header_size + len(global_pool) + len(pkg_chunk)
    table_header = struct.pack("<HHII", 0x0002, table_header_size, table_total_size, 1)
    return table_header + global_pool + pkg_chunk


# ==============================================================================
# 4. BUILD BINARY ANDROIDMANIFEST.XML (AXML)
# ==============================================================================
def build_android_manifest_axml() -> bytes:
    ANDROID_NS = "http://schemas.android.com/apk/res/android"

    # Attribute names with android.R.attr resource IDs MUST come first in the string pool!
    attr_defs = [
        ("label", 0x01010001),
        ("icon", 0x01010002),
        ("name", 0x01010003),
        ("exported", 0x01010010),
        ("configChanges", 0x0101001F),
        ("minSdkVersion", 0x0101020C),
        ("versionCode", 0x0101021B),
        ("versionName", 0x0101021C),
        ("targetSdkVersion", 0x01010270),
        ("hardwareAccelerated", 0x010102D3),
        ("supportsRtl", 0x010103AF),
        ("usesCleartextTraffic", 0x010104EC),
    ]

    extra_strings = [
        "android",
        ANDROID_NS,
        "manifest",
        "package",
        "ir.zehnbartar.app",
        "5.1.0",
        "uses-sdk",
        "uses-permission",
        "android.permission.INTERNET",
        "android.permission.RECORD_AUDIO",
        "android.permission.MODIFY_AUDIO_SETTINGS",
        "queries",
        "intent",
        "android.intent.action.TTS_SERVICE",
        "android.speech.action.RECOGNIZE_SPEECH",
        "application",
        "ذهن برتر",
        "activity",
        "ir.zehnbartar.app.MainActivity",
        "intent-filter",
        "action",
        "android.intent.action.MAIN",
        "category",
        "android.intent.category.LAUNCHER",
    ]

    all_strings = [a[0] for a in attr_defs] + extra_strings
    str_idx = {s: i for i, s in enumerate(all_strings)}
    attr_res_map = {a[0]: a[1] for a in attr_defs}

    string_pool_chunk = build_string_pool_utf16(all_strings)

    res_ids_payload = b"".join(struct.pack("<I", a[1]) for a in attr_defs)
    res_map_chunk = struct.pack("<HHI", 0x0180, 8, 8 + len(res_ids_payload)) + res_ids_payload

    NONE = 0xFFFFFFFF
    NS_URI = str_idx[ANDROID_NS]
    NS_PREFIX = str_idx["android"]

    def make_ns_chunk(is_start: bool, line: int) -> bytes:
        chunk_type = 0x0100 if is_start else 0x0101
        return struct.pack("<HHIIII", chunk_type, 16, 24, line, NONE, NS_PREFIX) + struct.pack(
            "<I", NS_URI
        )

    # Attribute tuple: (ns_idx, name_str, raw_str_idx, val_type, val_data)
    def attr_str(ns: int, name: str, val: str):
        idx = str_idx[val]
        return (ns, name, idx, 0x03, idx)

    def attr_int(ns: int, name: str, val: int, vtype: int = 0x10):
        return (ns, name, NONE, vtype, val & 0xFFFFFFFF)

    def attr_bool(ns: int, name: str, val: bool):
        return (ns, name, NONE, 0x12, 0xFFFFFFFF if val else 0)

    def attr_ref(ns: int, name: str, ref_id: int):
        return (ns, name, NONE, 0x01, ref_id)

    def start_elem(tag: str, line: int, attrs: list) -> bytes:
        # Sort attributes with resource IDs in ascending order of resource ID (required by Android ResXMLParser!)
        def sort_key(a):
            name = a[1]
            if a[0] == NS_URI and name in attr_res_map:
                return (0, attr_res_map[name], name)
            return (1, 0, name)

        sorted_attrs = sorted(attrs, key=sort_key)
        attr_bytes = b""
        for ns_i, name, raw_i, vtype, vdata in sorted_attrs:
            attr_bytes += struct.pack(
                "<IIIHBBI",
                ns_i,
                str_idx[name],
                raw_i,
                8,
                0,
                vtype,
                vdata,
            )

        total = 36 + len(attr_bytes)
        return (
            struct.pack(
                "<HHIIIIIHHHHHH",
                0x0102,  # RES_XML_START_ELEMENT_TYPE
                16,
                total,
                line,
                NONE,
                NONE,  # elem ns
                str_idx[tag],
                0x14,  # attributeStart
                0x14,  # attributeSize (20 bytes)
                len(sorted_attrs),
                0,
                0,
                0,
            )
            + attr_bytes
        )

    def end_elem(tag: str, line: int) -> bytes:
        return struct.pack("<HHIIIIII", 0x0103, 16, 24, line, NONE, NONE, str_idx[tag], 0)[:24]

    # Wait: RES_XML_END_ELEMENT_TYPE is exactly 24 bytes: header(16: type, headerSize, size, line, comment) + ns(4) + name(4)!
    def make_end_elem(tag: str, line: int) -> bytes:
        return struct.pack("<HHIIII", 0x0103, 16, 24, line, NONE, NONE) + struct.pack(
            "<I", str_idx[tag]
        )

    xml_nodes = b"".join(
        [
            make_ns_chunk(True, 2),
            start_elem(
                "manifest",
                2,
                [
                    attr_int(NS_URI, "versionCode", 6),
                    attr_str(NS_URI, "versionName", "5.1.0"),
                    attr_str(NONE, "package", "ir.zehnbartar.app"),
                ],
            ),
            start_elem(
                "uses-sdk",
                4,
                [
                    attr_int(NS_URI, "minSdkVersion", 24),
                    attr_int(NS_URI, "targetSdkVersion", 34),
                ],
            ),
            make_end_elem("uses-sdk", 4),
            start_elem(
                "uses-permission",
                5,
                [attr_str(NS_URI, "name", "android.permission.INTERNET")],
            ),
            make_end_elem("uses-permission", 5),
            start_elem(
                "uses-permission",
                6,
                [attr_str(NS_URI, "name", "android.permission.RECORD_AUDIO")],
            ),
            make_end_elem("uses-permission", 6),
            start_elem(
                "uses-permission",
                6,
                [attr_str(NS_URI, "name", "android.permission.MODIFY_AUDIO_SETTINGS")],
            ),
            make_end_elem("uses-permission", 6),
            start_elem("queries", 7, []),
            start_elem("intent", 7, []),
            start_elem(
                "action",
                7,
                [attr_str(NS_URI, "name", "android.intent.action.TTS_SERVICE")],
            ),
            make_end_elem("action", 7),
            make_end_elem("intent", 7),
            start_elem("intent", 7, []),
            start_elem(
                "action",
                7,
                [attr_str(NS_URI, "name", "android.speech.action.RECOGNIZE_SPEECH")],
            ),
            make_end_elem("action", 7),
            make_end_elem("intent", 7),
            make_end_elem("queries", 7),
            start_elem(
                "application",
                7,
                [
                    attr_str(NS_URI, "label", "ذهن برتر"),
                    attr_ref(NS_URI, "icon", 0x7F010000),
                    attr_bool(NS_URI, "hardwareAccelerated", True),
                    attr_bool(NS_URI, "supportsRtl", True),
                    attr_bool(NS_URI, "usesCleartextTraffic", True),
                ],
            ),
            start_elem(
                "activity",
                9,
                [
                    attr_str(NS_URI, "name", "ir.zehnbartar.app.MainActivity"),
                    attr_str(NS_URI, "label", "ذهن برتر"),
                    attr_bool(NS_URI, "exported", True),
                    attr_int(NS_URI, "configChanges", 0x04A0, 0x11),
                ],
            ),
            start_elem("intent-filter", 11, []),
            start_elem(
                "action",
                12,
                [attr_str(NS_URI, "name", "android.intent.action.MAIN")],
            ),
            make_end_elem("action", 12),
            start_elem(
                "category",
                13,
                [attr_str(NS_URI, "name", "android.intent.category.LAUNCHER")],
            ),
            make_end_elem("category", 13),
            make_end_elem("intent-filter", 14),
            make_end_elem("activity", 15),
            make_end_elem("application", 16),
            make_end_elem("manifest", 17),
            make_ns_chunk(False, 17),
        ]
    )

    body = string_pool_chunk + res_map_chunk + xml_nodes
    xml_header = struct.pack("<HHI", 0x0003, 8, 8 + len(body))
    return xml_header + body


# ==============================================================================
# 5. BUILD VALID DALVIK EXECUTABLE (CLASSES.DEX) FOR MAINACTIVITY
# ==============================================================================
def uleb128(value: int) -> bytes:
    out = bytearray()
    while True:
        b = value & 0x7F
        value >>= 7
        if value != 0:
            out.append(b | 0x80)
        else:
            out.append(b)
            break
    return bytes(out)


def build_classes_dex() -> bytes:
    strings = sorted(
        [
            "<init>",
            "CANCELLED",
            "I",
            "II",
            "IL",
            "ILILL",
            "IR",
            "L",
            "LI",
            "LL",
            "LLL",
            "Landroid/app/Activity;",
            "Landroid/content/Context;",
            "Landroid/content/Intent;",
            "Landroid/os/Bundle;",
            "Landroid/speech/tts/TextToSpeech$OnInitListener;",
            "Landroid/speech/tts/TextToSpeech;",
            "Landroid/view/View;",
            "Landroid/webkit/JsPromptResult;",
            "Landroid/webkit/PermissionRequest;",
            "Landroid/webkit/WebChromeClient;",
            "Landroid/webkit/WebSettings;",
            "Landroid/webkit/WebView;",
            "Landroid/webkit/WebViewClient;",
            "Lir/zehnbartar/app/MainActivity;",
            "Lir/zehnbartar/app/ZehnChromeClient;",
            "Ljava/lang/CharSequence;",
            "Ljava/lang/Object;",
            "Ljava/lang/String;",
            "Ljava/lang/Throwable;",
            "Ljava/util/ArrayList;",
            "Ljava/util/Locale;",
            "NATIVE_TTS_READY",
            "NATIVE_V5_1",
            "NO_TTS",
            "OK",
            "PENDING",
            "RESULT:",
            "STARTED",
            "UNAVAILABLE",
            "V",
            "VI",
            "VIIL",
            "VL",
            "VLI",
            "VLL",
            "VZ",
            "Z",
            "ZI",
            "ZL",
            "ZLLLLL",
            "[Ljava/lang/String;",
            "__ZEHN_",
            "__ZEHN_BRIDGE_PING__",
            "__ZEHN_STT_POLL__",
            "__ZEHN_STT_START__",
            "__ZEHN_TTS_SPEAK__",
            "__ZEHN_TTS_STOP__",
            "activity",
            "android.permission.RECORD_AUDIO",
            "android.speech.action.RECOGNIZE_SPEECH",
            "android.speech.extra.LANGUAGE",
            "android.speech.extra.LANGUAGE_MODEL",
            "android.speech.extra.RESULTS",
            "ar",
            "canGoBack",
            "concat",
            "confirm",
            "equals",
            "fa",
            "file:///android_asset/www/index.html",
            "free_form",
            "get",
            "getResources",
            "getSettings",
            "getStringArrayListExtra",
            "goBack",
            "grant",
            "handleBridge",
            "lastVoiceResult",
            "loadUrl",
            "onActivityResult",
            "onBackPressed",
            "onCreate",
            "onDestroy",
            "onInit",
            "onJsPrompt",
            "onPermissionRequest",
            "putExtra",
            "requestPermissions",
            "requestWindowFeature",
            "setAllowContentAccess",
            "setAllowFileAccess",
            "setAllowFileAccessFromFileURLs",
            "setAllowUniversalAccessFromFileURLs",
            "setBackgroundColor",
            "setContentView",
            "setDatabaseEnabled",
            "setDomStorageEnabled",
            "setJavaScriptEnabled",
            "setLanguage",
            "setMediaPlaybackRequiresUserGesture",
            "setWebChromeClient",
            "setWebViewClient",
            "shutdown",
            "size",
            "speak",
            "startActivityForResult",
            "startsWith",
            "stop",
            "tts",
            "ttsReady",
            "webView",
            "zehn_utt",
        ]
    )
    s_idx = {s: i for i, s in enumerate(strings)}

    type_descriptors = sorted(
        [
            "I",
            "Landroid/app/Activity;",
            "Landroid/content/Context;",
            "Landroid/content/Intent;",
            "Landroid/os/Bundle;",
            "Landroid/speech/tts/TextToSpeech$OnInitListener;",
            "Landroid/speech/tts/TextToSpeech;",
            "Landroid/view/View;",
            "Landroid/webkit/JsPromptResult;",
            "Landroid/webkit/PermissionRequest;",
            "Landroid/webkit/WebChromeClient;",
            "Landroid/webkit/WebSettings;",
            "Landroid/webkit/WebView;",
            "Landroid/webkit/WebViewClient;",
            "Lir/zehnbartar/app/MainActivity;",
            "Lir/zehnbartar/app/ZehnChromeClient;",
            "Ljava/lang/CharSequence;",
            "Ljava/lang/Object;",
            "Ljava/lang/String;",
            "Ljava/lang/Throwable;",
            "Ljava/util/ArrayList;",
            "Ljava/util/Locale;",
            "V",
            "Z",
            "[Ljava/lang/String;",
        ],
        key=lambda d: s_idx[d],
    )
    t_idx = {d: i for i, d in enumerate(type_descriptors)}

    # Protos: (shorty, return_type, [param_types])
    raw_protos = [
        ("V", "V", []),
        ("VI", "V", ["I"]),
        ("VZ", "V", ["Z"]),
        ("VL", "V", ["Landroid/content/Context;"]),
        ("VLL", "V", ["Landroid/content/Context;", "Landroid/speech/tts/TextToSpeech$OnInitListener;"]),
        ("VL", "V", ["Landroid/os/Bundle;"]),
        ("VL", "V", ["Landroid/view/View;"]),
        ("VL", "V", ["Landroid/webkit/PermissionRequest;"]),
        ("VL", "V", ["Landroid/webkit/WebChromeClient;"]),
        ("VL", "V", ["Landroid/webkit/WebViewClient;"]),
        ("VL", "V", ["Lir/zehnbartar/app/MainActivity;"]),
        ("VL", "V", ["Ljava/lang/String;"]),
        ("VLL", "V", ["Ljava/lang/String;", "Ljava/lang/String;"]),
        ("VL", "V", ["[Ljava/lang/String;"]),
        ("VLI", "V", ["[Ljava/lang/String;", "I"]),
        ("VLI", "V", ["Landroid/content/Intent;", "I"]),
        ("VIIL", "V", ["I", "I", "Landroid/content/Intent;"]),
        ("I", "I", []),
        ("IL", "I", ["Ljava/util/Locale;"]),
        ("ILILL", "I", ["Ljava/lang/CharSequence;", "I", "Landroid/os/Bundle;", "Ljava/lang/String;"]),
        ("L", "Landroid/webkit/WebSettings;", []),
        ("L", "[Ljava/lang/String;", []),
        ("LI", "Ljava/lang/Object;", ["I"]),
        ("LL", "Ljava/util/ArrayList;", ["Ljava/lang/String;"]),
        ("LL", "Ljava/lang/String;", ["Ljava/lang/String;"]),
        ("LLL", "Ljava/lang/String;", ["Ljava/lang/String;", "Ljava/lang/String;"]),
        ("LLL", "Landroid/content/Intent;", ["Ljava/lang/String;", "Ljava/lang/String;"]),
        ("Z", "Z", []),
        ("ZI", "Z", ["I"]),
        ("ZL", "Z", ["Ljava/lang/Object;"]),
        ("ZL", "Z", ["Ljava/lang/String;"]),
        (
            "ZLLLLL",
            "Z",
            [
                "Landroid/webkit/WebView;",
                "Ljava/lang/String;",
                "Ljava/lang/String;",
                "Ljava/lang/String;",
                "Landroid/webkit/JsPromptResult;",
            ],
        ),
    ]

    def proto_sort_key(p):
        _, ret, params = p
        return (t_idx[ret], [t_idx[x] for x in params])

    protos = sorted(raw_protos, key=proto_sort_key)
    p_idx = {(ret, tuple(params)): i for i, (_, ret, params) in enumerate(protos)}

    raw_fields = [
        ("Lir/zehnbartar/app/MainActivity;", "Ljava/lang/String;", "lastVoiceResult"),
        ("Lir/zehnbartar/app/MainActivity;", "Landroid/speech/tts/TextToSpeech;", "tts"),
        ("Lir/zehnbartar/app/MainActivity;", "Z", "ttsReady"),
        ("Lir/zehnbartar/app/MainActivity;", "Landroid/webkit/WebView;", "webView"),
        ("Lir/zehnbartar/app/ZehnChromeClient;", "Lir/zehnbartar/app/MainActivity;", "activity"),
    ]
    fields = sorted(raw_fields, key=lambda f: (t_idx[f[0]], s_idx[f[2]], t_idx[f[1]]))
    f_idx = {(f[0], f[2], f[1]): i for i, f in enumerate(fields)}

    raw_methods = [
        # Activity
        ("Landroid/app/Activity;", ("V", ()), "<init>"),
        ("Landroid/app/Activity;", ("V", ("I", "I", "Landroid/content/Intent;")), "onActivityResult"),
        ("Landroid/app/Activity;", ("V", ()), "onBackPressed"),
        ("Landroid/app/Activity;", ("V", ("Landroid/os/Bundle;",)), "onCreate"),
        ("Landroid/app/Activity;", ("V", ()), "onDestroy"),
        ("Landroid/app/Activity;", ("V", ("[Ljava/lang/String;", "I")), "requestPermissions"),
        ("Landroid/app/Activity;", ("Z", ("I",)), "requestWindowFeature"),
        ("Landroid/app/Activity;", ("V", ("Landroid/view/View;",)), "setContentView"),
        ("Landroid/app/Activity;", ("V", ("Landroid/content/Intent;", "I")), "startActivityForResult"),
        # Intent
        ("Landroid/content/Intent;", ("V", ("Ljava/lang/String;",)), "<init>"),
        ("Landroid/content/Intent;", ("Ljava/util/ArrayList;", ("Ljava/lang/String;",)), "getStringArrayListExtra"),
        ("Landroid/content/Intent;", ("Landroid/content/Intent;", ("Ljava/lang/String;", "Ljava/lang/String;")), "putExtra"),
        # TextToSpeech
        ("Landroid/speech/tts/TextToSpeech;", ("V", ("Landroid/content/Context;", "Landroid/speech/tts/TextToSpeech$OnInitListener;")), "<init>"),
        ("Landroid/speech/tts/TextToSpeech;", ("I", ("Ljava/util/Locale;",)), "setLanguage"),
        ("Landroid/speech/tts/TextToSpeech;", ("V", ()), "shutdown"),
        ("Landroid/speech/tts/TextToSpeech;", ("I", ("Ljava/lang/CharSequence;", "I", "Landroid/os/Bundle;", "Ljava/lang/String;")), "speak"),
        ("Landroid/speech/tts/TextToSpeech;", ("I", ()), "stop"),
        # JsPromptResult
        ("Landroid/webkit/JsPromptResult;", ("V", ("Ljava/lang/String;",)), "confirm"),
        # PermissionRequest
        ("Landroid/webkit/PermissionRequest;", ("[Ljava/lang/String;", ()), "getResources"),
        ("Landroid/webkit/PermissionRequest;", ("V", ("[Ljava/lang/String;",)), "grant"),
        # WebChromeClient
        ("Landroid/webkit/WebChromeClient;", ("V", ()), "<init>"),
        # WebSettings
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowContentAccess"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowFileAccess"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowFileAccessFromFileURLs"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowUniversalAccessFromFileURLs"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setDatabaseEnabled"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setDomStorageEnabled"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setJavaScriptEnabled"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setMediaPlaybackRequiresUserGesture"),
        # WebView
        ("Landroid/webkit/WebView;", ("V", ("Landroid/content/Context;",)), "<init>"),
        ("Landroid/webkit/WebView;", ("Z", ()), "canGoBack"),
        ("Landroid/webkit/WebView;", ("Landroid/webkit/WebSettings;", ()), "getSettings"),
        ("Landroid/webkit/WebView;", ("V", ()), "goBack"),
        ("Landroid/webkit/WebView;", ("V", ("Ljava/lang/String;",)), "loadUrl"),
        ("Landroid/webkit/WebView;", ("V", ("I",)), "setBackgroundColor"),
        ("Landroid/webkit/WebView;", ("V", ("Landroid/webkit/WebChromeClient;",)), "setWebChromeClient"),
        ("Landroid/webkit/WebView;", ("V", ("Landroid/webkit/WebViewClient;",)), "setWebViewClient"),
        # WebViewClient
        ("Landroid/webkit/WebViewClient;", ("V", ()), "<init>"),
        # String / ArrayList / Locale
        ("Ljava/lang/String;", ("Ljava/lang/String;", ("Ljava/lang/String;",)), "concat"),
        ("Ljava/lang/String;", ("Z", ("Ljava/lang/Object;",)), "equals"),
        ("Ljava/lang/String;", ("Z", ("Ljava/lang/String;",)), "startsWith"),
        ("Ljava/util/ArrayList;", ("Ljava/lang/Object;", ("I",)), "get"),
        ("Ljava/util/ArrayList;", ("I", ()), "size"),
        ("Ljava/util/Locale;", ("V", ("Ljava/lang/String;",)), "<init>"),
        ("Ljava/util/Locale;", ("V", ("Ljava/lang/String;", "Ljava/lang/String;")), "<init>"),
        # MainActivity
        ("Lir/zehnbartar/app/MainActivity;", ("V", ()), "<init>"),
        ("Lir/zehnbartar/app/MainActivity;", ("Ljava/lang/String;", ("Ljava/lang/String;", "Ljava/lang/String;")), "handleBridge"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ("I", "I", "Landroid/content/Intent;")), "onActivityResult"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ()), "onBackPressed"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ("Landroid/os/Bundle;",)), "onCreate"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ()), "onDestroy"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ("I",)), "onInit"),
        # ZehnChromeClient
        ("Lir/zehnbartar/app/ZehnChromeClient;", ("V", ("Lir/zehnbartar/app/MainActivity;",)), "<init>"),
        (
            "Lir/zehnbartar/app/ZehnChromeClient;",
            (
                "Z",
                (
                    "Landroid/webkit/WebView;",
                    "Ljava/lang/String;",
                    "Ljava/lang/String;",
                    "Ljava/lang/String;",
                    "Landroid/webkit/JsPromptResult;",
                ),
            ),
            "onJsPrompt",
        ),
        ("Lir/zehnbartar/app/ZehnChromeClient;", ("V", ("Landroid/webkit/PermissionRequest;",)), "onPermissionRequest"),
    ]

    methods = sorted(
        raw_methods,
        key=lambda m: (t_idx[m[0]], s_idx[m[2]], p_idx[m[1]]),
    )
    m_idx = {(m[0], m[2], m[1]): i for i, m in enumerate(methods)}

    # 2-pass Dalvik symbolic label assembler (handles 16-bit branch offsets + try/catch)
    def assemble_code(registers: int, ins: int, outs: int, items: list, try_spec=None) -> bytes:
        labels = {}
        pos = 0
        for it in items:
            if isinstance(it, str) and it.startswith(":"):
                labels[it[1:]] = pos
            elif isinstance(it, tuple) and it[0] == "BRANCH":
                pos += 2
            else:
                pos += 1

        words = []
        pos = 0
        for it in items:
            if isinstance(it, str) and it.startswith(":"):
                continue
            elif isinstance(it, tuple) and it[0] == "BRANCH":
                _, op_word, target = it
                rel = labels[target] - pos
                words.append(op_word & 0xFFFF)
                words.append(rel & 0xFFFF)
                pos += 2
            else:
                words.append(int(it) & 0xFFFF)
                pos += 1

        insns_bytes = b"".join(struct.pack("<H", w) for w in words)
        if try_spec is None:
            return struct.pack("<HHHHII", registers, ins, outs, 0, 0, len(words)) + insns_bytes

        start_lbl, end_lbl, catch_lbl, exc_type_desc = try_spec
        start_u = labels[start_lbl]
        count_u = labels[end_lbl] - start_u
        catch_u = labels[catch_lbl]

        pad = b"\x00\x00" if (len(words) % 2 == 1) else b""
        # encoded_catch_handler_list: size=1 (1 byte), then 1 handler with sleb128(1)=0x01, type_idx, addr
        handlers = bytearray()
        handlers.extend(uleb128(1))  # 1 handler in list
        handler_off = len(handlers)
        handlers.append(0x01)        # sleb128(+1): 1 typed catch, no catch-all
        handlers.extend(uleb128(t_idx[exc_type_desc]))
        handlers.extend(uleb128(catch_u))

        try_item = struct.pack("<IHH", start_u, count_u, handler_off)
        return (
            struct.pack("<HHHHII", registers, ins, outs, 1, 0, len(words))
            + insns_bytes
            + pad
            + try_item
            + bytes(handlers)
        )

    def invoke35c(op_lo: int, method_id: int, regs: list) -> list:
        cnt = len(regs)
        r = regs + [0] * (5 - cnt)
        w0 = ((r[4] & 0xF) << 12) | ((cnt & 0xF) << 8) | (op_lo & 0xFF)
        w2 = ((r[3] & 0xF) << 12) | ((r[2] & 0xF) << 8) | ((r[1] & 0xF) << 4) | (r[0] & 0xF)
        return [w0, method_id, w2]

    f_last_voice = f_idx[("Lir/zehnbartar/app/MainActivity;", "lastVoiceResult", "Ljava/lang/String;")]
    f_tts = f_idx[("Lir/zehnbartar/app/MainActivity;", "tts", "Landroid/speech/tts/TextToSpeech;")]
    f_tts_ready = f_idx[("Lir/zehnbartar/app/MainActivity;", "ttsReady", "Z")]
    f_webview = f_idx[("Lir/zehnbartar/app/MainActivity;", "webView", "Landroid/webkit/WebView;")]
    f_zcc_act = f_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "activity", "Lir/zehnbartar/app/MainActivity;")]

    # 1. MainActivity.<init>()V
    m_act_init = m_idx[("Landroid/app/Activity;", "<init>", ("V", ()))]
    code_init = assemble_code(1, 1, 1, [
        *invoke35c(0x70, m_act_init, [0]),
        0x000E,
    ])

    # 2. MainActivity.onBackPressed()V (v2=this)
    m_can_go_back = m_idx[("Landroid/webkit/WebView;", "canGoBack", ("Z", ()))]
    m_go_back = m_idx[("Landroid/webkit/WebView;", "goBack", ("V", ()))]
    m_super_back = m_idx[("Landroid/app/Activity;", "onBackPressed", ("V", ()))]
    code_back = assemble_code(3, 1, 1, [
        0x2054, f_webview,
        ("BRANCH", 0x0038, "super_back"),
        *invoke35c(0x6E, m_can_go_back, [0]),
        0x010A,
        ("BRANCH", 0x0138, "super_back"),
        *invoke35c(0x6E, m_go_back, [0]),
        0x000E,
        ":super_back",
        *invoke35c(0x6F, m_super_back, [2]),
        0x000E,
    ])

    # 3. MainActivity.onCreate(Bundle)V (registers=6: v0..v3, v4=this, v5=bundle)
    m_super_create = m_idx[("Landroid/app/Activity;", "onCreate", ("V", ("Landroid/os/Bundle;",)))]
    m_req_win = m_idx[("Landroid/app/Activity;", "requestWindowFeature", ("Z", ("I",)))]
    m_req_perms = m_idx[("Landroid/app/Activity;", "requestPermissions", ("V", ("[Ljava/lang/String;", "I")))]
    m_tts_ctor = m_idx[("Landroid/speech/tts/TextToSpeech;", "<init>", ("V", ("Landroid/content/Context;", "Landroid/speech/tts/TextToSpeech$OnInitListener;")))]
    m_set_content = m_idx[("Landroid/app/Activity;", "setContentView", ("V", ("Landroid/view/View;",)))]
    m_wv_init = m_idx[("Landroid/webkit/WebView;", "<init>", ("V", ("Landroid/content/Context;",)))]
    m_get_settings = m_idx[("Landroid/webkit/WebView;", "getSettings", ("Landroid/webkit/WebSettings;", ()))]
    m_js = m_idx[("Landroid/webkit/WebSettings;", "setJavaScriptEnabled", ("V", ("Z",)))]
    m_dom = m_idx[("Landroid/webkit/WebSettings;", "setDomStorageEnabled", ("V", ("Z",)))]
    m_db = m_idx[("Landroid/webkit/WebSettings;", "setDatabaseEnabled", ("V", ("Z",)))]
    m_file = m_idx[("Landroid/webkit/WebSettings;", "setAllowFileAccess", ("V", ("Z",)))]
    m_content_acc = m_idx[("Landroid/webkit/WebSettings;", "setAllowContentAccess", ("V", ("Z",)))]
    m_file_urls = m_idx[("Landroid/webkit/WebSettings;", "setAllowFileAccessFromFileURLs", ("V", ("Z",)))]
    m_univ_urls = m_idx[("Landroid/webkit/WebSettings;", "setAllowUniversalAccessFromFileURLs", ("V", ("Z",)))]
    m_media = m_idx[("Landroid/webkit/WebSettings;", "setMediaPlaybackRequiresUserGesture", ("V", ("Z",)))]
    m_bg = m_idx[("Landroid/webkit/WebView;", "setBackgroundColor", ("V", ("I",)))]
    m_wvc_init = m_idx[("Landroid/webkit/WebViewClient;", "<init>", ("V", ()))]
    m_zcc_init = m_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "<init>", ("V", ("Lir/zehnbartar/app/MainActivity;",)))]
    m_set_wvc = m_idx[("Landroid/webkit/WebView;", "setWebViewClient", ("V", ("Landroid/webkit/WebViewClient;",)))]
    m_set_wcc = m_idx[("Landroid/webkit/WebView;", "setWebChromeClient", ("V", ("Landroid/webkit/WebChromeClient;",)))]
    m_load_url = m_idx[("Landroid/webkit/WebView;", "loadUrl", ("V", ("Ljava/lang/String;",)))]

    code_create = assemble_code(6, 2, 3, [
        *invoke35c(0x6F, m_super_create, [4, 5]),
        0x1012,
        *invoke35c(0x6E, m_req_win, [4, 0]),
        # Request RECORD_AUDIO permission at runtime
        0x1012,
        0x0323, t_idx["[Ljava/lang/String;"],
        0x0012,
        0x021A, s_idx["android.permission.RECORD_AUDIO"],
        0x024D, 0x0003,
        0x1012,
        *invoke35c(0x6E, m_req_perms, [4, 3, 0]),
        # Initialize native Android TextToSpeech(this, this)
        0x0322, t_idx["Landroid/speech/tts/TextToSpeech;"],
        *invoke35c(0x70, m_tts_ctor, [3, 4, 4]),
        0x435B, f_tts,
        # Create and configure WebView
        0x0122, t_idx["Landroid/webkit/WebView;"],
        *invoke35c(0x70, m_wv_init, [1, 4]),
        0x415B, f_webview,
        *invoke35c(0x6E, m_get_settings, [1]),
        0x020C,
        0x1012,
        *invoke35c(0x6E, m_js, [2, 0]),
        *invoke35c(0x6E, m_dom, [2, 0]),
        *invoke35c(0x6E, m_db, [2, 0]),
        *invoke35c(0x6E, m_file, [2, 0]),
        *invoke35c(0x6E, m_content_acc, [2, 0]),
        *invoke35c(0x6E, m_file_urls, [2, 0]),
        *invoke35c(0x6E, m_univ_urls, [2, 0]),
        0x0312,
        *invoke35c(0x6E, m_media, [2, 3]),
        0x0314, 0x0C16, 0xFF08,
        *invoke35c(0x6E, m_bg, [1, 3]),
        0x0322, t_idx["Landroid/webkit/WebViewClient;"],
        *invoke35c(0x70, m_wvc_init, [3]),
        *invoke35c(0x6E, m_set_wvc, [1, 3]),
        0x0322, t_idx["Lir/zehnbartar/app/ZehnChromeClient;"],
        *invoke35c(0x70, m_zcc_init, [3, 4]),
        *invoke35c(0x6E, m_set_wcc, [1, 3]),
        *invoke35c(0x6E, m_set_content, [4, 1]),
        0x031A, s_idx["file:///android_asset/www/index.html"],
        *invoke35c(0x6E, m_load_url, [1, 3]),
        0x000E,
    ])

    # 4. MainActivity.onInit(int status)V (registers=5: v0..v2, v3=this, v4=status)
    m_loc_2 = m_idx[("Ljava/util/Locale;", "<init>", ("V", ("Ljava/lang/String;", "Ljava/lang/String;")))]
    m_loc_1 = m_idx[("Ljava/util/Locale;", "<init>", ("V", ("Ljava/lang/String;",)))]
    m_tts_lang = m_idx[("Landroid/speech/tts/TextToSpeech;", "setLanguage", ("I", ("Ljava/util/Locale;",)))]
    code_on_init = assemble_code(5, 2, 3, [
        ("BRANCH", 0x0439, "done"),        # if-nez v4, :done (TextToSpeech.SUCCESS == 0)
        0x3054, f_tts,                     # iget-object v0, v3, tts
        ("BRANCH", 0x0038, "done"),        # if-eqz v0, :done
        0x0122, t_idx["Ljava/util/Locale;"],
        0x021A, s_idx["fa"],
        0x041A, s_idx["IR"],
        *invoke35c(0x70, m_loc_2, [1, 2, 4]),
        *invoke35c(0x6E, m_tts_lang, [0, 1]),
        0x020A,                            # move-result v2
        ("BRANCH", 0x023B, "mark_ready"),  # if-gez v2, :mark_ready
        0x0122, t_idx["Ljava/util/Locale;"],
        0x021A, s_idx["ar"],
        *invoke35c(0x70, m_loc_1, [1, 2]),
        *invoke35c(0x6E, m_tts_lang, [0, 1]),
        ":mark_ready",
        0x1112,                            # const/4 v1, #1
        0x315C, f_tts_ready,               # iput-boolean v1, v3, ttsReady
        ":done",
        0x000E,
    ])

    # 5. MainActivity.onDestroy()V (registers=2: v0, v1=this)
    m_tts_shutdown = m_idx[("Landroid/speech/tts/TextToSpeech;", "shutdown", ("V", ()))]
    m_super_destroy = m_idx[("Landroid/app/Activity;", "onDestroy", ("V", ()))]
    code_destroy = assemble_code(2, 1, 1, [
        0x1054, f_tts,
        ("BRANCH", 0x0038, "call_super"),
        *invoke35c(0x6E, m_tts_shutdown, [0]),
        ":call_super",
        *invoke35c(0x6F, m_super_destroy, [1]),
        0x000E,
    ])

    # 6. MainActivity.onActivityResult(int req, int res, Intent data)V
    # registers=7: v0..v2, v3=this, v4=req, v5=res, v6=data
    m_super_act_res = m_idx[("Landroid/app/Activity;", "onActivityResult", ("V", ("I", "I", "Landroid/content/Intent;")))]
    m_get_str_list = m_idx[("Landroid/content/Intent;", "getStringArrayListExtra", ("Ljava/util/ArrayList;", ("Ljava/lang/String;",)))]
    m_arr_size = m_idx[("Ljava/util/ArrayList;", "size", ("I", ()))]
    m_arr_get = m_idx[("Ljava/util/ArrayList;", "get", ("Ljava/lang/Object;", ("I",)))]
    m_str_concat = m_idx[("Ljava/lang/String;", "concat", ("Ljava/lang/String;", ("Ljava/lang/String;",)))]
    code_act_res = assemble_code(7, 4, 4, [
        *invoke35c(0x6F, m_super_act_res, [3, 4, 5, 6]),
        0x0013, 77,                        # const/16 v0, 77
        ("BRANCH", 0x0433, "done"),        # if-ne v4, v0, :done
        0x0013, 0xFFFF,                    # const/16 v0, -1 (RESULT_OK)
        ("BRANCH", 0x0533, "cancelled"),   # if-ne v5, v0, :cancelled
        ("BRANCH", 0x0638, "cancelled"),   # if-eqz v6, :cancelled
        0x001A, s_idx["android.speech.extra.RESULTS"],
        *invoke35c(0x6E, m_get_str_list, [6, 0]),
        0x000C,                            # move-result-object v0
        ("BRANCH", 0x0038, "cancelled"),   # if-eqz v0, :cancelled
        *invoke35c(0x6E, m_arr_size, [0]),
        0x010A,                            # move-result v1
        ("BRANCH", 0x013D, "cancelled"),   # if-lez v1, :cancelled
        0x0112,                            # const/4 v1, #0
        *invoke35c(0x6E, m_arr_get, [0, 1]),
        0x000C,                            # move-result-object v0
        0x001F, t_idx["Ljava/lang/String;"],  # check-cast v0, String
        ("BRANCH", 0x0038, "cancelled"),
        0x011A, s_idx["RESULT:"],
        *invoke35c(0x6E, m_str_concat, [1, 0]),
        0x000C,
        0x305B, f_last_voice,              # iput-object v0, v3, lastVoiceResult
        0x000E,
        ":cancelled",
        0x001A, s_idx["CANCELLED"],
        0x305B, f_last_voice,
        ":done",
        0x000E,
    ])

    # 7. MainActivity.handleBridge(String cmd, String arg)String
    # registers=8: v0..v4, v5=this, v6=cmd, v7=arg
    m_str_equals = m_idx[("Ljava/lang/String;", "equals", ("Z", ("Ljava/lang/Object;",)))]
    m_tts_speak = m_idx[("Landroid/speech/tts/TextToSpeech;", "speak", ("I", ("Ljava/lang/CharSequence;", "I", "Landroid/os/Bundle;", "Ljava/lang/String;")))]
    m_tts_stop = m_idx[("Landroid/speech/tts/TextToSpeech;", "stop", ("I", ()))]
    m_intent_ctor = m_idx[("Landroid/content/Intent;", "<init>", ("V", ("Ljava/lang/String;",)))]
    m_put_extra = m_idx[("Landroid/content/Intent;", "putExtra", ("Landroid/content/Intent;", ("Ljava/lang/String;", "Ljava/lang/String;")))]
    m_start_for_res = m_idx[("Landroid/app/Activity;", "startActivityForResult", ("V", ("Landroid/content/Intent;", "I")))]

    code_bridge = assemble_code(
        8,
        3,
        5,
        [
            # __ZEHN_BRIDGE_PING__
            0x001A, s_idx["__ZEHN_BRIDGE_PING__"],
            *invoke35c(0x6E, m_str_equals, [0, 6]),
            0x000A,
            ("BRANCH", 0x0038, "check_speak"),
            0x5055, f_tts_ready,
            ("BRANCH", 0x0038, "ping_not_ready"),
            0x001A, s_idx["NATIVE_TTS_READY"],
            0x0011,
            ":ping_not_ready",
            0x001A, s_idx["NATIVE_V5_1"],
            0x0011,
            # __ZEHN_TTS_SPEAK__
            ":check_speak",
            0x001A, s_idx["__ZEHN_TTS_SPEAK__"],
            *invoke35c(0x6E, m_str_equals, [0, 6]),
            0x000A,
            ("BRANCH", 0x0038, "check_stop"),
            0x5054, f_tts,
            ("BRANCH", 0x0038, "no_tts"),
            0x5155, f_tts_ready,
            ("BRANCH", 0x0138, "no_tts"),
            0x0112,  # v1 = 0 (QUEUE_FLUSH)
            0x0212,  # v2 = null (Bundle)
            0x031A, s_idx["zehn_utt"],
            *invoke35c(0x6E, m_tts_speak, [0, 7, 1, 2, 3]),
            0x010A,
            ("BRANCH", 0x013A, "no_tts"),  # if-ltz v1, :no_tts
            0x001A, s_idx["OK"],
            0x0011,
            ":no_tts",
            0x001A, s_idx["NO_TTS"],
            0x0011,
            # __ZEHN_TTS_STOP__
            ":check_stop",
            0x001A, s_idx["__ZEHN_TTS_STOP__"],
            *invoke35c(0x6E, m_str_equals, [0, 6]),
            0x000A,
            ("BRANCH", 0x0038, "check_stt_start"),
            0x5054, f_tts,
            ("BRANCH", 0x0038, "stop_done"),
            *invoke35c(0x6E, m_tts_stop, [0]),
            ":stop_done",
            0x001A, s_idx["OK"],
            0x0011,
            # __ZEHN_STT_START__ (protected by try/catch Throwable)
            ":check_stt_start",
            0x001A, s_idx["__ZEHN_STT_START__"],
            *invoke35c(0x6E, m_str_equals, [0, 6]),
            0x000A,
            ("BRANCH", 0x0038, "check_stt_poll"),
            ":try_stt_begin",
            0x001A, s_idx["PENDING"],
            0x505B, f_last_voice,
            0x0022, t_idx["Landroid/content/Intent;"],
            0x011A, s_idx["android.speech.action.RECOGNIZE_SPEECH"],
            *invoke35c(0x70, m_intent_ctor, [0, 1]),
            0x011A, s_idx["android.speech.extra.LANGUAGE_MODEL"],
            0x021A, s_idx["free_form"],
            *invoke35c(0x6E, m_put_extra, [0, 1, 2]),
            0x011A, s_idx["android.speech.extra.LANGUAGE"],
            *invoke35c(0x6E, m_put_extra, [0, 1, 7]),
            0x0113, 77,
            *invoke35c(0x6E, m_start_for_res, [5, 0, 1]),
            0x001A, s_idx["STARTED"],
            0x0011,
            ":try_stt_end",
            ":catch_stt_err",
            0x001A, s_idx["UNAVAILABLE"],
            0x0011,
            # __ZEHN_STT_POLL__
            ":check_stt_poll",
            0x5054, f_last_voice,
            ("BRANCH", 0x0038, "poll_pending"),
            0x011A, s_idx["PENDING"],
            *invoke35c(0x6E, m_str_equals, [1, 0]),
            0x010A,
            ("BRANCH", 0x0139, "poll_pending"),  # if-nez v1, :poll_pending
            0x0112,
            0x515B, f_last_voice,
            0x0011,
            ":poll_pending",
            0x001A, s_idx["PENDING"],
            0x0011,
        ],
        try_spec=("try_stt_begin", "try_stt_end", "catch_stt_err", "Ljava/lang/Throwable;"),
    )

    # 8. ZehnChromeClient.<init>(MainActivity)V (registers=2: v0=this, v1=act)
    m_wcc_super_init = m_idx[("Landroid/webkit/WebChromeClient;", "<init>", ("V", ()))]
    code_zcc_init = assemble_code(2, 2, 1, [
        *invoke35c(0x70, m_wcc_super_init, [0]),
        0x015B, f_zcc_act,  # iput-object v1, v0, ZehnChromeClient.activity
        0x000E,
    ])

    # 9. ZehnChromeClient.onPermissionRequest(PermissionRequest)V (registers=3: v0, v1=this, v2=req)
    m_pr_get_res = m_idx[("Landroid/webkit/PermissionRequest;", "getResources", ("[Ljava/lang/String;", ()))]
    m_pr_grant = m_idx[("Landroid/webkit/PermissionRequest;", "grant", ("V", ("[Ljava/lang/String;",)))]
    code_zcc_perm = assemble_code(3, 2, 2, [
        *invoke35c(0x6E, m_pr_get_res, [2]),
        0x000C,
        *invoke35c(0x6E, m_pr_grant, [2, 0]),
        0x000E,
    ])

    # 10. ZehnChromeClient.onJsPrompt(WebView, String, String, String, JsPromptResult)Z
    # registers=8: v0, v1, v2=this, v3=view, v4=url, v5=message, v6=defaultValue, v7=result
    m_starts_with = m_idx[("Ljava/lang/String;", "startsWith", ("Z", ("Ljava/lang/String;",)))]
    m_handle_bridge = m_idx[("Lir/zehnbartar/app/MainActivity;", "handleBridge", ("Ljava/lang/String;", ("Ljava/lang/String;", "Ljava/lang/String;")))]
    m_js_confirm = m_idx[("Landroid/webkit/JsPromptResult;", "confirm", ("V", ("Ljava/lang/String;",)))]
    code_zcc_prompt = assemble_code(8, 6, 3, [
        ("BRANCH", 0x0538, "ret_false"),  # if-eqz v5, :ret_false
        0x001A, s_idx["__ZEHN_"],
        *invoke35c(0x6E, m_starts_with, [5, 0]),
        0x000A,
        ("BRANCH", 0x0038, "ret_false"),
        0x2054, f_zcc_act,                # iget-object v0, v2, activity
        *invoke35c(0x6E, m_handle_bridge, [0, 5, 6]),
        0x010C,
        *invoke35c(0x6E, m_js_confirm, [7, 1]),
        0x1012,                           # const/4 v0, #1
        0x000F,                           # return v0
        ":ret_false",
        0x0012,                           # const/4 v0, #0
        0x000F,                           # return v0
    ])

    # Assemble DEX layout sequentially with exact 4-byte alignment
    buf = bytearray(0x70)

    def align4():
        while len(buf) % 4 != 0:
            buf.append(0)

    string_ids_off = len(buf)
    buf.extend(b"\x00" * (len(strings) * 4))

    type_ids_off = len(buf)
    for d in type_descriptors:
        buf.extend(struct.pack("<I", s_idx[d]))

    proto_ids_off = len(buf)
    buf.extend(b"\x00" * (len(protos) * 12))

    field_ids_off = len(buf)
    for cls_d, typ_d, fname in fields:
        buf.extend(struct.pack("<HHI", t_idx[cls_d], t_idx[typ_d], s_idx[fname]))

    method_ids_off = len(buf)
    for cls_d, proto_key, mname in methods:
        buf.extend(struct.pack("<HHI", t_idx[cls_d], p_idx[proto_key], s_idx[mname]))

    class_defs_off = len(buf)
    buf.extend(b"\x00" * 64)

    data_off = len(buf)

    # Type lists: proto param lists + MainActivity's TextToSpeech$OnInitListener interface list
    align4()
    type_lists_off = len(buf)
    type_list_count = 0
    param_list_offsets = {}
    for _, _, params in protos:
        if params:
            key = tuple(params)
            if key not in param_list_offsets:
                align4()
                param_list_offsets[key] = len(buf)
                type_list_count += 1
                buf.extend(struct.pack("<I", len(params)))
                for p in params:
                    buf.extend(struct.pack("<H", t_idx[p]))

    iface_key = ("Landroid/speech/tts/TextToSpeech$OnInitListener;",)
    if iface_key in param_list_offsets:
        main_interfaces_off = param_list_offsets[iface_key]
    else:
        align4()
        main_interfaces_off = len(buf)
        type_list_count += 1
        buf.extend(struct.pack("<IH", 1, t_idx[iface_key[0]]))

    # Fill proto_ids
    proto_bytes = bytearray()
    for shorty, ret, params in protos:
        p_off = param_list_offsets.get(tuple(params), 0)
        proto_bytes.extend(struct.pack("<III", s_idx[shorty], t_idx[ret], p_off))
    buf[proto_ids_off : proto_ids_off + len(proto_bytes)] = proto_bytes

    # Code items (10 total, 4-byte aligned)
    code_blobs = [
        ("main_init", code_init),
        ("main_back", code_back),
        ("main_create", code_create),
        ("main_on_init", code_on_init),
        ("main_destroy", code_destroy),
        ("main_act_res", code_act_res),
        ("main_bridge", code_bridge),
        ("zcc_init", code_zcc_init),
        ("zcc_perm", code_zcc_perm),
        ("zcc_prompt", code_zcc_prompt),
    ]
    align4()
    code_items_start = len(buf)
    code_offs = {}
    for cname, cbytes in code_blobs:
        align4()
        code_offs[cname] = len(buf)
        buf.extend(cbytes)

    # String data items
    string_data_start = len(buf)
    str_offsets = []
    for s in strings:
        str_offsets.append(len(buf))
        raw_utf8 = s.encode("utf-8")
        buf.extend(uleb128(len(s)))
        buf.extend(raw_utf8)
        buf.append(0)

    str_id_bytes = b"".join(struct.pack("<I", o) for o in str_offsets)
    buf[string_ids_off : string_ids_off + len(str_id_bytes)] = str_id_bytes

    # class_data_item 1: MainActivity
    class_data_off = len(buf)
    main_fields_sorted = sorted(
        [f_last_voice, f_tts, f_tts_ready, f_webview]
    )
    m_main_init = m_idx[("Lir/zehnbartar/app/MainActivity;", "<init>", ("V", ()))]
    main_virtuals_sorted = sorted(
        [
            (m_idx[("Lir/zehnbartar/app/MainActivity;", "handleBridge", ("Ljava/lang/String;", ("Ljava/lang/String;", "Ljava/lang/String;")))], 0x0001, code_offs["main_bridge"]),
            (m_idx[("Lir/zehnbartar/app/MainActivity;", "onActivityResult", ("V", ("I", "I", "Landroid/content/Intent;")))], 0x0004, code_offs["main_act_res"]),
            (m_idx[("Lir/zehnbartar/app/MainActivity;", "onBackPressed", ("V", ()))], 0x0001, code_offs["main_back"]),
            (m_idx[("Lir/zehnbartar/app/MainActivity;", "onCreate", ("V", ("Landroid/os/Bundle;",)))], 0x0004, code_offs["main_create"]),
            (m_idx[("Lir/zehnbartar/app/MainActivity;", "onDestroy", ("V", ()))], 0x0004, code_offs["main_destroy"]),
            (m_idx[("Lir/zehnbartar/app/MainActivity;", "onInit", ("V", ("I",)))], 0x0001, code_offs["main_on_init"]),
        ],
        key=lambda x: x[0],
    )

    class_data = bytearray()
    class_data.extend(uleb128(0))                        # static_fields
    class_data.extend(uleb128(len(main_fields_sorted)))  # instance_fields (4)
    class_data.extend(uleb128(1))                        # direct_methods (<init>)
    class_data.extend(uleb128(len(main_virtuals_sorted)))  # virtual_methods (6)

    prev_f = 0
    for fid in main_fields_sorted:
        class_data.extend(uleb128(fid - prev_f))
        class_data.extend(uleb128(0x0002))  # ACC_PRIVATE
        prev_f = fid

    class_data.extend(uleb128(m_main_init))
    class_data.extend(uleb128(0x10001))
    class_data.extend(uleb128(code_offs["main_init"]))

    prev_m = 0
    for mid, acc, coff in main_virtuals_sorted:
        class_data.extend(uleb128(mid - prev_m))
        class_data.extend(uleb128(acc))
        class_data.extend(uleb128(coff))
        prev_m = mid

    buf.extend(class_data)

    # class_data_item 2: ZehnChromeClient
    zcc_class_data_off = len(buf)
    m_zcc_ctor = m_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "<init>", ("V", ("Lir/zehnbartar/app/MainActivity;",)))]
    zcc_virtuals_sorted = sorted(
        [
            (
                m_idx[(
                    "Lir/zehnbartar/app/ZehnChromeClient;",
                    "onJsPrompt",
                    ("Z", ("Landroid/webkit/WebView;", "Ljava/lang/String;", "Ljava/lang/String;", "Ljava/lang/String;", "Landroid/webkit/JsPromptResult;")),
                )],
                0x0001,
                code_offs["zcc_prompt"],
            ),
            (
                m_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "onPermissionRequest", ("V", ("Landroid/webkit/PermissionRequest;",)))],
                0x0001,
                code_offs["zcc_perm"],
            ),
        ],
        key=lambda x: x[0],
    )

    zcc_data = bytearray()
    zcc_data.extend(uleb128(0))  # static_fields
    zcc_data.extend(uleb128(1))  # instance_fields (activity)
    zcc_data.extend(uleb128(1))  # direct_methods (<init>)
    zcc_data.extend(uleb128(len(zcc_virtuals_sorted)))

    zcc_data.extend(uleb128(f_zcc_act))
    zcc_data.extend(uleb128(0x0002))

    zcc_data.extend(uleb128(m_zcc_ctor))
    zcc_data.extend(uleb128(0x10001))
    zcc_data.extend(uleb128(code_offs["zcc_init"]))

    prev_zm = 0
    for mid, acc, coff in zcc_virtuals_sorted:
        zcc_data.extend(uleb128(mid - prev_zm))
        zcc_data.extend(uleb128(acc))
        zcc_data.extend(uleb128(coff))
        prev_zm = mid

    buf.extend(zcc_data)

    # Fill 2 class_def_items
    class_def_bytes = struct.pack(
        "<IIIIIIII",
        t_idx["Lir/zehnbartar/app/MainActivity;"],
        0x0001,
        t_idx["Landroid/app/Activity;"],
        main_interfaces_off,
        0xFFFFFFFF,
        0,
        class_data_off,
        0,
    ) + struct.pack(
        "<IIIIIIII",
        t_idx["Lir/zehnbartar/app/ZehnChromeClient;"],
        0x0001,
        t_idx["Landroid/webkit/WebChromeClient;"],
        0,
        0xFFFFFFFF,
        0,
        zcc_class_data_off,
        0,
    )
    buf[class_defs_off : class_defs_off + 64] = class_def_bytes

    # map_list (4-byte aligned at end of data section)
    align4()
    map_off = len(buf)
    map_entries = [
        (0x0000, 1, 0),
        (0x0001, len(strings), string_ids_off),
        (0x0002, len(type_descriptors), type_ids_off),
        (0x0003, len(protos), proto_ids_off),
        (0x0004, len(fields), field_ids_off),
        (0x0005, len(methods), method_ids_off),
        (0x0006, 2, class_defs_off),
        (0x1001, type_list_count, type_lists_off),
        (0x2001, len(code_blobs), code_items_start),
        (0x2002, len(strings), string_data_start),
        (0x2000, 2, class_data_off),
        (0x1000, 1, map_off),
    ]
    buf.extend(struct.pack("<I", len(map_entries)))
    for mtype, msize, moff in map_entries:
        buf.extend(struct.pack("<HHI", mtype, 0, msize) + struct.pack("<I", moff))

    file_size = len(buf)
    data_size = file_size - data_off

    header = bytearray()
    header.extend(b"dex\n035\x00")
    header.extend(b"\x00" * 4)
    header.extend(b"\x00" * 20)
    header.extend(
        struct.pack(
            "<IIIIIIIIIIIIIIIIIIII",
            file_size,
            0x70,
            0x12345678,
            0,
            0,
            map_off,
            len(strings),
            string_ids_off,
            len(type_descriptors),
            type_ids_off,
            len(protos),
            proto_ids_off,
            len(fields),
            field_ids_off,
            len(methods),
            method_ids_off,
            2,
            class_defs_off,
            data_size,
            data_off,
        )
    )
    buf[0:0x70] = header

    # Compute SHA-1 over bytes [32..end]
    sha1_digest = hashlib.sha1(buf[32:]).digest()
    buf[12:32] = sha1_digest

    # Compute Adler-32 over bytes [12..end]
    adler = zlib.adler32(buf[12:]) & 0xFFFFFFFF
    buf[8:12] = struct.pack("<I", adler)

    return bytes(buf)


# ==============================================================================
# 6. ASSEMBLE ALIGNED APK + SIGN WITH V1 (JAR) & V2 (APK SIG BLOCK 42)
# ==============================================================================
def generate_signing_credentials():
    priv_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name(
        [
            x509.NameAttribute(NameOID.COUNTRY_NAME, "IR"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Zehn Bartar"),
            x509.NameAttribute(NameOID.COMMON_NAME, "Zehn Bartar Release"),
        ]
    )
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(priv_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=365 * 25))
        .sign(priv_key, hashes.SHA256())
    )
    return priv_key, cert


def build_v1_signature_files(
    entries: list[tuple[str, bytes, bool]],
    priv_key: rsa.RSAPrivateKey,
    cert: x509.Certificate,
) -> list[tuple[str, bytes, bool]]:
    manifest_lines = [
        "Manifest-Version: 1.0",
        "Created-By: ZehnBartar APK Builder 1.0",
        "",
    ]
    sf_entry_blocks = []

    for name, raw_bytes, _ in entries:
        digest_b64 = base64.b64encode(hashlib.sha256(raw_bytes).digest()).decode("ascii")
        entry_section = f"Name: {name}\r\nSHA-256-Digest: {digest_b64}\r\n\r\n"
        manifest_lines.append(entry_section.rstrip("\r\n"))
        manifest_lines.append("")

        sf_digest_b64 = base64.b64encode(
            hashlib.sha256(entry_section.encode("utf-8")).digest()
        ).decode("ascii")
        sf_entry_blocks.append(f"Name: {name}\r\nSHA-256-Digest: {sf_digest_b64}\r\n\r\n")

    manifest_bytes = ("\r\n".join(manifest_lines) + "\r\n").encode("utf-8")
    main_digest_b64 = base64.b64encode(hashlib.sha256(manifest_bytes).digest()).decode("ascii")

    sf_header = (
        "Signature-Version: 1.0\r\n"
        "Created-By: ZehnBartar APK Builder 1.0\r\n"
        f"SHA-256-Digest-Manifest: {main_digest_b64}\r\n"
        "X-Android-APK-Signed: 2\r\n\r\n"
    )
    sf_bytes = sf_header.encode("utf-8") + "".join(sf_entry_blocks).encode("utf-8")

    # Detached PKCS#7 / CMS DER signature for CERT.RSA
    cert_rsa_bytes = (
        pkcs7.PKCS7SignatureBuilder()
        .set_data(sf_bytes)
        .add_signer(cert, priv_key, hashes.SHA256())
        .sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.Binary])
    )

    return [
        ("META-INF/MANIFEST.MF", manifest_bytes, True),
        ("META-INF/CERT.SF", sf_bytes, True),
        ("META-INF/CERT.RSA", cert_rsa_bytes, True),
    ]


def write_aligned_zip(entries: list[tuple[str, bytes, bool]]) -> tuple[bytes, bytes, bytes]:
    """
    Returns (contents_bytes, central_directory_bytes, eocd_bytes)
    Guarantees 4-byte alignment on uncompressed entries (such as resources.arsc).
    """
    local_parts = bytearray()
    cd_parts = bytearray()

    for name, raw_data, compress in entries:
        name_bytes = name.encode("utf-8")
        crc = zlib.crc32(raw_data) & 0xFFFFFFFF
        uncomp_size = len(raw_data)

        if compress:
            comp_obj = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
            comp_data = comp_obj.compress(raw_data) + comp_obj.flush()
            method = 8
        else:
            comp_data = raw_data
            method = 0

        comp_size = len(comp_data)
        local_header_offset = len(local_parts)

        extra = b""
        if method == 0:
            # Pad local extra field using Android zipalign TLV (0xD935) so payload starts on a 4-byte boundary!
            data_start = local_header_offset + 30 + len(name_bytes)
            pad = (4 - (data_start % 4)) % 4
            if pad > 0:
                extra = struct.pack("<HH", 0xD935, pad) + (b"\x00" * pad)

        # Local file header (30 bytes + filename + extra)
        local_header = struct.pack(
            "<IHHHHHIIIHH",
            0x04034B50,
            20,      # version needed
            0x0800,  # UTF-8 filename flag
            method,
            0,       # mod time
            0x5421,  # mod date
            crc,
            comp_size,
            uncomp_size,
            len(name_bytes),
            len(extra),
        )
        local_parts.extend(local_header)
        local_parts.extend(name_bytes)
        local_parts.extend(extra)
        if method == 0:
            assert len(local_parts) % 4 == 0, f"Unaligned stored entry {name}"
        local_parts.extend(comp_data)

        # Central directory entry (46 bytes + filename)
        cd_header = struct.pack(
            "<IHHHHHHIIIHHHHHII",
            0x02014B50,
            20,
            20,
            0x0800,
            method,
            0,
            0x5421,
            crc,
            comp_size,
            uncomp_size,
            len(name_bytes),
            0,
            0,
            0,
            0,
            0,
            local_header_offset,
        )
        cd_parts.extend(cd_header)
        cd_parts.extend(name_bytes)

    cd_offset = len(local_parts)
    cd_size = len(cd_parts)
    eocd = struct.pack(
        "<IHHHHIIH",
        0x06054B50,
        0,
        0,
        len(entries),
        len(entries),
        cd_size,
        cd_offset,
        0,
    )
    return bytes(local_parts), bytes(cd_parts), eocd


def compute_v2_chunk_digests(sections: list[bytes]) -> bytes:
    """
    APK Signature Scheme v2 SHA-256 1MB Merkle digest calculation.
    """
    CHUNK_SIZE = 1024 * 1024
    chunk_digests = []

    for sec in sections:
        offset = 0
        sec_len = len(sec)
        while offset < sec_len:
            chunk = sec[offset : offset + CHUNK_SIZE]
            h = hashlib.sha256()
            h.update(b"\xa5")
            h.update(struct.pack("<I", len(chunk)))
            h.update(chunk)
            chunk_digests.append(h.digest())
            offset += CHUNK_SIZE

    top = hashlib.sha256()
    top.update(b"\x5a")
    top.update(struct.pack("<I", len(chunk_digests)))
    for d in chunk_digests:
        top.update(d)
    return top.digest()


def len_prefixed(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def sign_apk_v2(
    contents: bytes,
    central_dir: bytes,
    eocd: bytes,
    priv_key: rsa.RSAPrivateKey,
    cert: x509.Certificate,
) -> bytes:
    """
    Constructs APK Signing Block 42 (ID 0x7109871a) with RSA-PKCS1-v1.5-SHA256 (0x0103)
    and inserts it between ZIP contents and Central Directory.
    """
    pub_key_spki = priv_key.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    cert_der = cert.public_bytes(serialization.Encoding.DER)

    ALGO_RSA_PKCS1_V1_5_SHA256 = 0x0103

    # Step 1: Build a dummy signing block first so we know the exact shifted Central Directory offset?
    # Actually, RSA-2048 signature is ALWAYS deterministic size (256 bytes)!
    # Let's verify: len(signature) == 256 bytes, so the APK Signing Block size is 100% constant!
    dummy_digest = b"\x00" * 32

    def build_sig_block_for(top_digest: bytes, signature_bytes: bytes) -> bytes:
        digest_entry = len_prefixed(struct.pack("<I", ALGO_RSA_PKCS1_V1_5_SHA256) + len_prefixed(top_digest))
        digests_seq = len_prefixed(digest_entry)
        certs_seq = len_prefixed(len_prefixed(cert_der))
        attrs_seq = len_prefixed(b"")  # empty additional attributes
        signed_data = digests_seq + certs_seq + attrs_seq

        sig_entry = len_prefixed(struct.pack("<I", ALGO_RSA_PKCS1_V1_5_SHA256) + len_prefixed(signature_bytes))
        signatures_seq = len_prefixed(sig_entry)

        signer = len_prefixed(
            len_prefixed(signed_data) + signatures_seq + len_prefixed(pub_key_spki)
        )
        signers_seq = len_prefixed(signer)

        # Pair: uint64 length + uint32 ID (0x7109871a) + value
        pair_val = signers_seq
        pair = struct.pack("<QI", 4 + len(pair_val), 0x7109871A) + pair_val

        # Pad APK Signing Block cleanly to 4096-byte alignment using official Android
        # VERITY_PADDING_BLOCK_ID (0x42726577) key-value pair (valid <QI TLV block).
        total_unpadded = 8 + len(pair) + 8 + 16
        rem = total_unpadded % 4096
        padding_pair = b""
        if rem != 0:
            needed = 4096 - rem
            if needed < 12:
                needed += 4096
            pad_val_len = needed - 12
            padding_pair = (
                struct.pack("<QI", 4 + pad_val_len, 0x42726577)
                + (b"\x00" * pad_val_len)
            )

        pairs_blob = pair + padding_pair
        size_of_block = len(pairs_blob) + 8 + 16  # excludes first uint64
        block = (
            struct.pack("<Q", size_of_block)
            + pairs_blob
            + struct.pack("<Q", size_of_block)
            + b"APK Sig Block 42"
        )
        return block, signed_data

    dummy_block, _ = build_sig_block_for(dummy_digest, b"\x00" * 256)
    apk_sig_block_offset = len(contents)
    new_cd_offset = apk_sig_block_offset + len(dummy_block)

    # Per Android APK Signature Scheme v2 spec (ApkSignatureSchemeV2Verifier):
    # Section 4 (EOCD) is digested with its Central Directory offset field set to
    # the offset of the APK Signing Block (apk_sig_block_offset == len(contents)).
    eocd_for_v2_digest = bytearray(eocd)
    eocd_for_v2_digest[16:20] = struct.pack("<I", apk_sig_block_offset)

    # The final EOCD written to the file points to the shifted Central Directory.
    modified_eocd = bytearray(eocd)
    modified_eocd[16:20] = struct.pack("<I", new_cd_offset)
    modified_eocd_bytes = bytes(modified_eocd)

    real_top_digest = compute_v2_chunk_digests(
        [contents, central_dir, bytes(eocd_for_v2_digest)]
    )

    # Build real signed_data to sign with RSA-PKCS1-v1.5-SHA256
    _, real_signed_data = build_sig_block_for(real_top_digest, b"\x00" * 256)
    real_signature = priv_key.sign(
        real_signed_data,
        padding.PKCS1v15(),
        hashes.SHA256(),
    )
    assert len(real_signature) == 256

    final_sig_block, _ = build_sig_block_for(real_top_digest, real_signature)
    assert len(final_sig_block) == len(dummy_block)

    return contents + final_sig_block + central_dir + modified_eocd_bytes


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print("1/5 Building self-contained offline HTML5 bundle...")
    standalone_html = build_self_contained_html()
    standalone_html_path = OUTPUT_DIR / "ZehnBartar-Standalone.html"
    standalone_html_path.write_bytes(standalone_html)

    print("2/5 Generating launcher icon, resources.arsc & AndroidManifest.xml...")
    icon_png = build_launcher_icon_png(192)
    resources_arsc = build_resources_arsc()
    manifest_axml = build_android_manifest_axml()

    print("3/5 Compiling Dalvik bytecode (classes.dex) for MainActivity...")
    classes_dex = build_classes_dex()

    print("4/5 Signing APK with RSA-2048 (APK Signature Scheme v1 + v2)...")
    priv_key, cert = generate_signing_credentials()

    app_entries: list[tuple[str, bytes, bool]] = [
        ("AndroidManifest.xml", manifest_axml, True),
        ("resources.arsc", resources_arsc, False),  # MUST be uncompressed & 4-byte aligned for Android 11+!
        ("classes.dex", classes_dex, True),
        ("res/drawable/ic_launcher.png", icon_png, False),
        ("assets/www/index.html", standalone_html, True),
    ]

    v1_meta_entries = build_v1_signature_files(app_entries, priv_key, cert)
    all_entries = app_entries + v1_meta_entries

    contents, central_dir, eocd = write_aligned_zip(all_entries)
    signed_apk = sign_apk_v2(contents, central_dir, eocd, priv_key, cert)

    apk_out_path = OUTPUT_DIR / APK_FILENAME
    apk_out_path.write_bytes(signed_apk)

    # Also copy to workspace root for easy access & download
    root_apk_path = ROOT / APK_FILENAME
    root_apk_path.write_bytes(signed_apk)

    print(f"5/5 Done! Created {root_apk_path} ({len(signed_apk) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
