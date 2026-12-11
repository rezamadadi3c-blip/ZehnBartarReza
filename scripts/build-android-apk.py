#!/usr/bin/env python3
"""
Builds a standalone, offline-ready, V1 + V2 signed Android APK (ZehnBartar-Android.apk)
and standalone HTML bundle from the built Vite client (dist/client).

Completely rewritten for maximum compatibility:
- NO resources.arsc (eliminates binary format issues)
- Minimal binary XML manifest
- Simple DEX bytecode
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
    js_safe = js_text.replace("</script>", "<\\/script>")

    html = f"""<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#080c16" />
    <title>\u0630\u0647\u0646 \u0628\u0631\u062a\u0631 | \u0646\u0633\u062e\u0647 \u0627\u0646\u062f\u0631\u0648\u06cc\u062f</title>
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
# 2. BUILD BINARY ANDROIDMANIFEST.XML (AXML) — MINIMAL, NO RESOURCES
# ==============================================================================
def build_android_manifest_axml() -> bytes:
    """
    Build a minimal binary XML manifest.
    NO resources.arsc needed — all values are inline strings or integers.
    """
    ANDROID_NS = "http://schemas.android.com/apk/res/android"

    # Android resource IDs for attributes we use
    ATTR_RES = {
        "theme": 0x01010000,
        "label": 0x01010001,
        "name": 0x01010003,
        "exported": 0x01010010,
        "configChanges": 0x0101001F,
        "minSdkVersion": 0x0101020C,
        "versionCode": 0x0101021B,
        "versionName": 0x0101021C,
        "targetSdkVersion": 0x01010270,
        "hardwareAccelerated": 0x010102D3,
        "usesCleartextTraffic": 0x010104EC,
    }

    # String pool: attr names first (with resource IDs), then all other strings
    attr_names_sorted = ["theme", "label", "name", "exported", "configChanges",
                         "minSdkVersion", "versionCode", "versionName",
                         "targetSdkVersion", "hardwareAccelerated", "usesCleartextTraffic"]

    other_strings = [
        "android",
        ANDROID_NS,
        "manifest",
        "package",
        "ir.zehnbartar.app",
        "6",       # versionCode as string (not used — we use int)
        "5.1.0",
        "uses-sdk",
        "uses-permission",
        "android.permission.INTERNET",
        "android.permission.RECORD_AUDIO",
        "android.permission.MODIFY_AUDIO_SETTINGS",
        "application",
        "\u0630\u0647\u0646 \u0628\u0631\u062a\u0631",
        "activity",
        "ir.zehnbartar.app.MainActivity",
        "intent-filter",
        "action",
        "android.intent.action.MAIN",
        "category",
        "android.intent.category.LAUNCHER",
    ]

    all_strings = attr_names_sorted + other_strings
    str_idx = {s: i for i, s in enumerate(all_strings)}

    NONE = 0xFFFFFFFF
    NS_IDX = str_idx[ANDROID_NS]

    # Build string pool chunk (UTF-16)
    def build_string_pool(strings: list[str]) -> bytes:
        offsets = []
        encoded_blobs = []
        cur = 0
        for s in strings:
            offsets.append(cur)
            u16 = s.encode("utf-16-le")
            char_len = len(u16) // 2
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

        header = struct.pack("<HHIIIIII",
            0x0001, header_size, total_size,
            len(strings), 0, 0,  # flags=0 means UTF-16
            strings_start, 0)
        return header + offsets_bytes + strings_data

    string_pool_chunk = build_string_pool(all_strings)

    # Resource map: maps first N string indices to android.R.attr resource IDs
    res_ids_payload = b"".join(struct.pack("<I", ATTR_RES[name]) for name in attr_names_sorted)
    res_map_chunk = struct.pack("<HHI", 0x0180, 8, 8 + len(res_ids_payload)) + res_ids_payload

    # XML element builders
    def ns_start(line: int) -> bytes:
        return struct.pack("<HHIIII", 0x0100, 16, 24, line, NONE, str_idx["android"]) + struct.pack("<I", NS_IDX)

    def ns_end(line: int) -> bytes:
        return struct.pack("<HHIIII", 0x0101, 16, 24, line, NONE, str_idx["android"]) + struct.pack("<I", NS_IDX)

    def attr_str(ns, name, val):
        return (ns, name, str_idx[val], 0x03, str_idx[val])

    def attr_int(ns, name, val, vtype=0x10):
        return (ns, name, NONE, vtype, val & 0xFFFFFFFF)

    def attr_bool(ns, name, val):
        return (ns, name, NONE, 0x12, 0xFFFFFFFF if val else 0)

    def attr_ref(ns, name, ref_id):
        return (ns, name, NONE, 0x01, ref_id)

    def start_elem(tag: str, line: int, attrs: list) -> bytes:
        # Sort attrs by resource ID (android-namespaced first, ascending)
        def sort_key(a):
            ns_i, name = a[0], a[1]
            if ns_i == NS_IDX and name in ATTR_RES:
                return (0, ATTR_RES[name], name)
            return (1, 0, name)

        sorted_attrs = sorted(attrs, key=sort_key)
        attr_bytes = b""
        for ns_i, name, raw_i, vtype, vdata in sorted_attrs:
            attr_bytes += struct.pack("<IIIHBBI",
                ns_i, str_idx[name], raw_i,
                8, 0, vtype, vdata)

        total = 36 + len(attr_bytes)
        return (struct.pack("<HHIIIIIHHHHHH",
            0x0102, 16, total, line, NONE,
            NONE, str_idx[tag],
            0x14, 0x14, len(sorted_attrs), 0, 0, 0)
            + attr_bytes)

    def end_elem(tag: str, line: int) -> bytes:
        return struct.pack("<HHIIII", 0x0103, 16, 24, line, NONE, NONE) + struct.pack("<I", str_idx[tag])

    # Build XML tree
    xml_nodes = b"".join([
        ns_start(2),
        start_elem("manifest", 2, [
            attr_int(NS_IDX, "versionCode", 6),
            attr_str(NS_IDX, "versionName", "5.1.0"),
            attr_str(NONE, "package", "ir.zehnbartar.app"),
        ]),
        start_elem("uses-sdk", 4, [
            attr_int(NS_IDX, "minSdkVersion", 24),
            attr_int(NS_IDX, "targetSdkVersion", 34),
        ]),
        end_elem("uses-sdk", 4),
        start_elem("uses-permission", 5, [
            attr_str(NS_IDX, "name", "android.permission.INTERNET"),
        ]),
        end_elem("uses-permission", 5),
        start_elem("uses-permission", 6, [
            attr_str(NS_IDX, "name", "android.permission.RECORD_AUDIO"),
        ]),
        end_elem("uses-permission", 6),
        start_elem("uses-permission", 7, [
            attr_str(NS_IDX, "name", "android.permission.MODIFY_AUDIO_SETTINGS"),
        ]),
        end_elem("uses-permission", 7),
        start_elem("application", 9, [
            attr_str(NS_IDX, "label", "\u0630\u0647\u0646 \u0628\u0631\u062a\u0631"),
            attr_bool(NS_IDX, "hardwareAccelerated", True),
            attr_bool(NS_IDX, "usesCleartextTraffic", True),
        ]),
        start_elem("activity", 10, [
            attr_ref(NS_IDX, "theme", 0x01030007),  # Theme.NoTitleBar.Fullscreen
            attr_str(NS_IDX, "name", "ir.zehnbartar.app.MainActivity"),
            attr_str(NS_IDX, "label", "\u0630\u0647\u0646 \u0628\u0631\u062a\u0631"),
            attr_bool(NS_IDX, "exported", True),
            attr_int(NS_IDX, "configChanges", 0x0FA0, 0x11),
        ]),
        start_elem("intent-filter", 12, []),
        start_elem("action", 13, [
            attr_str(NS_IDX, "name", "android.intent.action.MAIN"),
        ]),
        end_elem("action", 13),
        start_elem("category", 14, [
            attr_str(NS_IDX, "name", "android.intent.category.LAUNCHER"),
        ]),
        end_elem("category", 14),
        end_elem("intent-filter", 15),
        end_elem("activity", 16),
        end_elem("application", 17),
        end_elem("manifest", 18),
        ns_end(18),
    ])

    body = string_pool_chunk + res_map_chunk + xml_nodes
    xml_header = struct.pack("<HHI", 0x0003, 8, 8 + len(body))
    return xml_header + body


