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
        "5.0.0",
        "uses-sdk",
        "uses-permission",
        "android.permission.INTERNET",
        "android.permission.RECORD_AUDIO",
        "android.permission.MODIFY_AUDIO_SETTINGS",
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
                    attr_int(NS_URI, "versionCode", 5),
                    attr_str(NS_URI, "versionName", "5.0.0"),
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
            "I",
            "L",
            "Landroid/app/Activity;",
            "Landroid/content/Context;",
            "Landroid/os/Bundle;",
            "Landroid/view/View;",
            "Landroid/webkit/PermissionRequest;",
            "Landroid/webkit/WebChromeClient;",
            "Landroid/webkit/WebSettings;",
            "Landroid/webkit/WebView;",
            "Landroid/webkit/WebViewClient;",
            "Lir/zehnbartar/app/MainActivity;",
            "Lir/zehnbartar/app/ZehnChromeClient;",
            "Ljava/lang/String;",
            "[Ljava/lang/String;",
            "V",
            "VI",
            "VL",
            "VLI",
            "VZ",
            "Z",
            "ZI",
            "android.permission.RECORD_AUDIO",
            "canGoBack",
            "file:///android_asset/www/index.html",
            "getResources",
            "getSettings",
            "goBack",
            "grant",
            "loadUrl",
            "onBackPressed",
            "onCreate",
            "onPermissionRequest",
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
            "setMediaPlaybackRequiresUserGesture",
            "setWebChromeClient",
            "setWebViewClient",
            "webView",
        ]
    )
    s_idx = {s: i for i, s in enumerate(strings)}

    type_descriptors = sorted(
        [
            "I",
            "Landroid/app/Activity;",
            "Landroid/content/Context;",
            "Landroid/os/Bundle;",
            "Landroid/view/View;",
            "Landroid/webkit/PermissionRequest;",
            "Landroid/webkit/WebChromeClient;",
            "Landroid/webkit/WebSettings;",
            "Landroid/webkit/WebView;",
            "Landroid/webkit/WebViewClient;",
            "Lir/zehnbartar/app/MainActivity;",
            "Lir/zehnbartar/app/ZehnChromeClient;",
            "Ljava/lang/String;",
            "[Ljava/lang/String;",
            "V",
            "Z",
        ],
        key=lambda d: s_idx[d],
    )
    t_idx = {d: i for i, d in enumerate(type_descriptors)}

    # Protos: (shorty, return_type, [param_types])
    raw_protos = [
        ("V", "V", []),
        ("VL", "V", ["Landroid/content/Context;"]),
        ("VL", "V", ["Landroid/os/Bundle;"]),
        ("VL", "V", ["Landroid/view/View;"]),
        ("VL", "V", ["Landroid/webkit/PermissionRequest;"]),
        ("VL", "V", ["Landroid/webkit/WebChromeClient;"]),
        ("VL", "V", ["Landroid/webkit/WebViewClient;"]),
        ("VL", "V", ["Ljava/lang/String;"]),
        ("VL", "V", ["[Ljava/lang/String;"]),
        ("VLI", "V", ["[Ljava/lang/String;", "I"]),
        ("VI", "V", ["I"]),
        ("VZ", "V", ["Z"]),
        ("L", "Landroid/webkit/WebSettings;", []),
        ("L", "[Ljava/lang/String;", []),
        ("Z", "Z", []),
        ("ZI", "Z", ["I"]),
    ]

    def proto_sort_key(p):
        _, ret, params = p
        return (t_idx[ret], [t_idx[x] for x in params])

    protos = sorted(raw_protos, key=proto_sort_key)
    p_idx = {(ret, tuple(params)): i for i, (_, ret, params) in enumerate(protos)}

    # Single instance field: MainActivity.webView: WebView
    fields = [("Lir/zehnbartar/app/MainActivity;", "Landroid/webkit/WebView;", "webView")]

    raw_methods = [
        # Activity methods
        ("Landroid/app/Activity;", ("V", ()), "<init>"),
        ("Landroid/app/Activity;", ("V", ("Landroid/os/Bundle;",)), "onCreate"),
        ("Landroid/app/Activity;", ("V", ("[Ljava/lang/String;", "I")), "requestPermissions"),
        ("Landroid/app/Activity;", ("Z", ("I",)), "requestWindowFeature"),
        ("Landroid/app/Activity;", ("V", ("Landroid/view/View;",)), "setContentView"),
        ("Landroid/app/Activity;", ("V", ()), "onBackPressed"),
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
        # MainActivity methods
        ("Lir/zehnbartar/app/MainActivity;", ("V", ()), "<init>"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ()), "onBackPressed"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ("Landroid/os/Bundle;",)), "onCreate"),
        # ZehnChromeClient methods
        ("Lir/zehnbartar/app/ZehnChromeClient;", ("V", ()), "<init>"),
        ("Lir/zehnbartar/app/ZehnChromeClient;", ("V", ("Landroid/webkit/PermissionRequest;",)), "onPermissionRequest"),
    ]

    methods = sorted(
        raw_methods,
        key=lambda m: (t_idx[m[0]], s_idx[m[2]], p_idx[m[1]]),
    )
    m_idx = {(m[0], m[2], m[1]): i for i, m in enumerate(methods)}

    def u16_units(*vals: int) -> bytes:
        return b"".join(struct.pack("<H", v & 0xFFFF) for v in vals)

    # Method 1: MainActivity.<init>()V
    m_act_init = m_idx[("Landroid/app/Activity;", "<init>", ("V", ()))]
    insns_init = u16_units(
        0x1070, m_act_init, 0x0000,
        0x000E,
    )
    code_init = struct.pack("<HHHHII", 1, 1, 1, 0, 0, len(insns_init) // 2) + insns_init

    # Method 2: MainActivity.onBackPressed()V
    m_can_go_back = m_idx[("Landroid/webkit/WebView;", "canGoBack", ("Z", ()))]
    m_go_back = m_idx[("Landroid/webkit/WebView;", "goBack", ("V", ()))]
    m_super_back = m_idx[("Landroid/app/Activity;", "onBackPressed", ("V", ()))]
    insns_back = u16_units(
        0x2054, 0,
        0x0038, 12,
        0x106E, m_can_go_back, 0x0000,
        0x010A,
        0x0138, 6,
        0x106E, m_go_back, 0x0000,
        0x000E,
        0x106F, m_super_back, 0x0002,
        0x000E,
    )
    code_back = struct.pack("<HHHHII", 3, 1, 1, 0, 0, len(insns_back) // 2) + insns_back

    # Method 3: MainActivity.onCreate(Bundle)V
    # registers=6 (v0, v1, v2, v3, v4=this, v5=bundle), ins=2, outs=3
    m_super_create = m_idx[("Landroid/app/Activity;", "onCreate", ("V", ("Landroid/os/Bundle;",)))]
    m_req_win = m_idx[("Landroid/app/Activity;", "requestWindowFeature", ("Z", ("I",)))]
    m_req_perms = m_idx[("Landroid/app/Activity;", "requestPermissions", ("V", ("[Ljava/lang/String;", "I")))]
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
    m_zcc_init = m_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "<init>", ("V", ()))]
    m_set_wvc = m_idx[("Landroid/webkit/WebView;", "setWebViewClient", ("V", ("Landroid/webkit/WebViewClient;",)))]
    m_set_wcc = m_idx[("Landroid/webkit/WebView;", "setWebChromeClient", ("V", ("Landroid/webkit/WebChromeClient;",)))]
    m_load_url = m_idx[("Landroid/webkit/WebView;", "loadUrl", ("V", ("Ljava/lang/String;",)))]

    insns_create = u16_units(
        0x206F, m_super_create, 0x0054,                  # invoke-super {v4, v5}, Activity.onCreate
        0x1012,                                          # const/4 v0, #1
        0x206E, m_req_win, 0x0004,                       # invoke-virtual {v4, v0}, requestWindowFeature(1)
        0x1012,                                          # const/4 v0, #1
        0x0323, t_idx["[Ljava/lang/String;"],            # new-array v3, v0, String[]
        0x0012,                                          # const/4 v0, #0
        0x021A, s_idx["android.permission.RECORD_AUDIO"],  # const-string v2, "android.permission.RECORD_AUDIO"
        0x024D, 0x0003,                                  # aput-object v2, v3, v0
        0x1012,                                          # const/4 v0, #1
        0x306E, m_req_perms, 0x0034,                     # invoke-virtual {v4, v3, v0}, requestPermissions
        0x0122, t_idx["Landroid/webkit/WebView;"],       # new-instance v1, WebView
        0x2070, m_wv_init, 0x0041,                       # invoke-direct {v1, v4}, WebView.<init>(Context)
        0x415B, 0,                                       # iput-object v1, v4, MainActivity.webView
        0x106E, m_get_settings, 0x0001,                  # invoke-virtual {v1}, WebView.getSettings()
        0x020C,                                          # move-result-object v2
        0x1012,                                          # const/4 v0, #1
        0x206E, m_js, 0x0002,                            # setJavaScriptEnabled(true)
        0x206E, m_dom, 0x0002,                           # setDomStorageEnabled(true)
        0x206E, m_db, 0x0002,                            # setDatabaseEnabled(true)
        0x206E, m_file, 0x0002,                          # setAllowFileAccess(true)
        0x206E, m_content_acc, 0x0002,                   # setAllowContentAccess(true)
        0x206E, m_file_urls, 0x0002,                     # setAllowFileAccessFromFileURLs(true)
        0x206E, m_univ_urls, 0x0002,                     # setAllowUniversalAccessFromFileURLs(true)
        0x0312,                                          # const/4 v3, #0
        0x206E, m_media, 0x0032,                         # setMediaPlaybackRequiresUserGesture(false)
        0x0314, 0x0C16, 0xFF08,                          # const v3, #0xFF080C16
        0x206E, m_bg, 0x0031,                            # wv.setBackgroundColor(0xFF080C16)
        0x0322, t_idx["Landroid/webkit/WebViewClient;"], # new-instance v3, WebViewClient
        0x1070, m_wvc_init, 0x0003,                      # invoke-direct {v3}, WebViewClient.<init>()
        0x206E, m_set_wvc, 0x0031,                       # wv.setWebViewClient(v3)
        0x0322, t_idx["Lir/zehnbartar/app/ZehnChromeClient;"],  # new-instance v3, ZehnChromeClient
        0x1070, m_zcc_init, 0x0003,                      # invoke-direct {v3}, ZehnChromeClient.<init>()
        0x206E, m_set_wcc, 0x0031,                       # wv.setWebChromeClient(v3)
        0x206E, m_set_content, 0x0014,                   # this.setContentView(v1)
        0x031A, s_idx["file:///android_asset/www/index.html"],  # const-string v3, "file:///..."
        0x206E, m_load_url, 0x0031,                      # wv.loadUrl(v3)
        0x000E,                                          # return-void
    )
    code_create = struct.pack("<HHHHII", 6, 2, 3, 0, 0, len(insns_create) // 2) + insns_create

    # Method 4: ZehnChromeClient.<init>()V
    m_wcc_super_init = m_idx[("Landroid/webkit/WebChromeClient;", "<init>", ("V", ()))]
    insns_zcc_init = u16_units(
        0x1070, m_wcc_super_init, 0x0000,
        0x000E,
    )
    code_zcc_init = struct.pack("<HHHHII", 1, 1, 1, 0, 0, len(insns_zcc_init) // 2) + insns_zcc_init

    # Method 5: ZehnChromeClient.onPermissionRequest(PermissionRequest)V
    # registers=3 (v0, v1=this, v2=req), ins=2, outs=2
    m_pr_get_res = m_idx[("Landroid/webkit/PermissionRequest;", "getResources", ("[Ljava/lang/String;", ()))]
    m_pr_grant = m_idx[("Landroid/webkit/PermissionRequest;", "grant", ("V", ("[Ljava/lang/String;",)))]
    insns_zcc_perm = u16_units(
        0x106E, m_pr_get_res, 0x0002,   # invoke-virtual {v2}, PermissionRequest.getResources()
        0x000C,                          # move-result-object v0
        0x206E, m_pr_grant, 0x0002,     # invoke-virtual {v2, v0}, PermissionRequest.grant(String[])
        0x000E,                          # return-void
    )
    code_zcc_perm = struct.pack("<HHHHII", 3, 2, 2, 0, 0, len(insns_zcc_perm) // 2) + insns_zcc_perm

    # Assemble DEX layout sequentially with exact 4-byte alignment
    buf = bytearray(0x70)  # placeholder for header_item (112 bytes)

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
    buf.extend(b"\x00" * 64)  # 2 class_def_items (MainActivity + ZehnChromeClient)

    data_off = len(buf)

    # Type lists for protos that have parameters
    align4()
    type_lists_off = len(buf)
    unique_param_tuples = []
    param_list_offsets = {}
    for _, _, params in protos:
        if params:
            key = tuple(params)
            if key not in param_list_offsets:
                align4()
                param_list_offsets[key] = len(buf)
                unique_param_tuples.append(key)
                buf.extend(struct.pack("<I", len(params)))
                for p in params:
                    buf.extend(struct.pack("<H", t_idx[p]))

    # Fill proto_ids
    proto_bytes = bytearray()
    for shorty, ret, params in protos:
        p_off = param_list_offsets.get(tuple(params), 0)
        proto_bytes.extend(struct.pack("<III", s_idx[shorty], t_idx[ret], p_off))
    buf[proto_ids_off : proto_ids_off + len(proto_bytes)] = proto_bytes

    # Code items (4-byte aligned)
    align4()
    code_items_start = len(buf)
    off_code_init = len(buf)
    buf.extend(code_init)
    align4()
    off_code_back = len(buf)
    buf.extend(code_back)
    align4()
    off_code_create = len(buf)
    buf.extend(code_create)
    align4()
    off_code_zcc_init = len(buf)
    buf.extend(code_zcc_init)
    align4()
    off_code_zcc_perm = len(buf)
    buf.extend(code_zcc_perm)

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
    m_main_init = m_idx[("Lir/zehnbartar/app/MainActivity;", "<init>", ("V", ()))]
    m_main_back = m_idx[("Lir/zehnbartar/app/MainActivity;", "onBackPressed", ("V", ()))]
    m_main_create = m_idx[("Lir/zehnbartar/app/MainActivity;", "onCreate", ("V", ("Landroid/os/Bundle;",)))]

    virtual_methods_sorted = sorted(
        [
            (m_main_back, 0x0001, off_code_back),
            (m_main_create, 0x0004, off_code_create),
        ],
        key=lambda x: x[0],
    )

    class_data = bytearray()
    class_data.extend(uleb128(0))
    class_data.extend(uleb128(1))
    class_data.extend(uleb128(1))
    class_data.extend(uleb128(2))

    class_data.extend(uleb128(0))
    class_data.extend(uleb128(0x0002))

    class_data.extend(uleb128(m_main_init))
    class_data.extend(uleb128(0x10001))
    class_data.extend(uleb128(off_code_init))

    prev_m = 0
    for mid, acc, coff in virtual_methods_sorted:
        class_data.extend(uleb128(mid - prev_m))
        class_data.extend(uleb128(acc))
        class_data.extend(uleb128(coff))
        prev_m = mid

    buf.extend(class_data)

    # class_data_item 2: ZehnChromeClient
    zcc_class_data_off = len(buf)
    m_zcc_ctor = m_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "<init>", ("V", ()))]
    m_zcc_perm = m_idx[("Lir/zehnbartar/app/ZehnChromeClient;", "onPermissionRequest", ("V", ("Landroid/webkit/PermissionRequest;",)))]

    zcc_data = bytearray()
    zcc_data.extend(uleb128(0))
    zcc_data.extend(uleb128(0))
    zcc_data.extend(uleb128(1))
    zcc_data.extend(uleb128(1))

    zcc_data.extend(uleb128(m_zcc_ctor))
    zcc_data.extend(uleb128(0x10001))
    zcc_data.extend(uleb128(off_code_zcc_init))

    zcc_data.extend(uleb128(m_zcc_perm))
    zcc_data.extend(uleb128(0x0001))
    zcc_data.extend(uleb128(off_code_zcc_perm))

    buf.extend(zcc_data)

    # Fill 2 class_def_items
    class_def_bytes = struct.pack(
        "<IIIIIIII",
        t_idx["Lir/zehnbartar/app/MainActivity;"],
        0x0001,
        t_idx["Landroid/app/Activity;"],
        0,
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
        (0x1001, len(unique_param_tuples), type_lists_off),
        (0x2001, 5, code_items_start),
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
