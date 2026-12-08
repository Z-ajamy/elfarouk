#!/usr/bin/env python3
"""Safely patches Capacitor 6 AndroidManifest.xml with Elfarouk Egypt v4 permissions, queries, and attributes."""

import sys
import xml.etree.ElementTree as ET

ANDROID_NS = "http://schemas.android.com/apk/res/android"
TOOLS_NS = "http://schemas.android.com/tools"

PERMISSIONS = [
    ("android.permission.CAMERA", {}),
    ("android.permission.RECORD_AUDIO", {}),
    ("android.permission.MODIFY_AUDIO_SETTINGS", {}),
    ("android.permission.READ_CONTACTS", {}),
    ("android.permission.CALL_PHONE", {}),
    ("android.permission.READ_PHONE_STATE", {}),
    ("android.permission.READ_CALL_LOG", {}),
    ("android.permission.READ_MEDIA_IMAGES", {}),
    ("android.permission.READ_MEDIA_VIDEO", {}),
    ("android.permission.READ_MEDIA_AUDIO", {}),
    ("android.permission.POST_NOTIFICATIONS", {}),
    ("android.permission.SCHEDULE_EXACT_ALARM", {}),
    ("android.permission.USE_FULL_SCREEN_INTENT", {}),
    ("android.permission.WAKE_LOCK", {}),
    ("android.permission.VIBRATE", {}),
    ("android.permission.RECEIVE_BOOT_COMPLETED", {}),
    ("android.permission.MANAGE_EXTERNAL_STORAGE", {f"{{{TOOLS_NS}}}ignore": "ScopedStorage"}),
    ("android.permission.READ_EXTERNAL_STORAGE", {f"{{{ANDROID_NS}}}maxSdkVersion": "32"}),
    ("android.permission.WRITE_EXTERNAL_STORAGE", {f"{{{ANDROID_NS}}}maxSdkVersion": "29"}),
]