# ==============================================================================
# 3. BUILD DALVIK EXECUTABLE (CLASSES.DEX) — MINIMAL WEBVIEW LOADER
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
    """
    Minimal DEX: MainActivity that creates a WebView and loads the bundled HTML.
    """
    # String pool (must be sorted)
    strings = sorted([
        "<init>",
        "L",
        "Landroid/app/Activity;",
        "Landroid/content/Context;",
        "Landroid/os/Bundle;",
        "Landroid/view/View;",
        "Landroid/webkit/WebSettings;",
        "Landroid/webkit/WebView;",
        "Landroid/webkit/WebViewClient;",
        "Lir/zehnbartar/app/MainActivity;",
        "Ljava/lang/String;",
        "V",
        "VL",
        "VZ",
        "Z",
        "file:///android_asset/www/index.html",
        "getSettings",
        "loadUrl",
        "onCreate",
        "setAllowContentAccess",
        "setAllowFileAccess",
        "setAllowFileAccessFromFileURLs",
        "setAllowUniversalAccessFromFileURLs",
        "setContentView",
        "setDatabaseEnabled",
        "setDomStorageEnabled",
        "setJavaScriptEnabled",
        "setMediaPlaybackRequiresUserGesture",
        "setWebViewClient",
    ])
    s_idx = {s: i for i, s in enumerate(strings)}

    # Type descriptors (sorted by string index)
    type_descriptors = sorted([
        "Landroid/app/Activity;",
        "Landroid/content/Context;",
        "Landroid/os/Bundle;",
        "Landroid/view/View;",
        "Landroid/webkit/WebSettings;",
        "Landroid/webkit/WebView;",
        "Landroid/webkit/WebViewClient;",
        "Lir/zehnbartar/app/MainActivity;",
        "Ljava/lang/String;",
        "V",
        "Z",
    ], key=lambda d: s_idx[d])
    t_idx = {d: i for i, d in enumerate(type_descriptors)}

    # Proto IDs
    raw_protos = [
        ("V",  "V", []),
        ("VL", "V", ["Landroid/content/Context;"]),
        ("VL", "V", ["Landroid/os/Bundle;"]),
        ("VL", "V", ["Landroid/view/View;"]),
        ("VL", "V", ["Landroid/webkit/WebViewClient;"]),
        ("VL", "V", ["Ljava/lang/String;"]),
        ("VZ", "V", ["Z"]),
        ("L",  "Landroid/webkit/WebSettings;", []),
    ]

    def proto_sort_key(p):
        _, ret, params = p
        return (t_idx[ret], [t_idx[x] for x in params])

    protos = sorted(raw_protos, key=proto_sort_key)
    p_idx = {(ret, tuple(params)): i for i, (_, ret, params) in enumerate(protos)}

    # Method IDs
    raw_methods = [
        ("Landroid/app/Activity;", ("V", ()), "<init>"),
        ("Landroid/app/Activity;", ("V", ("Landroid/os/Bundle;",)), "onCreate"),
        ("Landroid/app/Activity;", ("V", ("Landroid/view/View;",)), "setContentView"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowContentAccess"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowFileAccess"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowFileAccessFromFileURLs"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setAllowUniversalAccessFromFileURLs"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setDatabaseEnabled"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setDomStorageEnabled"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setJavaScriptEnabled"),
        ("Landroid/webkit/WebSettings;", ("V", ("Z",)), "setMediaPlaybackRequiresUserGesture"),
        ("Landroid/webkit/WebView;", ("V", ("Landroid/content/Context;",)), "<init>"),
        ("Landroid/webkit/WebView;", ("Landroid/webkit/WebSettings;", ()), "getSettings"),
        ("Landroid/webkit/WebView;", ("V", ("Ljava/lang/String;",)), "loadUrl"),
        ("Landroid/webkit/WebView;", ("V", ("Landroid/webkit/WebViewClient;",)), "setWebViewClient"),
        ("Landroid/webkit/WebViewClient;", ("V", ()), "<init>"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ()), "<init>"),
        ("Lir/zehnbartar/app/MainActivity;", ("V", ("Landroid/os/Bundle;",)), "onCreate"),
    ]

    methods = sorted(raw_methods, key=lambda m: (t_idx[m[0]], s_idx[m[2]], p_idx[m[1]]))
    m_idx = {(m[0], m[2], m[1]): i for i, m in enumerate(methods)}

    # Bytecode helpers
    def assemble_code(registers, ins, outs, items):
        words = []
        for it in items:
            words.append(int(it) & 0xFFFF)
        insns_bytes = b"".join(struct.pack("<H", w) for w in words)
        return struct.pack("<HHHHII", registers, ins, outs, 0, 0, len(words)) + insns_bytes

    def inv(op, mid, regs):
        cnt = len(regs)
        r = regs + [0] * (5 - cnt)
        w0 = ((r[4] & 0xF) << 12) | ((cnt & 0xF) << 8) | (op & 0xFF)
        w2 = ((r[3] & 0xF) << 12) | ((r[2] & 0xF) << 8) | ((r[1] & 0xF) << 4) | (r[0] & 0xF)
        return [w0, mid, w2]

    # Method references
    m_act_init = m_idx[("Landroid/app/Activity;", "<init>", ("V", ()))]
    m_super_create = m_idx[("Landroid/app/Activity;", "onCreate", ("V", ("Landroid/os/Bundle;",)))]
    m_set_content = m_idx[("Landroid/app/Activity;", "setContentView", ("V", ("Landroid/view/View;",)))]
    m_wv_init = m_idx[("Landroid/webkit/WebView;", "<init>", ("V", ("Landroid/content/Context;",)))]
    m_get_settings = m_idx[("Landroid/webkit/WebView;", "getSettings", ("Landroid/webkit/WebSettings;", ()))]
    m_js = m_idx[("Landroid/webkit/WebSettings;", "setJavaScriptEnabled", ("V", ("Z",)))]
    m_dom = m_idx[("Landroid/webkit/WebSettings;", "setDomStorageEnabled", ("V", ("Z",)))]
    m_db = m_idx[("Landroid/webkit/WebSettings;", "setDatabaseEnabled", ("V", ("Z",)))]
    m_file = m_idx[("Landroid/webkit/WebSettings;", "setAllowFileAccess", ("V", ("Z",)))]
    m_cacc = m_idx[("Landroid/webkit/WebSettings;", "setAllowContentAccess", ("V", ("Z",)))]
    m_furl = m_idx[("Landroid/webkit/WebSettings;", "setAllowFileAccessFromFileURLs", ("V", ("Z",)))]
    m_uurl = m_idx[("Landroid/webkit/WebSettings;", "setAllowUniversalAccessFromFileURLs", ("V", ("Z",)))]
    m_media = m_idx[("Landroid/webkit/WebSettings;", "setMediaPlaybackRequiresUserGesture", ("V", ("Z",)))]
    m_wvc_init = m_idx[("Landroid/webkit/WebViewClient;", "<init>", ("V", ()))]
    m_set_wvc = m_idx[("Landroid/webkit/WebView;", "setWebViewClient", ("V", ("Landroid/webkit/WebViewClient;",)))]
    m_load_url = m_idx[("Landroid/webkit/WebView;", "loadUrl", ("V", ("Ljava/lang/String;",)))]

    # MainActivity.<init>()V
    code_init = assemble_code(1, 1, 1, [
        *inv(0x70, m_act_init, [0]),   # invoke-direct {v0}, Activity.<init>()V
        0x000E,                           # return-void
    ])

    # MainActivity.onCreate(Bundle)V
    code_create = assemble_code(6, 2, 3, [
        # super.onCreate(savedInstanceState)
        *inv(0x6F, m_super_create, [4, 5]),
        # new WebView(this)
        0x0122, t_idx["Landroid/webkit/WebView;"],    # new-instance v1, WebView
        *inv(0x70, m_wv_init, [1, 4]),                 # invoke-direct {v1, v4}, WebView.<init>(Context)
        # getSettings()
        *inv(0x6E, m_get_settings, [1]),                # invoke-virtual {v1}, getSettings()
        0x020C,                                          # move-result-object v2
        # Enable settings
        0x1012,                                          # const/4 v0, 1 (true)
        *inv(0x6E, m_js, [2, 0]),                       # setJavaScriptEnabled(true)
        *inv(0x6E, m_dom, [2, 0]),                      # setDomStorageEnabled(true)
        *inv(0x6E, m_db, [2, 0]),                       # setDatabaseEnabled(true)
        *inv(0x6E, m_file, [2, 0]),                     # setAllowFileAccess(true)
        *inv(0x6E, m_cacc, [2, 0]),                     # setAllowContentAccess(true)
        *inv(0x6E, m_furl, [2, 0]),                     # setAllowFileAccessFromFileURLs(true)
        *inv(0x6E, m_uurl, [2, 0]),                     # setAllowUniversalAccessFromFileURLs(true)
        0x0312,                                          # const/4 v3, 0 (false)
        *inv(0x6E, m_media, [2, 3]),                    # setMediaPlaybackRequiresUserGesture(false)
        # Set WebViewClient
        0x0322, t_idx["Landroid/webkit/WebViewClient;"],# new-instance v3, WebViewClient
        *inv(0x70, m_wvc_init, [3]),                    # invoke-direct {v3}, WebViewClient.<init>()
        *inv(0x6E, m_set_wvc, [1, 3]),                  # setWebViewClient(v3)
        # setContentView(webView)
        *inv(0x6E, m_set_content, [4, 1]),              # setContentView(v1)
        # loadUrl
        0x031A, s_idx["file:///android_asset/www/index.html"],  # const-string v3, URL
        *inv(0x6E, m_load_url, [1, 3]),                 # loadUrl(v3)
        0x000E,                                          # return-void
    ])

    # Assemble DEX file
    buf = bytearray(0x70)  # DEX header

    def align4():
        while len(buf) % 4 != 0:
            buf.append(0)

    # String IDs
    string_ids_off = len(buf)
    buf.extend(b"\x00" * (len(strings) * 4))

    # Type IDs
    type_ids_off = len(buf)
    for d in type_descriptors:
        buf.extend(struct.pack("<I", s_idx[d]))

    # Proto IDs
    proto_ids_off = len(buf)
    buf.extend(b"\x00" * (len(protos) * 12))

    # Method IDs (no field IDs needed)
    method_ids_off = len(buf)
    for cls_d, proto_key, mname in methods:
        buf.extend(struct.pack("<HHI", t_idx[cls_d], p_idx[proto_key], s_idx[mname]))

    # Class defs
    class_defs_off = len(buf)
    buf.extend(b"\x00" * 32)  # 1 class × 32 bytes

    data_off = len(buf)

    # Type lists for proto params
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

    # Fill proto IDs
    proto_bytes = bytearray()
    for shorty, ret, params in protos:
        p_off = param_list_offsets.get(tuple(params), 0)
        proto_bytes.extend(struct.pack("<III", s_idx[shorty], t_idx[ret], p_off))
    buf[proto_ids_off:proto_ids_off + len(proto_bytes)] = proto_bytes

    # Code items
    code_blobs = [
        ("main_init", code_init),
        ("main_create", code_create),
    ]
    align4()
    code_items_start = len(buf)
    code_offs = {}
    for cname, cbytes in code_blobs:
        align4()
        code_offs[cname] = len(buf)
        buf.extend(cbytes)

    # String data
    string_data_start = len(buf)
    str_offsets = []
    for s in strings:
        str_offsets.append(len(buf))
        raw_utf8 = s.encode("utf-8")
        buf.extend(uleb128(len(s)))
        buf.extend(raw_utf8)
        buf.append(0)

    str_id_bytes = b"".join(struct.pack("<I", o) for o in str_offsets)
    buf[string_ids_off:string_ids_off + len(str_id_bytes)] = str_id_bytes

    # class_data
    class_data_off = len(buf)

    m_main_init_id = m_idx[("Lir/zehnbartar/app/MainActivity;", "<init>", ("V", ()))]
    m_main_create_id = m_idx[("Lir/zehnbartar/app/MainActivity;", "onCreate", ("V", ("Landroid/os/Bundle;",)))]

    cd = bytearray()
    cd.extend(uleb128(0))                        # static_fields_size
    cd.extend(uleb128(0))                        # instance_fields_size (NO fields)
    cd.extend(uleb128(1))                        # direct_methods (<init>)
    cd.extend(uleb128(1))                        # virtual_methods (onCreate)

    # Direct method: <init>
    cd.extend(uleb128(m_main_init_id))
    cd.extend(uleb128(0x10001))  # ACC_PUBLIC | ACC_CONSTRUCTOR
    cd.extend(uleb128(code_offs["main_init"]))

    # Virtual method: onCreate
    cd.extend(uleb128(m_main_create_id))
    cd.extend(uleb128(0x0004))   # ACC_PROTECTED
    cd.extend(uleb128(code_offs["main_create"]))

    buf.extend(cd)

    # Class def
    class_def_bytes = struct.pack("<IIIIIIII",
        t_idx["Lir/zehnbartar/app/MainActivity;"],
        0x0001,  # ACC_PUBLIC
        t_idx["Landroid/app/Activity;"],
        0,       # no interfaces
        0xFFFFFFFF,  # no source file
        0,       # no annotations
        class_data_off,
        0,       # no static values
    )
    buf[class_defs_off:class_defs_off + 32] = class_def_bytes

    # Map list
    align4()
    map_off = len(buf)
    map_entries = [
        (0x0000, 1, 0),                       # header
        (0x0001, len(strings), string_ids_off), # string_ids
        (0x0002, len(type_descriptors), type_ids_off),  # type_ids
        (0x0003, len(protos), proto_ids_off),   # proto_ids
        (0x0005, len(methods), method_ids_off), # method_ids
        (0x0006, 1, class_defs_off),            # class_defs
        (0x1001, type_list_count, type_lists_off),  # type_lists
        (0x2001, len(code_blobs), code_items_start),  # code_items
        (0x2002, len(strings), string_data_start),   # string_data
        (0x2000, 1, class_data_off),            # class_data
        (0x1000, 1, map_off),                   # map_list
    ]
    buf.extend(struct.pack("<I", len(map_entries)))
    for mtype, msize, moff in map_entries:
        buf.extend(struct.pack("<HHI", mtype, 0, msize) + struct.pack("<I", moff))

    # Finalize DEX header
    file_size = len(buf)
    data_size = file_size - data_off

    header = bytearray(0x70)
    header[0:8] = b"dex\n035\x00"
    struct.pack_into("<IIIIIIIIIIIIIIIIIIII", header, 32,
        file_size, 0x70, 0x12345678,
        0, 0, map_off,
        len(strings), string_ids_off,
        len(type_descriptors), type_ids_off,
        len(protos), proto_ids_off,
        0, 0,  # no field_ids
        len(methods), method_ids_off,
        1, class_defs_off,
        data_size, data_off,
    )
    buf[0:0x70] = header

    # Compute checksums
    sha1 = hashlib.sha1(buf[32:]).digest()
    buf[12:32] = sha1
    adler = zlib.adler32(buf[12:]) & 0xFFFFFFFF
    struct.pack_into("<I", buf, 8, adler)

    return bytes(buf)