def patch_manifest(manifest_path: str) -> None:
    ET.register_namespace("android", ANDROID_NS)
    ET.register_namespace("tools", TOOLS_NS)

    tree = ET.parse(manifest_path)
    root = tree.getroot()

    existing_perms = set()
    for elem in root.findall("uses-permission"):
        name = elem.attrib.get(f"{{{ANDROID_NS}}}name")
        if name:
            existing_perms.add(name)

    app_idx = None
    for idx, child in enumerate(list(root)):
        if child.tag == "application":
            app_idx = idx
            break
    if app_idx is None:
        raise RuntimeError("<application> tag not found in AndroidManifest.xml")

    insert_pos = app_idx
    for perm_name, extra_attrs in PERMISSIONS:
        if perm_name not in existing_perms:
            attrs = {f"{{{ANDROID_NS}}}name": perm_name}
            attrs.update(extra_attrs)
            el = ET.Element("uses-permission", attrs)
            root.insert(insert_pos, el)
            insert_pos += 1

    # Ensure <uses-feature android:name="android.hardware.camera" android:required="false" />
    existing_features = {
        el.attrib.get(f"{{{ANDROID_NS}}}name") for el in root.findall("uses-feature")
    }
    if "android.hardware.camera" not in existing_features:
        uf = ET.Element("uses-feature", {
            f"{{{ANDROID_NS}}}name": "android.hardware.camera",
            f"{{{ANDROID_NS}}}required": "false",
        })
        root.insert(insert_pos, uf)
        insert_pos += 1

    # Add or enrich <queries> for camera/video capture, file viewers, WhatsApp Business, Maps, and Ride apps on Android 11+
    queries = root.find("queries")
    if queries is None:
        queries = ET.Element("queries")
        root.insert(insert_pos, queries)

    existing_q_packages = {
        pkg.attrib.get(f"{{{ANDROID_NS}}}name") for pkg in queries.findall("package")
    }
    for pkg_name in (
        "com.whatsapp.w4b",
        "com.google.android.apps.maps",
        "com.ubercab",
    ):
        if pkg_name not in existing_q_packages:
            ET.SubElement(queries, "package", {f"{{{ANDROID_NS}}}name": pkg_name})
            existing_q_packages.add(pkg_name)

    def _has_query_intent(action_val: str, attr_key: str = None, attr_val: str = None) -> bool:
        for q_int in queries.findall("intent"):
            act = q_int.find("action")
            if act is None or act.attrib.get(f"{{{ANDROID_NS}}}name") != action_val:
                continue
            if attr_key is None:
                return True
            data_el = q_int.find("data")
            if data_el is not None and data_el.attrib.get(f"{{{ANDROID_NS}}}{attr_key}") == attr_val:
                return True
        return False

    for action_name in (
        "android.media.action.IMAGE_CAPTURE",
        "android.media.action.VIDEO_CAPTURE",
        "android.intent.action.GET_CONTENT",
        "android.intent.action.OPEN_DOCUMENT",
        "android.intent.action.OPEN_DOCUMENT_TREE",
        "android.intent.action.DIAL",
        "android.intent.action.CALL",
    ):
        if not _has_query_intent(action_name):
            intent = ET.SubElement(queries, "intent")
            ET.SubElement(intent, "action", {f"{{{ANDROID_NS}}}name": action_name})

    for mime in ("video/*", "image/*", "application/pdf", "*/*"):
        if not _has_query_intent("android.intent.action.VIEW", "mimeType", mime):
            intent = ET.SubElement(queries, "intent")
            ET.SubElement(intent, "action", {f"{{{ANDROID_NS}}}name": "android.intent.action.VIEW"})
            ET.SubElement(intent, "data", {f"{{{ANDROID_NS}}}mimeType": mime})

    for scheme in ("geo", "https", "http", "uber", "tel"):
        if not _has_query_intent("android.intent.action.VIEW", "scheme", scheme):
            intent = ET.SubElement(queries, "intent")
            ET.SubElement(intent, "action", {f"{{{ANDROID_NS}}}name": "android.intent.action.VIEW"})
            ET.SubElement(intent, "data", {f"{{{ANDROID_NS}}}scheme": scheme})

    for mime in ("text/plain", "image/*", "video/*", "*/*"):
        if not _has_query_intent("android.intent.action.SEND", "mimeType", mime):
            intent = ET.SubElement(queries, "intent")
            ET.SubElement(intent, "action", {f"{{{ANDROID_NS}}}name": "android.intent.action.SEND"})
            ET.SubElement(intent, "data", {f"{{{ANDROID_NS}}}mimeType": mime})

    app_el = root.find("application")
    app_el.set(f"{{{ANDROID_NS}}}requestLegacyExternalStorage", "true")
    app_el.set(f"{{{ANDROID_NS}}}largeHeap", "true")
    app_el.set(f"{{{ANDROID_NS}}}networkSecurityConfig", "@xml/network_security_config")

    # Configure MainActivity for fast singleTask resume, full-screen lockscreen alarms, and config retention
    for act_el in app_el.findall("activity"):
        act_name = act_el.attrib.get(f"{{{ANDROID_NS}}}name", "")
        if "MainActivity" in act_name:
            act_el.set(f"{{{ANDROID_NS}}}launchMode", "singleTask")
            act_el.set(f"{{{ANDROID_NS}}}showWhenLocked", "true")
            act_el.set(f"{{{ANDROID_NS}}}turnScreenOn", "true")
            act_el.set(
                f"{{{ANDROID_NS}}}configChanges",
                "orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode",
            )

    # Ensure FileProvider is present
    has_provider = any(
        p.attrib.get(f"{{{ANDROID_NS}}}name") == "androidx.core.content.FileProvider"
        for p in app_el.findall("provider")
    )
    if not has_provider:
        prov = ET.SubElement(app_el, "provider", {
            f"{{{ANDROID_NS}}}name": "androidx.core.content.FileProvider",
            f"{{{ANDROID_NS}}}authorities": "${applicationId}.fileprovider",
            f"{{{ANDROID_NS}}}exported": "false",
            f"{{{ANDROID_NS}}}grantUriPermissions": "true",
        })
        ET.SubElement(prov, "meta-data", {
            f"{{{ANDROID_NS}}}name": "android.support.FILE_PROVIDER_PATHS",
            f"{{{ANDROID_NS}}}resource": "@xml/file_paths",
        })

    # Ensure ReminderAlarmReceiver & ReminderBootReceiver are registered
    existing_receivers = {
        r.attrib.get(f"{{{ANDROID_NS}}}name") for r in app_el.findall("receiver")
    }
    if ".ReminderAlarmReceiver" not in existing_receivers and "com.elfaroukegypt.app.ReminderAlarmReceiver" not in existing_receivers:
        ET.SubElement(app_el, "receiver", {
            f"{{{ANDROID_NS}}}name": "com.elfaroukegypt.app.ReminderAlarmReceiver",
            f"{{{ANDROID_NS}}}enabled": "true",
            f"{{{ANDROID_NS}}}exported": "false",
        })

    if ".ReminderBootReceiver" not in existing_receivers and "com.elfaroukegypt.app.ReminderBootReceiver" not in existing_receivers:
        boot_rx = ET.SubElement(app_el, "receiver", {
            f"{{{ANDROID_NS}}}name": "com.elfaroukegypt.app.ReminderBootReceiver",
            f"{{{ANDROID_NS}}}enabled": "true",
            f"{{{ANDROID_NS}}}exported": "true",
        })
        boot_if = ET.SubElement(boot_rx, "intent-filter")
        for action_name in (
            "android.intent.action.BOOT_COMPLETED",
            "android.intent.action.MY_PACKAGE_REPLACED",
            "android.intent.action.TIME_SET",
            "android.intent.action.TIMEZONE_CHANGED",
        ):
            ET.SubElement(boot_if, "action", {f"{{{ANDROID_NS}}}name": action_name})

    ET.indent(tree, space="    ")
    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: patch-android-manifest.py <AndroidManifest.xml>", file=sys.stderr)
        sys.exit(2)
    patch_manifest(sys.argv[1])
    print("Patched AndroidManifest.xml successfully.")