# ==============================================================================
# 4. SIGNING
# ==============================================================================
def generate_signing_credentials():
    priv_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([
        x509.NameAttribute(NameOID.COUNTRY_NAME, "IR"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Zehn Bartar"),
        x509.NameAttribute(NameOID.COMMON_NAME, "Zehn Bartar Release"),
    ])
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


def build_v1_signature_files(entries, priv_key, cert):
    manifest_lines = [
        "Manifest-Version: 1.0",
        "Created-By: ZehnBartar APK Builder 2.0",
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
        "Created-By: ZehnBartar APK Builder 2.0\r\n"
        f"SHA-256-Digest-Manifest: {main_digest_b64}\r\n"
        "X-Android-APK-Signed: 2\r\n\r\n"
    )
    sf_bytes = sf_header.encode("utf-8") + "".join(sf_entry_blocks).encode("utf-8")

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


# ==============================================================================
# 5. ZIP + ALIGNMENT
# ==============================================================================
def write_aligned_zip(entries):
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
            data_start = local_header_offset + 30 + len(name_bytes)
            pad = (4 - (data_start % 4)) % 4
            if pad > 0:
                extra = struct.pack("<HH", 0xD935, pad) + (b"\x00" * pad)

        local_header = struct.pack("<IHHHHHIIIHH",
            0x04034B50, 20, 0x0800, method, 0, 0x5421,
            crc, comp_size, uncomp_size,
            len(name_bytes), len(extra))
        local_parts.extend(local_header)
        local_parts.extend(name_bytes)
        local_parts.extend(extra)
        if method == 0:
            assert len(local_parts) % 4 == 0, f"Unaligned stored entry {name}"
        local_parts.extend(comp_data)

        cd_header = struct.pack("<IHHHHHHIIIHHHHHII",
            0x02014B50, 20, 20, 0x0800, method, 0, 0x5421,
            crc, comp_size, uncomp_size,
            len(name_bytes), 0, 0, 0, 0, 0, local_header_offset)
        cd_parts.extend(cd_header)
        cd_parts.extend(name_bytes)

    cd_offset = len(local_parts)
    cd_size = len(cd_parts)
    eocd = struct.pack("<IHHHHIIH",
        0x06054B50, 0, 0,
        len(entries), len(entries),
        cd_size, cd_offset, 0)
    return bytes(local_parts), bytes(cd_parts), eocd


# ==============================================================================
# 6. APK SIGNATURE SCHEME V2
# ==============================================================================
def compute_v2_chunk_digests(sections):
    CHUNK_SIZE = 1024 * 1024
    chunk_digests = []
    for sec in sections:
        offset = 0
        while offset < len(sec):
            chunk = sec[offset:offset + CHUNK_SIZE]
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


def len_prefixed(data):
    return struct.pack("<I", len(data)) + data


def sign_apk_v2(contents, central_dir, eocd, priv_key, cert):
    pub_key_spki = priv_key.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo)
    cert_der = cert.public_bytes(serialization.Encoding.DER)

    ALGO = 0x0103  # RSA-PKCS1-v1.5-SHA256

    def build_sig_block(top_digest, signature_bytes):
        digest_entry = len_prefixed(struct.pack("<I", ALGO) + len_prefixed(top_digest))
        digests_seq = len_prefixed(digest_entry)
        certs_seq = len_prefixed(len_prefixed(cert_der))
        attrs_seq = len_prefixed(b"")
        signed_data = digests_seq + certs_seq + attrs_seq

        sig_entry = len_prefixed(struct.pack("<I", ALGO) + len_prefixed(signature_bytes))
        signatures_seq = len_prefixed(sig_entry)

        signer = len_prefixed(
            len_prefixed(signed_data) + signatures_seq + len_prefixed(pub_key_spki))
        signers_seq = len_prefixed(signer)

        pair = struct.pack("<QI", 4 + len(signers_seq), 0x7109871A) + signers_seq

        total_unpadded = 8 + len(pair) + 8 + 16
        rem = total_unpadded % 4096
        padding_pair = b""
        if rem != 0:
            needed = 4096 - rem
            if needed < 12:
                needed += 4096
            pad_val_len = needed - 12
            padding_pair = struct.pack("<QI", 4 + pad_val_len, 0x42726577) + (b"\x00" * pad_val_len)

        pairs_blob = pair + padding_pair
        size_of_block = len(pairs_blob) + 8 + 16
        block = (struct.pack("<Q", size_of_block) + pairs_blob +
                 struct.pack("<Q", size_of_block) + b"APK Sig Block 42")
        return block, signed_data

    dummy_block, _ = build_sig_block(b"\x00" * 32, b"\x00" * 256)
    apk_sig_block_offset = len(contents)
    new_cd_offset = apk_sig_block_offset + len(dummy_block)

    eocd_for_v2 = bytearray(eocd)
    eocd_for_v2[16:20] = struct.pack("<I", apk_sig_block_offset)

    modified_eocd = bytearray(eocd)
    modified_eocd[16:20] = struct.pack("<I", new_cd_offset)

    real_top_digest = compute_v2_chunk_digests([contents, central_dir, bytes(eocd_for_v2)])
    _, real_signed_data = build_sig_block(real_top_digest, b"\x00" * 256)
    real_signature = priv_key.sign(real_signed_data, padding.PKCS1v15(), hashes.SHA256())
    assert len(real_signature) == 256

    final_block, _ = build_sig_block(real_top_digest, real_signature)
    assert len(final_block) == len(dummy_block)

    return contents + final_block + central_dir + bytes(modified_eocd)


# ==============================================================================
# MAIN
# ==============================================================================
def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print("1/4 Building self-contained offline HTML5 bundle...")
    standalone_html = build_self_contained_html()
    standalone_html_path = OUTPUT_DIR / "ZehnBartar-Standalone.html"
    standalone_html_path.write_bytes(standalone_html)

    print("2/4 Generating manifest, DEX...")
    manifest_axml = build_android_manifest_axml()
    classes_dex = build_classes_dex()

    print("3/4 Signing APK (V1 + V2)...")
    priv_key, cert = generate_signing_credentials()

    # NO resources.arsc — eliminates binary format issues
    app_entries = [
        ("AndroidManifest.xml", manifest_axml, True),
        ("classes.dex", classes_dex, True),
        ("assets/www/index.html", standalone_html, True),
    ]

    v1_meta_entries = build_v1_signature_files(app_entries, priv_key, cert)
    all_entries = app_entries + v1_meta_entries

    contents, central_dir, eocd = write_aligned_zip(all_entries)
    signed_apk = sign_apk_v2(contents, central_dir, eocd, priv_key, cert)

    apk_out_path = OUTPUT_DIR / APK_FILENAME
    apk_out_path.write_bytes(signed_apk)

    root_apk_path = ROOT / APK_FILENAME
    root_apk_path.write_bytes(signed_apk)

    print(f"4/4 Done! Created {root_apk_path} ({len(signed_apk) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
