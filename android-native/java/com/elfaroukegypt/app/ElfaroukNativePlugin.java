package com.elfaroukegypt.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.AudioAttributes;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.media.MediaRecorder;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "ElfaroukNative",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "audio", strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "cameraVideo", strings = { Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "phoneCall", strings = {
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.READ_CALL_LOG
        }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }),
        @Permission(alias = "legacyStorage", strings = {
            Manifest.permission.READ_EXTERNAL_STORAGE,
            Manifest.permission.WRITE_EXTERNAL_STORAGE
        })
    }
)
public class ElfaroukNativePlugin extends Plugin {
    private static final String PREFS_NAME = "elfarouk_native_prefs";
    private static final String KEY_SAF_URI = "saf_tree_uri";
    private static final String KEY_TRUSTED_UTC = "trusted_utc_ms";
    private static final String KEY_TRUSTED_ELAPSED = "trusted_elapsed_ms";
    private static final String KEY_MAX_SEEN_UTC = "max_seen_utc_ms";
    private static final String KEY_TRUSTED_SRC = "trusted_source";
    private static final String EXT_FOLDER_NAME = "ElfaroukEgypt";
    private static final long MIN_FREE_DISK_BYTES = 8L * 1024L * 1024L;
    private static final long MAX_VIDEO_CAPTURE_BYTES = 95L * 1024L * 1024L;
    private static final int MAX_VIDEO_CAPTURE_SEC = 180;
    private static final String[] TABLES = {
        "nodes", "materialGroups", "pricingNodes", "clientStatuses", "clients", "portfolio", "marketingLeads", "failureReasons", "calendarReminders", "tombstones"
    };

    private final ExecutorService ioExecutor = Executors.newFixedThreadPool(3);
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, Uri> safUriCache = Collections.synchronizedMap(
        new LinkedHashMap<String, Uri>(128, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Uri> eldest) {
                return size() > 400;
            }
        }
    );
    private LocalMediaServer mediaServer;
    private File pendingCameraTempFile;
    private String pendingMediaKind;
    private Ringtone activeRingtone;
    private JSObject pendingReminderTap;
    private final Object audioRecLock = new Object();
    private MediaRecorder nativeAudioRecorder;
    private File nativeAudioTempFile;
    private long nativeAudioStartMs = 0L;

    @Override
    public void load() {
        super.load();
        mediaServer = new LocalMediaServer(this::resolveMediaForServer);
        try {
            mediaServer.start();
        } catch (IOException ex) {
            android.util.Log.w("ElfaroukNative", "MediaServer startup error during load", ex);
        }
        if (getActivity() != null) {
            captureReminderTapFromIntent(getActivity().getIntent(), false);
        }
        ioExecutor.execute(this::cleanupStaleCacheFiles);
    }

    private void cleanupStaleCacheFiles() {
        long cutoff = System.currentTimeMillis() - (6L * 60L * 60L * 1000L);
        for (String dirName : new String[]{"cam_tmp", "aud_tmp", "exports", "stream_tmp"}) {
            File dir = new File(getContext().getCacheDir(), dirName);
            File[] files = dir.listFiles();
            if (files == null) continue;
            for (File f : files) {
                if (f != null && f.isFile() && f.lastModified() < cutoff) {
                    f.delete();
                }
            }
        }
    }

    private static boolean isBlockedMediaForDocumentPicker(String mime, String name) {
        String m = mime != null ? mime.toLowerCase(Locale.US) : "";
        if (m.startsWith("image/") || m.startsWith("video/") || m.startsWith("audio/")) {
            // Allow CAD vectors if ever tagged as image/vnd.dwg or image/vnd.dxf
            if (!m.contains("dwg") && !m.contains("dxf")) return true;
        }
        if (name == null) return false;
        String low = name.toLowerCase(Locale.US);
        return isVideoExt(low) || low.endsWith(".jpg") || low.endsWith(".jpeg")
            || low.endsWith(".png") || low.endsWith(".webp") || low.endsWith(".gif")
            || low.endsWith(".heic") || low.endsWith(".heif") || low.endsWith(".bmp")
            || low.endsWith(".mp3") || low.endsWith(".m4a") || low.endsWith(".wav")
            || low.endsWith(".aac") || low.endsWith(".ogg") || low.endsWith(".opus");
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        captureReminderTapFromIntent(intent, true);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getBoolean(KEY_PENDING_CALL_ACTIVE, false)) {
            prefs.edit().putBoolean(KEY_PENDING_CALL_LEFT, true).apply();
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopRingtoneInternal();
        releaseNativeAudioRecorderInternal(true);
        if (mediaServer != null) {
            mediaServer.stop();
        }
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private void ensureServerRunning() {
        if (mediaServer == null) {
            mediaServer = new LocalMediaServer(this::resolveMediaForServer);
        }
        try {
            mediaServer.start();
        } catch (IOException ex) {
            android.util.Log.w("ElfaroukNative", "MediaServer startup error during load", ex);
        }
    }

    /* ==================== STORAGE MODE & PERMISSIONS ==================== */

    private boolean hasAllFilesAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return hasLegacyStoragePermission();
    }

    private boolean hasLegacyStoragePermission() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private File getDefaultDirectRoot() {
        File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
        return new File(docs, EXT_FOLDER_NAME);
    }

    private File getLegacyAltDirectRoot() {
        return new File(Environment.getExternalStorageDirectory(), EXT_FOLDER_NAME);
    }

    private File getActiveDirectRoot() {
        File primary = getDefaultDirectRoot();
        if (hasDirectData(primary)) return primary;
        File alt = getLegacyAltDirectRoot();
        if (hasDirectData(alt)) return alt;
        return primary;
    }

    private Uri getPersistedSafTreeUri() {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_SAF_URI, null);
        if (raw == null || raw.isEmpty()) return null;
        try {
            Uri uri = Uri.parse(raw);
            List<UriPermission> perms = getContext().getContentResolver().getPersistedUriPermissions();
            for (UriPermission p : perms) {
                if (p.getUri().equals(uri) && p.isReadPermission() && p.isWritePermission()) {
                    return uri;
                }
            }
        } catch (Exception ex) {
            android.util.Log.d("ElfaroukNative", "Package query check skipped", ex);
        }
        return null;
    }

    private String getActiveStorageMode() {
        if (hasAllFilesAccess()) return "direct";
        if (getPersistedSafTreeUri() != null) return "saf";
        return "none";
    }

    private File getInternalFallbackRoot() {
        File f = new File(getContext().getFilesDir(), "ElfaroukLocalCache");
        if (!f.exists()) f.mkdirs();
        return f;
    }

    private boolean hasDirectData(File root) {
        if (root == null || !root.exists() || !root.isDirectory()) return false;
        if (new File(root, "meta.json").exists()) return true;
        if (new File(root, "db.json").exists()) return true;
        File recordsDir = new File(root, "records");
        if (recordsDir.exists() && recordsDir.isDirectory()) {
            for (String t : TABLES) {
                File td = new File(recordsDir, t);
                if (td.exists() && td.isDirectory()) {
                    String[] list = td.list((dir, name) -> name != null && name.endsWith(".json"));
                    if (list != null && list.length > 0) return true;
                }
            }
        }
        return false;
    }

    private static String normalizeRelPath(String rel) {
        if (rel == null) return "";
        String clean = rel.replace("\\", "/").trim();
        while (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.startsWith(EXT_FOLDER_NAME + "/")) {
            clean = clean.substring((EXT_FOLDER_NAME + "/").length());
        }
        if (clean.contains("..")) return "";
        return clean;
    }

    /* ==================== SAF HELPERS (DocumentsContract, zero extra dependencies) ==================== */

    private static class SafChild {
        String docId;
        String name;
        String mime;
        long size;
    }

    private Uri resolveSafAppRoot(Uri treeUri, boolean createIfMissing) {
        if (treeUri == null) return null;
        ContentResolver cr = getContext().getContentResolver();
        String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
        Uri baseDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);

        // If user picked "ElfaroukEgypt" directly, or picked a folder already holding meta.json / records / db.json, use it directly
        String baseName = querySafDisplayName(cr, baseDocUri);
        if (EXT_FOLDER_NAME.equalsIgnoreCase(baseName)) {
            return baseDocUri;
        }
        List<SafChild> children = listSafChildren(cr, treeUri, treeDocId);
        for (SafChild ch : children) {
            if ("meta.json".equals(ch.name) || "records".equals(ch.name) || "db.json".equals(ch.name)) {
                return baseDocUri;
            }
        }
        for (SafChild ch : children) {
            if (EXT_FOLDER_NAME.equalsIgnoreCase(ch.name) && DocumentsContract.Document.MIME_TYPE_DIR.equals(ch.mime)) {
                return DocumentsContract.buildDocumentUriUsingTree(treeUri, ch.docId);
            }
        }
        if (!createIfMissing) return null;
        try {
            return DocumentsContract.createDocument(cr, baseDocUri, DocumentsContract.Document.MIME_TYPE_DIR, EXT_FOLDER_NAME);
        } catch (Exception e) {
            return baseDocUri;
        }
    }

    private String querySafDisplayName(ContentResolver cr, Uri docUri) {
        try (Cursor c = cr.query(docUri, new String[]{ DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ex) {
            android.util.Log.d("ElfaroukNative", "Document display name lookup failed", ex);
        }
        return "";
    }

    private List<SafChild> listSafChildren(ContentResolver cr, Uri treeUri, String parentDocId) {
        List<SafChild> out = new ArrayList<>();
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] cols = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        };
        try (Cursor c = cr.query(childrenUri, cols, null, null, null)) {
            if (c != null) {
                while (c.moveToNext()) {
                    SafChild ch = new SafChild();
                    ch.docId = c.getString(0);
                    ch.name = c.getString(1);
                    ch.mime = c.getString(2);
                    ch.size = c.isNull(3) ? 0L : c.getLong(3);
                    out.add(ch);
                }
            }
        } catch (Exception ex) {
            android.util.Log.d("ElfaroukNative", "Tree document listing query failed", ex);
        }
        return out;
    }

    private Uri findOrCreateSafPath(Uri treeUri, String relPath, boolean createDirs, boolean createFile, String mimeType) {
        if (treeUri == null) return null;
        String clean = normalizeRelPath(relPath);
        String cacheKey = (!clean.isEmpty()) ? (treeUri.toString() + "|" + clean) : "";
        if (!createDirs && !createFile && !cacheKey.isEmpty()) {
            Uri cached = safUriCache.get(cacheKey);
            if (cached != null) return cached;
        }

        ContentResolver cr = getContext().getContentResolver();
        Uri appRoot = resolveSafAppRoot(treeUri, createDirs || createFile);
        if (appRoot == null) return null;

        if (clean.isEmpty()) return appRoot;

        String[] parts = clean.split("/");
        Uri curDir = appRoot;
        for (int i = 0; i < parts.length; i++) {
            String part = parts[i];
            if (part.isEmpty()) continue;
            boolean isLast = (i == parts.length - 1);
            String curDocId = DocumentsContract.getDocumentId(curDir);
            SafChild match = null;
            for (SafChild ch : listSafChildren(cr, treeUri, curDocId)) {
                if (part.equals(ch.name)) {
                    match = ch;
                    break;
                }
            }
            if (match != null) {
                Uri nextUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, match.docId);
                if (isLast) {
                    if (!cacheKey.isEmpty()) safUriCache.put(cacheKey, nextUri);
                    return nextUri;
                }
                curDir = nextUri;
            } else {
                if (isLast) {
                    if (!createFile) return null;
                    try {
                        String mt = (mimeType != null && !mimeType.isEmpty()) ? mimeType : LocalMediaServer.guessMimeType(part);
                        Uri created = DocumentsContract.createDocument(cr, curDir, mt, part);
                        if (created != null && !cacheKey.isEmpty()) safUriCache.put(cacheKey, created);
                        return created;
                    } catch (Exception e) {
                        return null;
                    }
                } else {
                    if (!createDirs) return null;
                    try {
                        curDir = DocumentsContract.createDocument(cr, curDir, DocumentsContract.Document.MIME_TYPE_DIR, part);
                        if (curDir == null) return null;
                    } catch (Exception e) {
                        return null;
                    }
                }
            }
        }
        return curDir;
    }

    private boolean hasSafData(Uri treeUri) {
        if (treeUri == null) return false;
        ContentResolver cr = getContext().getContentResolver();
        Uri appRoot = resolveSafAppRoot(treeUri, false);
        if (appRoot == null) return false;
        String rootDocId = DocumentsContract.getDocumentId(appRoot);
        for (SafChild ch : listSafChildren(cr, treeUri, rootDocId)) {
            if ("meta.json".equals(ch.name) || "db.json".equals(ch.name)) return true;
            if ("records".equals(ch.name) && DocumentsContract.Document.MIME_TYPE_DIR.equals(ch.mime)) {
                for (SafChild tblDir : listSafChildren(cr, treeUri, ch.docId)) {
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(tblDir.mime)) {
                        for (SafChild rec : listSafChildren(cr, treeUri, tblDir.docId)) {
                            if (rec.name != null && rec.name.endsWith(".json")) return true;
                        }
                    }
                }
            }
        }
        return false;
    }

    /* ==================== PLUGIN STATUS & SETUP METHODS ==================== */

    private JSObject buildStatusObject() {
        ensureServerRunning();
        String mode = getActiveStorageMode();
        Uri safUri = getPersistedSafTreeUri();
        boolean allFiles = hasAllFilesAccess();
        File directRoot = getActiveDirectRoot();

        boolean hasExtData = false;
        String displayPath = directRoot.getAbsolutePath();

        if ("direct".equals(mode)) {
            hasExtData = hasDirectData(directRoot);
        } else if ("saf".equals(mode) && safUri != null) {
            hasExtData = hasSafData(safUri);
            displayPath = "مجلد خارجي مخصص (SAF)";
        }

        JSObject ret = new JSObject();
        ret.put("isNative", true);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("hasAllFilesAccess", allFiles);
        ret.put("hasLegacyAccess", hasLegacyStoragePermission());
        ret.put("hasSafTree", safUri != null);
        ret.put("safUri", safUri != null ? safUri.toString() : "");
        ret.put("externalPath", displayPath);
        ret.put("activeMode", mode);
        ret.put("hasExternalData", hasExtData);
        ret.put("mediaServerUrl", mediaServer != null ? mediaServer.getBaseUrl() : "");
        return ret;
    }

    @PluginMethod
    public void getStorageStatus(PluginCall call) {
        ioExecutor.execute(() -> call.resolve(buildStatusObject()));
    }

    @PluginMethod
    public void requestStorageAccess(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (Environment.isExternalStorageManager()) {
                call.resolve(buildStatusObject());
                return;
            }
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                startActivityForResult(call, intent, "onStorageSettingsResult");
            } catch (Exception e) {
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                    startActivityForResult(call, intent, "onStorageSettingsResult");
                } catch (Exception ex) {
                    call.reject("تعذر فتح إعدادات صلاحية الملفات");
                }
            }
        } else {
            if (hasLegacyStoragePermission()) {
                call.resolve(buildStatusObject());
            } else {
                requestPermissionForAlias("legacyStorage", call, "onLegacyStoragePerm");
            }
        }
    }

    @ActivityCallback
    private void onStorageSettingsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        ioExecutor.execute(() -> call.resolve(buildStatusObject()));
    }

    @PermissionCallback
    private void onLegacyStoragePerm(PluginCall call) {
        if (call == null) return;
        ioExecutor.execute(() -> call.resolve(buildStatusObject()));
    }

    @PluginMethod
    public void pickSafFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "onSafFolderPicked");
    }

    @ActivityCallback
    private void onSafFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = buildStatusObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri treeUri = result.getData().getData();
        int takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
        } catch (Exception ex) {
            android.util.Log.w("ElfaroukNative", "Persistable SAF URI permission warning", ex);
        }
        getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString(KEY_SAF_URI, treeUri.toString()).apply();
        safUriCache.clear();

        ioExecutor.execute(() -> {
            JSObject ret = buildStatusObject();
            ret.put("cancelled", false);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void clearSafFolder(PluginCall call) {
        getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().remove(KEY_SAF_URI).apply();
        safUriCache.clear();
        ioExecutor.execute(() -> call.resolve(buildStatusObject()));
    }

    /* ==================== NON-OVERWRITING EXTERNAL SCAN / READ / WRITE ==================== */

    @PluginMethod
    public void scanExternalAll(PluginCall call) {
        ioExecutor.execute(() -> {
            try {
                String mode = getActiveStorageMode();
                JSObject result = new JSObject();
                result.put("activeMode", mode);

                if ("none".equals(mode)) {
                    result.put("foundAny", false);
                    result.put("permissionMissing", true);
                    call.resolve(result);
                    return;
                }

                boolean foundAny = false;
                String metaJson = null;
                String legacyDbJson = null;
                JSObject tablesObj = new JSObject();

                if ("direct".equals(mode)) {
                    File root = getActiveDirectRoot();
                    File metaFile = new File(root, "meta.json");
                    if (metaFile.exists() && metaFile.isFile()) {
                        metaJson = readFileText(metaFile);
                        if (metaJson != null) foundAny = true;
                    }
                    File recordsDir = new File(root, "records");
                    for (String t : TABLES) {
                        JSArray arr = new JSArray();
                        File td = new File(recordsDir, t);
                        if (td.exists() && td.isDirectory()) {
                            File[] files = td.listFiles((dir, name) -> name != null && name.endsWith(".json"));
                            if (files != null) {
                                Arrays.sort(files, (a, b) -> a.getName().compareTo(b.getName()));
                                for (File f : files) {
                                    String raw = readFileText(f);
                                    if (raw != null && !raw.trim().isEmpty()) {
                                        try {
                                            arr.put(new JSONObject(raw));
                                            foundAny = true;
                                        } catch (Exception ex) {
                                            android.util.Log.w("ElfaroukNative", "Skipped malformed NDJSON line during external table load", ex);
                                        }
                                    }
                                }
                            }
                        }
                        tablesObj.put(t, arr);
                    }
                    if (!foundAny) {
                        File legacyDb = new File(root, "db.json");
                        if (legacyDb.exists() && legacyDb.isFile()) {
                            legacyDbJson = readFileText(legacyDb);
                            if (legacyDbJson != null) foundAny = true;
                        }
                    }
                } else if ("saf".equals(mode)) {
                    Uri treeUri = getPersistedSafTreeUri();
                    Uri appRoot = resolveSafAppRoot(treeUri, false);
                    ContentResolver cr = getContext().getContentResolver();
                    if (appRoot != null) {
                        String rootDocId = DocumentsContract.getDocumentId(appRoot);
                        SafChild recordsFolder = null;
                        SafChild legacyDbFile = null;
                        for (SafChild ch : listSafChildren(cr, treeUri, rootDocId)) {
                            if ("meta.json".equals(ch.name)) {
                                Uri u = DocumentsContract.buildDocumentUriUsingTree(treeUri, ch.docId);
                                metaJson = readSafText(cr, u);
                                if (metaJson != null) foundAny = true;
                            } else if ("records".equals(ch.name) && DocumentsContract.Document.MIME_TYPE_DIR.equals(ch.mime)) {
                                recordsFolder = ch;
                            } else if ("db.json".equals(ch.name)) {
                                legacyDbFile = ch;
                            }
                        }
                        for (String t : TABLES) tablesObj.put(t, new JSArray());
                        if (recordsFolder != null) {
                            for (SafChild tDir : listSafChildren(cr, treeUri, recordsFolder.docId)) {
                                if (!DocumentsContract.Document.MIME_TYPE_DIR.equals(tDir.mime)) continue;
                                if (!tablesObj.has(tDir.name)) continue;
                                JSArray arr = new JSArray();
                                for (SafChild rf : listSafChildren(cr, treeUri, tDir.docId)) {
                                    if (rf.name == null || !rf.name.endsWith(".json")) continue;
                                    Uri ru = DocumentsContract.buildDocumentUriUsingTree(treeUri, rf.docId);
                                    String raw = readSafText(cr, ru);
                                    if (raw != null && !raw.trim().isEmpty()) {
                                        try {
                                            arr.put(new JSONObject(raw));
                                            foundAny = true;
                                        } catch (Exception ex) {
                                            android.util.Log.w("ElfaroukNative", "Skipped malformed NDJSON line during external table load", ex);
                                        }
                                    }
                                }
                                tablesObj.put(tDir.name, arr);
                            }
                        }
                        if (!foundAny && legacyDbFile != null) {
                            Uri lu = DocumentsContract.buildDocumentUriUsingTree(treeUri, legacyDbFile.docId);
                            legacyDbJson = readSafText(cr, lu);
                            if (legacyDbJson != null) foundAny = true;
                        }
                    }
                }

                result.put("foundAny", foundAny);
                result.put("metaJson", metaJson != null ? metaJson : "");
                result.put("legacyDbJson", legacyDbJson != null ? legacyDbJson : "");
                result.put("tables", tablesObj);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("فشل مسح المجلد الخارجي: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void writeExternalText(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        String data = call.getString("data", "");
        if (relPath.isEmpty()) {
            call.reject("[IO_FAILED] Invalid relPath");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                byte[] bytes = (data != null ? data : "").getBytes(StandardCharsets.UTF_8);
                boolean ok = writeBytesToStorage(relPath, bytes, "application/json");
                JSObject ret = new JSObject();
                ret.put("ok", ok);
                ret.put("verified", ok);
                ret.put("bytesWritten", ok ? bytes.length : 0);
                if (!ok) {
                    ret.put("errorCode", "IO_VERIFICATION_FAILED");
                }
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "[IO_FAILED] Write failed");
            }
        });
    }

    @PluginMethod
    public void verifyExternalFileExists(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        if (relPath.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("exists", false);
            call.resolve(ret);
            return;
        }
        ioExecutor.execute(() -> {
            boolean exists = false;
            long size = 0L;
            String mode = getActiveStorageMode();
            if ("direct".equals(mode)) {
                File f = new File(getActiveDirectRoot(), relPath);
                if (f.exists() && f.isFile() && f.length() > 0) {
                    exists = true;
                    size = f.length();
                }
            } else if ("saf".equals(mode)) {
                Uri treeUri = getPersistedSafTreeUri();
                Uri u = findOrCreateSafPath(treeUri, relPath, false, false, null);
                if (u != null) {
                    exists = true;
                    try (ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(u, "r")) {
                        if (pfd != null) size = pfd.getStatSize();
                    } catch (Exception ignored) {
                        exists = false;
                    }
                }
            } else {
                File fb = new File(getInternalFallbackRoot(), relPath);
                if (fb.exists() && fb.isFile() && fb.length() > 0) {
                    exists = true;
                    size = fb.length();
                }
            }
            JSObject ret = new JSObject();
            ret.put("exists", exists);
            ret.put("size", Math.max(0L, size));
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void readExternalText(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        if (relPath.isEmpty()) {
            call.reject("Invalid relPath");
            return;
        }
        ioExecutor.execute(() -> {
            String mode = getActiveStorageMode();
            String content = null;
            if ("direct".equals(mode)) {
                File f = new File(getActiveDirectRoot(), relPath);
                if (f.exists() && f.isFile()) content = readFileText(f);
            } else if ("saf".equals(mode)) {
                Uri treeUri = getPersistedSafTreeUri();
                Uri u = findOrCreateSafPath(treeUri, relPath, false, false, null);
                if (u != null) content = readSafText(getContext().getContentResolver(), u);
            }
            JSObject ret = new JSObject();
            ret.put("found", content != null);
            ret.put("data", content != null ? content : "");
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void deleteExternalFile(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        if (relPath.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        ioExecutor.execute(() -> {
            boolean ok = deleteFromStorage(relPath);
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getExternalStats(PluginCall call) {
        ioExecutor.execute(() -> {
            String mode = getActiveStorageMode();
            long[] stats = new long[3]; // [recordFiles, mediaFiles, mediaBytes]
            if ("direct".equals(mode)) {
                File root = getActiveDirectRoot();
                countDirStats(new File(root, "records"), stats, true);
                countDirStats(new File(root, "media"), stats, false);
                countDirStats(new File(root, "excel"), stats, false);
            } else if ("saf".equals(mode)) {
                Uri treeUri = getPersistedSafTreeUri();
                Uri appRoot = resolveSafAppRoot(treeUri, false);
                if (appRoot != null) {
                    countSafStats(getContext().getContentResolver(), treeUri, DocumentsContract.getDocumentId(appRoot), stats, 0);
                }
            }
            JSObject ret = new JSObject();
            ret.put("recordFiles", stats[0]);
            ret.put("mediaFiles", stats[1]);
            ret.put("totalBytes", stats[2]);
            ret.put("activeMode", mode);
            call.resolve(ret);
        });
    }

    private void countDirStats(File dir, long[] stats, boolean isRecords) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File f : children) {
            if (f.isDirectory()) {
                countDirStats(f, stats, isRecords);
            } else {
                if (isRecords) stats[0]++;
                else stats[1]++;
                stats[2] += f.length();
            }
        }
    }

    private void countSafStats(ContentResolver cr, Uri treeUri, String parentDocId, long[] stats, int depth) {
        if (depth > 4) return;
        for (SafChild ch : listSafChildren(cr, treeUri, parentDocId)) {
            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(ch.mime)) {
                countSafStats(cr, treeUri, ch.docId, stats, depth + 1);
            } else {
                if (ch.name != null && ch.name.endsWith(".json") && depth >= 2) stats[0]++;
                else stats[1]++;
                stats[2] += Math.max(0, ch.size);
            }
        }
    }

    /* ==================== MEDIA STREAMING & BASE64 SAVE ==================== */

    private LocalMediaServer.ResolvedTarget resolveMediaForServer(String rawRel) {
        String rel = normalizeRelPath(rawRel);
        if (rel.isEmpty()) return null;
        String mode = getActiveStorageMode();
        if ("direct".equals(mode)) {
            File f = new File(getActiveDirectRoot(), rel);
            if (!f.exists() || !f.isFile()) {
                // Fallback to internal cache if saved prior to permission grant
                f = new File(getInternalFallbackRoot(), rel);
                if (!f.exists() || !f.isFile()) return null;
            }
            LocalMediaServer.ResolvedTarget t = new LocalMediaServer.ResolvedTarget();
            t.file = f;
            t.size = f.length();
            t.mimeType = LocalMediaServer.guessMimeType(rel);
            return t;
        } else if ("saf".equals(mode)) {
            Uri treeUri = getPersistedSafTreeUri();
            Uri u = findOrCreateSafPath(treeUri, rel, false, false, null);
            if (u != null) {
                LocalMediaServer.ResolvedTarget t = new LocalMediaServer.ResolvedTarget();
                t.safUri = u;
                t.contentResolver = getContext().getContentResolver();
                t.mimeType = LocalMediaServer.guessMimeType(rel);
                return t;
            }
        }
        File fb = new File(getInternalFallbackRoot(), rel);
        if (fb.exists() && fb.isFile()) {
            LocalMediaServer.ResolvedTarget t = new LocalMediaServer.ResolvedTarget();
            t.file = fb;
            t.size = fb.length();
            t.mimeType = LocalMediaServer.guessMimeType(rel);
            return t;
        }
        return null;
    }

    @PluginMethod
    public void getMediaStreamUrl(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        JSObject ret = new JSObject();
        if (relPath.isEmpty()) {
            ret.put("url", "");
            call.resolve(ret);
            return;
        }
        ensureServerRunning();
        String url = mediaServer.buildUrl(relPath);
        ret.put("url", url);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveBase64Media(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        String b64 = call.getString("base64", "");
        if (relPath.isEmpty() || b64.isEmpty()) {
            call.reject("[IO_FAILED] Missing relPath or base64");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                boolean ok = writeBytesToStorage(relPath, bytes, LocalMediaServer.guessMimeType(relPath));
                if (!ok) {
                    call.reject("[IO_VERIFICATION_FAILED] File verification failed after write");
                    return;
                }
                ensureServerRunning();
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("verified", true);
                ret.put("filePath", relPath);
                ret.put("size", bytes.length);
                ret.put("streamUrl", mediaServer.buildUrl(relPath));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "[IO_FAILED] Failed to save binary media");
            }
        });
    }

    @PluginMethod
    public void appendMediaChunk(PluginCall call) {
        String uploadId = call.getString("uploadId", "").replaceAll("[^a-zA-Z0-9_-]", "");
        String b64 = call.getString("base64", "");
        String ext = extractExt(call.getString("ext", "webm"), "webm");
        if (uploadId.isEmpty() || b64.isEmpty()) {
            call.reject("[IO_FAILED] Missing uploadId or base64 chunk");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                byte[] chunk = Base64.decode(b64, Base64.DEFAULT);
                File tmpDir = new File(getContext().getCacheDir(), "stream_tmp");
                if (!tmpDir.exists()) tmpDir.mkdirs();
                ensureFreeSpaceForFile(tmpDir, chunk.length);
                File stageFile = new File(tmpDir, uploadId + "." + ext);
                if (stageFile.length() + chunk.length > MAX_VIDEO_CAPTURE_BYTES) {
                    call.reject("[STORAGE_FULL] تم بلوغ الحد الأقصى لحجم الفيديو المسجل");
                    return;
                }
                try (FileOutputStream fos = new FileOutputStream(stageFile, true)) {
                    fos.write(chunk);
                    fos.flush();
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("totalBytes", stageFile.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "[IO_FAILED] Chunk append failed");
            }
        });
    }

    @PluginMethod
    public void finalizeChunkedMedia(PluginCall call) {
        String uploadId = call.getString("uploadId", "").replaceAll("[^a-zA-Z0-9_-]", "");
        String ext = extractExt(call.getString("ext", "webm"), "webm");
        String origName = call.getString("name", uploadId + "." + ext);
        boolean discard = Boolean.TRUE.equals(call.getBoolean("discard", false));
        if (uploadId.isEmpty()) {
            call.reject("[IO_FAILED] Missing uploadId");
            return;
        }
        ioExecutor.execute(() -> {
            File tmpDir = new File(getContext().getCacheDir(), "stream_tmp");
            File stageFile = new File(tmpDir, uploadId + "." + ext);
            try {
                if (discard || !stageFile.exists() || stageFile.length() == 0) {
                    if (stageFile.exists()) stageFile.delete();
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("discarded", true);
                    call.resolve(ret);
                    return;
                }
                JSObject item = processAndSaveVideoFile(stageFile, origName);
                item.put("ok", true);
                item.put("verified", true);
                call.resolve(item);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "[IO_FAILED] Finalize streamed video failed");
            } finally {
                if (stageFile.exists()) stageFile.delete();
            }
        });
    }

    /* ==================== DIRECT CAMERA PHOTO & VIDEO RECORDING ==================== */

    @PluginMethod
    public void ensureAudioPermission(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        } else {
            requestPermissionForAlias("audio", call, "onAudioPermResult");
        }
    }

    @PermissionCallback
    private void onAudioPermResult(PluginCall call) {
        if (call == null) return;
        boolean granted = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    private void releaseNativeAudioRecorderInternal(boolean deleteTemp) {
        synchronized (audioRecLock) {
            if (nativeAudioRecorder != null) {
                try {
                    nativeAudioRecorder.stop();
                } catch (RuntimeException ex) {
                    android.util.Log.d("ElfaroukNative", "Audio recorder stop ignored during cleanup", ex);
                }
                try {
                    nativeAudioRecorder.reset();
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "Audio recorder reset ignored", ex);
                }
                try {
                    nativeAudioRecorder.release();
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "Audio recorder release ignored", ex);
                }
                nativeAudioRecorder = null;
            }
            if (deleteTemp && nativeAudioTempFile != null && nativeAudioTempFile.exists()) {
                nativeAudioTempFile.delete();
                nativeAudioTempFile = null;
            }
            nativeAudioStartMs = 0L;
        }
    }

    @PluginMethod
    public void startNativeAudioRecord(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("audio", call, "onAudioPermForNativeRec");
        } else {
            beginNativeAudioRecording(call);
        }
    }

    @PermissionCallback
    private void onAudioPermForNativeRec(PluginCall call) {
        if (call == null) return;
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            beginNativeAudioRecording(call);
        } else {
            call.reject("يرجى السماح بصلاحية الميكروفون للتسجيل الصوتي");
        }
    }

    private void beginNativeAudioRecording(PluginCall call) {
        mainHandler.post(() -> {
            releaseNativeAudioRecorderInternal(true);
            synchronized (audioRecLock) {
                try {
                    File cacheDir = new File(getContext().getCacheDir(), "aud_tmp");
                    if (!cacheDir.exists()) cacheDir.mkdirs();
                    ensureFreeSpaceForFile(cacheDir, 2L * 1024L * 1024L);
                    nativeAudioTempFile = new File(cacheDir, "rec_" + System.currentTimeMillis() + "_" + shortRand() + ".m4a");

                    MediaRecorder rec = initAndStartMediaRecorder(nativeAudioTempFile, true);
                    if (rec == null) {
                        rec = initAndStartMediaRecorder(nativeAudioTempFile, false);
                    }
                    if (rec == null) {
                        throw new IllegalStateException("تعذر تهيئة مسجل الصوت على الجهاز");
                    }

                    nativeAudioRecorder = rec;
                    nativeAudioStartMs = SystemClock.elapsedRealtime();

                    JSObject ret = new JSObject();
                    ret.put("started", true);
                    call.resolve(ret);
                } catch (Exception e) {
                    releaseNativeAudioRecorderInternal(true);
                    call.reject("تعذر بدء التسجيل الصوتي: " + e.getMessage());
                }
            }
        });
    }

    private MediaRecorder initAndStartMediaRecorder(File outFile, boolean highQuality) {
        MediaRecorder rec = null;
        try {
            rec = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
                ? new MediaRecorder(getContext())
                : new MediaRecorder();
            rec.setAudioSource(MediaRecorder.AudioSource.MIC);
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            if (highQuality) {
                rec.setAudioSamplingRate(44100);
                rec.setAudioEncodingBitRate(96000);
            }
            rec.setMaxDuration(180000);
            rec.setOutputFile(outFile.getAbsolutePath());
            rec.prepare();
            rec.start();
            return rec;
        } catch (Exception ex) {
            android.util.Log.w("ElfaroukNative", "MediaRecorder setup attempt (hq=" + highQuality + ") failed", ex);
            if (rec != null) {
                try { rec.reset(); } catch (Exception ignored) { android.util.Log.d("ElfaroukNative", "reset ignored", ignored); }
                try { rec.release(); } catch (Exception ignored) { android.util.Log.d("ElfaroukNative", "release ignored", ignored); }
            }
            return null;
        }
    }

    @PluginMethod
    public void stopNativeAudioRecord(PluginCall call) {
        final boolean discard = Boolean.TRUE.equals(call.getBoolean("discard", false));
        final MediaRecorder rec;
        final File tmp;
        final long startMs;

        synchronized (audioRecLock) {
            rec = nativeAudioRecorder;
            tmp = nativeAudioTempFile;
            startMs = nativeAudioStartMs;
            nativeAudioRecorder = null;
            nativeAudioTempFile = null;
            nativeAudioStartMs = 0L;
        }

        if (rec != null) {
            try {
                rec.stop();
            } catch (RuntimeException ex) {
                android.util.Log.d("ElfaroukNative", "Audio stop ignored (likely too short)", ex);
            }
            try {
                rec.reset();
            } catch (Exception ex) {
                android.util.Log.d("ElfaroukNative", "Audio reset ignored", ex);
            }
            try {
                rec.release();
            } catch (Exception ex) {
                android.util.Log.d("ElfaroukNative", "Audio release ignored", ex);
            }
        }

        if (discard || tmp == null || !tmp.exists() || tmp.length() == 0) {
            if (tmp != null && tmp.exists()) tmp.delete();
            JSObject ret = new JSObject();
            ret.put("cancelled", discard);
            ret.put("empty", !discard);
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            try {
                long elapsedSec = Math.max(1L, Math.round((SystemClock.elapsedRealtime() - startMs) / 1000.0));
                long durSec = elapsedSec;
                MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                try {
                    mmr.setDataSource(tmp.getAbsolutePath());
                    String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                    if (durStr != null) {
                        long ms = Long.parseLong(durStr);
                        if (ms > 0) durSec = Math.max(1L, Math.round(ms / 1000.0));
                    }
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "Audio duration fallback to elapsed time", ex);
                } finally {
                    try { mmr.release(); } catch (Exception ignored) {
                        android.util.Log.d("ElfaroukNative", "MMR release warning", ignored);
                    }
                }

                byte[] bytes;
                try (FileInputStream fis = new FileInputStream(tmp);
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192];
                    int r;
                    while ((r = fis.read(buf)) > 0) bos.write(buf, 0, r);
                    bytes = bos.toByteArray();
                }

                if (bytes.length == 0) {
                    JSObject ret = new JSObject();
                    ret.put("cancelled", false);
                    ret.put("empty", true);
                    call.resolve(ret);
                    return;
                }

                String key = "aud_" + System.currentTimeMillis() + "_" + shortRand();
                String rel = "media/" + key + ".m4a";
                boolean saved = writeBytesToStorage(rel, bytes, "audio/mp4");
                if (!saved) {
                    call.reject("تعذر حفظ التسجيل الصوتي في التخزين المستقل");
                    return;
                }
                ensureServerRunning();

                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("empty", false);
                ret.put("verified", true);
                ret.put("id", key);
                ret.put("name", key + ".m4a");
                ret.put("filePath", rel);
                ret.put("mimeType", "audio/mp4");
                ret.put("size", bytes.length);
                ret.put("durationSec", durSec);
                ret.put("streamUrl", mediaServer.buildUrl(rel));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("فشل حفظ التسجيل الصوتي: " + e.getMessage());
            } finally {
                if (tmp.exists()) tmp.delete();
            }
        });
    }

    @PluginMethod
    public void capturePhoto(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "onCameraPermForPhoto");
        } else {
            launchPhotoCamera(call);
        }
    }

    @PermissionCallback
    private void onCameraPermForPhoto(PluginCall call) {
        if (call == null) return;
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            launchPhotoCamera(call);
        } else {
            call.reject("يرجى السماح بصلاحية الكاميرا لالتقاط الصور");
        }
    }

    private void launchPhotoCamera(PluginCall call) {
        try {
            File cacheDir = new File(getContext().getCacheDir(), "cam_tmp");
            if (!cacheDir.exists()) cacheDir.mkdirs();
            pendingCameraTempFile = new File(cacheDir, "photo_" + System.currentTimeMillis() + ".jpg");
            pendingMediaKind = "image";
            Uri photoUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", pendingCameraTempFile);

            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(call, intent, "onPhotoCaptured");
        } catch (Exception e) {
            call.reject("تعذر فتح الكاميرا: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void onPhotoCaptured(PluginCall call, ActivityResult result) {
        if (call == null) return;
        File temp = pendingCameraTempFile;
        pendingCameraTempFile = null;

        if (result.getResultCode() != Activity.RESULT_OK) {
            if (temp != null && temp.exists()) temp.delete();
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Uri dataUri = (result.getData() != null) ? result.getData().getData() : null;
        ioExecutor.execute(() -> {
            File workFile = temp;
            try {
                if (workFile == null || !workFile.exists() || workFile.length() == 0) {
                    if (dataUri != null) {
                        workFile = copyUriToTempFile(dataUri, "jpg");
                    } else if (result.getData() != null && result.getData().getExtras() != null) {
                        Object bmpObj = result.getData().getExtras().get("data");
                        if (bmpObj instanceof Bitmap) {
                            workFile = new File(getContext().getCacheDir(), "cam_bmp_" + System.currentTimeMillis() + ".jpg");
                            try (FileOutputStream fos = new FileOutputStream(workFile)) {
                                ((Bitmap) bmpObj).compress(Bitmap.CompressFormat.JPEG, 92, fos);
                            }
                        }
                    }
                }
                if (workFile == null || !workFile.exists() || workFile.length() == 0) {
                    call.reject("لم يتم حفظ الصورة من الكاميرا");
                    return;
                }
                JSObject item = processAndSaveImageFile(workFile, "camera_" + System.currentTimeMillis() + ".jpg");
                item.put("cancelled", false);
                call.resolve(item);
            } catch (Exception e) {
                call.reject("فشل معالجة الصورة: " + e.getMessage());
            } finally {
                if (workFile != null && workFile.exists()) workFile.delete();
                if (temp != null && temp != workFile && temp.exists()) temp.delete();
            }
        });
    }

    @PluginMethod
    public void recordVideo(PluginCall call) {
        if (getPermissionState("cameraVideo") != PermissionState.GRANTED) {
            requestPermissionForAlias("cameraVideo", call, "onCameraPermForVideo");
        } else {
            launchVideoCamera(call);
        }
    }

    @PermissionCallback
    private void onCameraPermForVideo(PluginCall call) {
        if (call == null) return;
        if (getPermissionState("cameraVideo") == PermissionState.GRANTED) {
            launchVideoCamera(call);
        } else {
            call.reject("يرجى السماح بصلاحية الكاميرا والميكروفون لتصوير الفيديو");
        }
    }

    private void launchVideoCamera(PluginCall call) {
        try {
            File cacheDir = new File(getContext().getCacheDir(), "cam_tmp");
            if (!cacheDir.exists()) cacheDir.mkdirs();
            ensureFreeSpaceForFile(cacheDir, 24L * 1024L * 1024L);
            pendingCameraTempFile = new File(cacheDir, "video_" + System.currentTimeMillis() + ".mp4");
            pendingMediaKind = "video";
            Uri vidUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", pendingCameraTempFile);

            Intent intent = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, vidUri);
            intent.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1);
            intent.putExtra(MediaStore.EXTRA_DURATION_LIMIT, MAX_VIDEO_CAPTURE_SEC);
            intent.putExtra(MediaStore.EXTRA_SIZE_LIMIT, MAX_VIDEO_CAPTURE_BYTES);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(call, intent, "onVideoRecorded");
        } catch (Exception e) {
            call.reject("تعذر تشغيل كاميرا الفيديو: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void onVideoRecorded(PluginCall call, ActivityResult result) {
        if (call == null) return;
        File temp = pendingCameraTempFile;
        pendingCameraTempFile = null;

        if (result.getResultCode() != Activity.RESULT_OK) {
            if (temp != null && temp.exists()) temp.delete();
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Uri fallbackUri = (result.getData() != null) ? result.getData().getData() : null;
        ioExecutor.execute(() -> {
            File sourceFile = null;
            try {
                emitProgress(10, "جاري حفظ الفيديو المصوّر...");
                if (temp != null && temp.exists() && temp.length() > 0) {
                    sourceFile = temp;
                } else if (fallbackUri != null) {
                    sourceFile = copyUriToTempFile(fallbackUri, "mp4");
                }

                if (sourceFile == null || !sourceFile.exists() || sourceFile.length() == 0) {
                    call.reject("لم يتم استلام الفيديو من الكاميرا");
                    return;
                }

                JSObject item = processAndSaveVideoFile(sourceFile, "video_" + System.currentTimeMillis() + ".mp4");
                emitProgress(100, "تم حفظ الفيديو بنجاح");
                item.put("cancelled", false);
                call.resolve(item);
            } catch (Exception e) {
                call.reject("فشل حفظ الفيديو: " + e.getMessage());
            } finally {
                if (sourceFile != null && sourceFile.exists()) sourceFile.delete();
                if (temp != null && temp != sourceFile && temp.exists()) temp.delete();
            }
        });
    }

    /* ==================== PICK MEDIA (GALLERY IMAGES & LARGE VIDEOS) & DOCUMENTS ==================== */

    @PluginMethod
    public void pickMedia(PluginCall call) {
        String kind = call.getString("kind", "all");
        boolean multiple = Boolean.TRUE.equals(call.getBoolean("multiple", true));
        pendingMediaKind = kind;

        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        if ("image".equals(kind)) {
            intent.setType("image/*");
        } else if ("video".equals(kind)) {
            intent.setType("video/*");
        } else {
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{ "image/*", "video/*" });
        }
        startActivityForResult(call, intent, "onMediaPicked");
    }

    @ActivityCallback
    private void onMediaPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        if (uris.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            JSArray items = new JSArray();
            int total = uris.size();
            for (int i = 0; i < total; i++) {
                Uri uri = uris.get(i);
                try {
                    String name = queryFileName(uri);
                    String mime = getContext().getContentResolver().getType(uri);
                    if (mime == null) mime = LocalMediaServer.guessMimeType(name);
                    int basePct = Math.round(((float) i / total) * 100f);
                    emitProgress(Math.max(5, basePct), "جاري استيراد (" + (i + 1) + "/" + total + ")...");

                    if (mime.startsWith("video/") || isVideoExt(name)) {
                        items.put(processAndSaveVideoFromUri(uri, name));
                    } else {
                        File tmpImg = null;
                        try {
                            tmpImg = copyUriToTempFile(uri, "jpg");
                            if (tmpImg != null && tmpImg.length() > 0) {
                                items.put(processAndSaveImageFile(tmpImg, name));
                            }
                        } finally {
                            if (tmpImg != null && tmpImg.exists()) tmpImg.delete();
                        }
                    }
                } catch (Exception ex) {
                    android.util.Log.w("ElfaroukNative", "Intent MIME handling error during pickDocument/pickMedia", ex);
                }
            }
            emitProgress(100, "اكتمل الاستيراد");
            JSObject ret = new JSObject();
            ret.put("cancelled", false);
            ret.put("items", items);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void pickDocument(PluginCall call) {
        boolean multiple = Boolean.TRUE.equals(call.getBoolean("multiple", true));
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
            "application/pdf",
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "text/plain",
            "text/csv",
            "application/rtf",
            "application/json",
            "application/zip",
            "application/x-zip-compressed",
            "application/x-rar-compressed",
            "application/vnd.rar",
            "application/x-7z-compressed",
            "application/acad",
            "application/x-acad",
            "application/dwg",
            "application/dxf"
        });
        startActivityForResult(call, intent, "onDocumentPicked");
    }

    @PluginMethod
    public void pickBackupJson(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        startActivityForResult(call, intent, "onBackupJsonPicked");
    }

    @ActivityCallback
    private void onBackupJsonPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        ioExecutor.execute(() -> {
            try {
                String name = queryFileName(uri);
                String mime = getContext().getContentResolver().getType(uri);
                if (mime == null) mime = "";
                if (isBlockedMediaForDocumentPicker(mime, name)) {
                    call.reject("ملف غير صالح: اختر ملف نسخة احتياطية بصيغة JSON");
                    return;
                }
                long fileSize = -1;
                try (Cursor c = getContext().getContentResolver().query(uri, new String[]{ OpenableColumns.SIZE }, null, null, null)) {
                    if (c != null && c.moveToFirst() && !c.isNull(0)) fileSize = c.getLong(0);
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "OpenableColumns.SIZE query unavailable for backup URI", ex);
                }
                if (fileSize > 64L * 1024L * 1024L) {
                    call.reject("حجم ملف النسخة الاحتياطية كبير جداً للقراءة دفعة واحدة");
                    return;
                }
                String text = readSafText(getContext().getContentResolver(), uri);
                if (text == null || text.trim().isEmpty()) {
                    call.reject("الملف المختار فارغ أو تعذر قراءته");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("name", name);
                ret.put("data", text);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("تعذر قراءة ملف النسخة الاحتياطية: " + e.getMessage());
            }
        });
    }

    @ActivityCallback
    private void onDocumentPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            try {
                JSArray items = new JSArray();
                JSObject firstDoc = null;
                int rejectedMediaCount = 0;
                int total = uris.size();
                for (int i = 0; i < total; i++) {
                    Uri uri = uris.get(i);
                    String name = queryFileName(uri);
                    String mime = getContext().getContentResolver().getType(uri);
                    if (mime == null) mime = LocalMediaServer.guessMimeType(name);
                    if (isBlockedMediaForDocumentPicker(mime, name)) {
                        rejectedMediaCount++;
                        continue;
                    }
                    int basePct = Math.round(((float) i / total) * 100f);
                    emitProgress(Math.max(10, basePct), "جاري إرفاق الملف (" + (i + 1) + "/" + total + ")...");
                    String ext = extractExt(name, "bin");
                    String key = "doc_" + System.currentTimeMillis() + "_" + shortRand();
                    String relPath = "media/" + key + "." + ext;
                    long bytesCopied = streamUriToStorage(uri, relPath, mime);
                    ensureServerRunning();

                    JSObject docObj = new JSObject();
                    docObj.put("name", name);
                    docObj.put("filePath", relPath);
                    docObj.put("size", bytesCopied);
                    docObj.put("mimeType", mime);
                    docObj.put("streamUrl", mediaServer.buildUrl(relPath));
                    items.put(docObj);
                    if (firstDoc == null) firstDoc = docObj;
                }
                emitProgress(100, "اكتمل إرفاق الملفات");

                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("items", items);
                ret.put("rejectedMediaCount", rejectedMediaCount);
                if (firstDoc != null) {
                    ret.put("name", firstDoc.getString("name"));
                    ret.put("filePath", firstDoc.getString("filePath"));
                    ret.put("size", firstDoc.getLong("size"));
                    ret.put("mimeType", firstDoc.getString("mimeType"));
                    ret.put("streamUrl", firstDoc.getString("streamUrl"));
                }
                call.resolve(ret);
            } catch (Exception e) {
                emitProgress(100, "");
                call.reject("فشل استيراد الملف: " + e.getMessage());
            }
        });
    }

    /* ==================== NATIVE SHARE & OPEN FILE ==================== */

    @PluginMethod
    public void shareExternalFile(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        String text = call.getString("text", "");
        String title = call.getString("title", "مشاركة من الفاروق إيجيبت");
        String mimeType = call.getString("mimeType", "");

        ioExecutor.execute(() -> {
            try {
                Uri shareUri = resolveShareableUri(relPath);
                Intent intent = new Intent(Intent.ACTION_SEND);
                if (shareUri != null) {
                    String mime = !mimeType.isEmpty() ? mimeType : LocalMediaServer.guessMimeType(relPath);
                    intent.setType(mime);
                    intent.putExtra(Intent.EXTRA_STREAM, shareUri);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (text != null && !text.isEmpty()) intent.putExtra(Intent.EXTRA_TEXT, text);
                } else {
                    intent.setType("text/plain");
                    intent.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                }
                Intent chooser = Intent.createChooser(intent, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(chooser);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("تعذر المشاركة: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openExternalFile(PluginCall call) {
        String relPath = normalizeRelPath(call.getString("relPath", ""));
        String mimeType = call.getString("mimeType", "");
        ioExecutor.execute(() -> {
            try {
                Uri uri = resolveShareableUri(relPath);
                if (uri == null) {
                    call.reject("الملف غير موجود");
                    return;
                }
                String mime = !mimeType.isEmpty() ? mimeType : LocalMediaServer.guessMimeType(relPath);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, mime);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                Intent chooser = Intent.createChooser(intent, "فتح الملف باستخدام");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(chooser);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("لا يوجد تطبيق مناسب لفتح هذا الملف");
            }
        });
    }

    @PluginMethod
    public void exportTextViaShare(PluginCall call) {
        String rawName = call.getString("fileName", "elfarouk_backup.json");
        String fileName = sanitizeExportFileName(rawName, "elfarouk_backup.json");
        String text = call.getString("data", "");
        String mimeType = call.getString("mimeType", "application/json");
        ioExecutor.execute(() -> {
            try {
                // Also save copy in external backups/ if external storage is active
                String mode = getActiveStorageMode();
                if (!"none".equals(mode)) {
                    writeTextToStorage("backups/" + fileName, text);
                }
                File expDir = new File(getContext().getCacheDir(), "exports");
                if (!expDir.exists()) expDir.mkdirs();
                File outFile = new File(expDir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write((text != null ? text : "").getBytes(StandardCharsets.UTF_8));
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", outFile);
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mimeType);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(intent, "حفظ أو مشاركة النسخة الاحتياطية");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(chooser);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("تعذر التصدير: " + e.getMessage());
            }
        });
    }

    /* ==================== INTERNAL PROCESSING & STREAMING HELPERS ==================== */

    private void emitProgress(int percent, String label) {
        JSObject payload = new JSObject();
        payload.put("percent", percent);
        payload.put("label", label);
        notifyListeners("mediaProgress", payload);
    }

    private JSObject processAndSaveImageFile(File srcFile, String origName) throws IOException {
        String key = "img_" + System.currentTimeMillis() + "_" + shortRand();
        String fullRel = "media/" + key + ".jpg";
        String thumbRel = "media/thumbs/" + key + ".jpg";

        int orientation = ExifInterface.ORIENTATION_NORMAL;
        try {
            ExifInterface exif = new ExifInterface(srcFile.getAbsolutePath());
            orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        } catch (Exception ex) {
            android.util.Log.d("ElfaroukNative", "EXIF orientation check skipped", ex);
        }

        Bitmap fullBmp = decodeSampledBitmap(srcFile.getAbsolutePath(), 1600, 1600);
        if (fullBmp == null) throw new IOException("Cannot decode image");
        fullBmp = applyExifOrientation(fullBmp, orientation);

        byte[] fullBytes = compressBitmapToJpeg(fullBmp, 84);
        if (!writeBytesToStorage(fullRel, fullBytes, "image/jpeg")) {
            throw new IOException("[IO_VERIFICATION_FAILED] فشل التحقق من حفظ الصورة");
        }

        Bitmap thumbBmp = scaleDownBitmap(fullBmp, 360);
        byte[] thumbBytes = compressBitmapToJpeg(thumbBmp, 72);
        String savedThumbRel = writeBytesToStorage(thumbRel, thumbBytes, "image/jpeg") ? thumbRel : "";

        if (thumbBmp != fullBmp) thumbBmp.recycle();
        fullBmp.recycle();

        ensureServerRunning();
        JSObject obj = new JSObject();
        obj.put("kind", "image");
        obj.put("name", origName != null && !origName.isEmpty() ? origName : (key + ".jpg"));
        obj.put("filePath", fullRel);
        obj.put("thumbPath", savedThumbRel);
        obj.put("size", fullBytes.length);
        obj.put("mimeType", "image/jpeg");
        obj.put("streamUrl", mediaServer.buildUrl(fullRel));
        obj.put("thumbStreamUrl", savedThumbRel.isEmpty() ? "" : mediaServer.buildUrl(savedThumbRel));
        return obj;
    }

    private JSObject processAndSaveVideoFile(File srcFile, String origName) throws IOException {
        String ext = extractExt(origName, "mp4");
        String key = "vid_" + System.currentTimeMillis() + "_" + shortRand();
        String vidRel = "media/" + key + "." + ext;
        String mime = LocalMediaServer.guessMimeType(vidRel);
        long totalBytes = srcFile.length();
        try (FileInputStream fis = new FileInputStream(srcFile)) {
            writeStreamToStorage(vidRel, fis, totalBytes, mime);
        }
        return finalizeVideoMetadata(srcFile, null, key, ext, origName, vidRel, mime, totalBytes);
    }

    private JSObject processAndSaveVideoFromUri(Uri uri, String origName) throws IOException {
        String ext = extractExt(origName, "mp4");
        String key = "vid_" + System.currentTimeMillis() + "_" + shortRand();
        String vidRel = "media/" + key + "." + ext;
        String mime = LocalMediaServer.guessMimeType(vidRel);
        long totalBytes = streamUriToStorage(uri, vidRel, mime);
        return finalizeVideoMetadata(null, uri, key, ext, origName, vidRel, mime, totalBytes);
    }

    private JSObject finalizeVideoMetadata(File srcFile, Uri srcUri, String key, String ext, String origName, String vidRel, String mime, long totalBytes) {
        String thumbRel = "media/thumbs/" + key + ".jpg";
        long durationMs = 0;
        String savedThumbRel = "";
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            if (srcFile != null) mmr.setDataSource(srcFile.getAbsolutePath());
            else if (srcUri != null) mmr.setDataSource(getContext(), srcUri);

            String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (durStr != null) {
                try { durationMs = Long.parseLong(durStr); } catch (NumberFormatException nfe) { android.util.Log.d("ElfaroukNative", "Duration parse failed", nfe); }
            }
            Bitmap frame = mmr.getFrameAtTime(durationMs > 1000 ? 1000000L : 0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (frame == null) frame = mmr.getFrameAtTime();
            if (frame != null) {
                Bitmap thumbBmp = scaleDownBitmap(frame, 360);
                byte[] thumbBytes = compressBitmapToJpeg(thumbBmp, 75);
                if (writeBytesToStorage(thumbRel, thumbBytes, "image/jpeg")) {
                    savedThumbRel = thumbRel;
                }
                if (thumbBmp != frame) thumbBmp.recycle();
                frame.recycle();
            }
        } catch (Exception ex) {
            android.util.Log.w("ElfaroukNative", "Video metadata/thumbnail extraction warning", ex);
        } finally {
            try { mmr.release(); } catch (Exception ex) { android.util.Log.d("ElfaroukNative", "MMR release warning", ex); }
        }

        ensureServerRunning();
        JSObject obj = new JSObject();
        obj.put("kind", "video");
        obj.put("name", origName != null && !origName.isEmpty() ? origName : (key + "." + ext));
        obj.put("filePath", vidRel);
        obj.put("thumbPath", savedThumbRel);
        obj.put("size", totalBytes);
        obj.put("durationMs", durationMs);
        obj.put("mimeType", mime);
        obj.put("streamUrl", mediaServer.buildUrl(vidRel));
        obj.put("thumbStreamUrl", savedThumbRel.isEmpty() ? "" : mediaServer.buildUrl(savedThumbRel));
        return obj;
    }

    private static String sanitizeExportFileName(String rawName, String fallback) {
        String s = (rawName != null) ? rawName.trim() : "";
        int slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
        if (slash >= 0) s = s.substring(slash + 1);
        s = s.replaceAll("[^a-zA-Z0-9._-]", "_");
        while (s.startsWith(".")) s = s.substring(1);
        return s.isEmpty() ? fallback : s;
    }

    private Uri resolveShareableUri(String relPath) {
        if (relPath == null || relPath.isEmpty()) return null;
        String mode = getActiveStorageMode();
        if ("direct".equals(mode)) {
            File f = new File(getActiveDirectRoot(), relPath);
            if (!f.exists()) f = new File(getInternalFallbackRoot(), relPath);
            if (f.exists()) {
                return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            }
        } else if ("saf".equals(mode)) {
            Uri treeUri = getPersistedSafTreeUri();
            Uri u = findOrCreateSafPath(treeUri, relPath, false, false, null);
            if (u != null) {
                // Stage SAF document to cache/exports so external apps always receive a FileProvider Uri without SecurityException
                try {
                    File expDir = new File(getContext().getCacheDir(), "exports");
                    if (!expDir.exists()) expDir.mkdirs();
                    String safeName = sanitizeExportFileName(relPath, "shared_" + System.currentTimeMillis());
                    File outFile = new File(expDir, safeName);
                    try (InputStream is = getContext().getContentResolver().openInputStream(u);
                         FileOutputStream fos = new FileOutputStream(outFile)) {
                        if (is != null) {
                            byte[] buf = new byte[65536];
                            int r;
                            while ((r = is.read(buf)) > 0) fos.write(buf, 0, r);
                            fos.flush();
                            return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", outFile);
                        }
                    }
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "SAF child lookup skipped", ex);
                }
                return u;
            }
        }
        File fb = new File(getInternalFallbackRoot(), relPath);
        if (fb.exists()) {
            return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", fb);
        }
        return null;
    }

    private File copyUriToTempFile(Uri uri, String ext) throws IOException {
        File cacheDir = new File(getContext().getCacheDir(), "cam_tmp");
        if (!cacheDir.exists()) cacheDir.mkdirs();
        File tmp = new File(cacheDir, "tmp_" + System.currentTimeMillis() + "_" + shortRand() + "." + ext);
        try (InputStream is = getContext().getContentResolver().openInputStream(uri);
             FileOutputStream fos = new FileOutputStream(tmp)) {
            if (is == null) return null;
            byte[] buf = new byte[65536];
            int r;
            while ((r = is.read(buf)) > 0) fos.write(buf, 0, r);
        }
        return tmp;
    }

    private long streamUriToStorage(Uri srcUri, String relPath, String mime) throws IOException {
        long total = -1;
        try (Cursor c = getContext().getContentResolver().query(srcUri, new String[]{ OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) total = c.getLong(0);
        } catch (Exception ex) {
            android.util.Log.d("ElfaroukNative", "Stream size column lookup failed", ex);
        }
        try (InputStream is = getContext().getContentResolver().openInputStream(srcUri)) {
            if (is == null) throw new IOException("Cannot open input stream");
            return writeStreamToStorage(relPath, is, total, mime);
        }
    }

    private void ensureFreeSpaceForFile(File dir, long neededBytes) throws IOException {
        if (dir == null) return;
        File checkDir = dir;
        while (checkDir != null && !checkDir.exists()) {
            checkDir = checkDir.getParentFile();
        }
        if (checkDir == null) return;
        try {
            StatFs stat = new StatFs(checkDir.getAbsolutePath());
            long avail = stat.getAvailableBytes();
            if (avail > 0 && avail < Math.max(0L, neededBytes) + MIN_FREE_DISK_BYTES) {
                throw new IOException("[STORAGE_FULL] مساحة التخزين على الجهاز غير كافية");
            }
        } catch (IOException ioe) {
            throw ioe;
        } catch (Exception ex) {
            android.util.Log.w("ElfaroukNative", "Free disk check failed on StatFs", ex);
        }
    }

    private boolean writeTextToStorage(String relPath, String text) throws IOException {
        byte[] bytes = (text != null ? text : "").getBytes(StandardCharsets.UTF_8);
        return writeBytesToStorage(relPath, bytes, "application/json");
    }

    private boolean writeBytesToStorage(String relPath, byte[] bytes, String mime) throws IOException {
        if (bytes == null) bytes = new byte[0];
        String mode = getActiveStorageMode();
        if ("direct".equals(mode)) {
            if (!hasAllFilesAccess()) {
                throw new IOException("[PERMISSION_REVOKED] تم سحب صلاحية الوصول للملفات");
            }
            File target = new File(getActiveDirectRoot(), relPath);
            File parent = target.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("[PERMISSION_REVOKED] تعذر إنشاء مجلد الحفظ الخارجي");
            }
            ensureFreeSpaceForFile(parent != null ? parent : getActiveDirectRoot(), bytes.length);
            File tmp = new File(parent, target.getName() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
                fos.flush();
                fos.getFD().sync();
            } catch (IOException e) {
                if (tmp.exists()) tmp.delete();
                throw e;
            }
            if (target.exists() && !target.delete()) {
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.write(bytes);
                    fos.flush();
                    fos.getFD().sync();
                }
                tmp.delete();
            } else if (!tmp.renameTo(target)) {
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.write(bytes);
                    fos.flush();
                    fos.getFD().sync();
                }
                tmp.delete();
            }
            return target.exists() && target.isFile() && target.length() == bytes.length;
        } else if ("saf".equals(mode)) {
            Uri treeUri = getPersistedSafTreeUri();
            if (treeUri == null) {
                throw new IOException("[PERMISSION_REVOKED] تم سحب صلاحية مجلد SAF");
            }
            if (safUriCache.containsKey(treeUri.toString() + "|" + normalizeRelPath(relPath))) {
                safUriCache.remove(treeUri.toString() + "|" + normalizeRelPath(relPath));
            }
            Uri existing = findOrCreateSafPath(treeUri, relPath, true, false, mime);
            if (existing != null) {
                try {
                    DocumentsContract.deleteDocument(getContext().getContentResolver(), existing);
                } catch (SecurityException se) {
                    throw new IOException("[PERMISSION_REVOKED] " + se.getMessage(), se);
                } catch (Exception ex) {
                    android.util.Log.w("ElfaroukNative", "SAF pre-delete cleanup failed during writeBytesToStorage", ex);
                }
                safUriCache.remove(treeUri.toString() + "|" + normalizeRelPath(relPath));
            }
            Uri target = findOrCreateSafPath(treeUri, relPath, true, true, mime);
            if (target == null) {
                throw new IOException("[PERMISSION_REVOKED] تعذر إنشاء الملف في المجلد الخارجي");
            }
            try (OutputStream os = getContext().getContentResolver().openOutputStream(target, "wt")) {
                if (os == null) throw new IOException("[IO_FAILED] Cannot open SAF stream");
                os.write(bytes);
                os.flush();
            } catch (SecurityException se) {
                throw new IOException("[PERMISSION_REVOKED] " + se.getMessage(), se);
            } catch (IOException e) {
                try (OutputStream os = getContext().getContentResolver().openOutputStream(target, "w")) {
                    if (os == null) throw new IOException("[IO_FAILED] Cannot reopen SAF stream");
                    os.write(bytes);
                    os.flush();
                }
            }
            try (ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(target, "r")) {
                if (pfd == null) return false;
                long actual = pfd.getStatSize();
                return actual < 0 || actual == bytes.length;
            } catch (Exception e) {
                return false;
            }
        } else {
            File target = new File(getInternalFallbackRoot(), relPath);
            File parent = target.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("[IO_FAILED] Cannot create internal fallback directory");
            }
            ensureFreeSpaceForFile(parent != null ? parent : getInternalFallbackRoot(), bytes.length);
            File tmp = new File(parent, target.getName() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
                fos.flush();
                fos.getFD().sync();
            }
            if (target.exists()) target.delete();
            if (!tmp.renameTo(target)) {
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.write(bytes);
                    fos.flush();
                    fos.getFD().sync();
                }
                tmp.delete();
            }
            return target.exists() && target.isFile() && target.length() == bytes.length;
        }
    }

    private long writeStreamToStorage(String relPath, InputStream is, long totalBytes, String mime) throws IOException {
        String mode = getActiveStorageMode();
        OutputStream os = null;
        File directTmp = null;
        File directTarget = null;
        File fallbackTarget = null;
        Uri safTargetUri = null;

        try {
            if ("direct".equals(mode)) {
                if (!hasAllFilesAccess()) throw new IOException("[PERMISSION_REVOKED] تم سحب صلاحية الملفات");
                directTarget = new File(getActiveDirectRoot(), relPath);
                File parent = directTarget.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("[PERMISSION_REVOKED] تعذر إنشاء مجلد الحفظ");
                }
                ensureFreeSpaceForFile(parent != null ? parent : getActiveDirectRoot(), Math.max(0L, totalBytes));
                directTmp = new File(parent, directTarget.getName() + ".tmp");
                os = new FileOutputStream(directTmp);
            } else if ("saf".equals(mode)) {
                Uri treeUri = getPersistedSafTreeUri();
                if (treeUri == null) throw new IOException("[PERMISSION_REVOKED] تم سحب صلاحية مجلد SAF");
                safUriCache.remove(treeUri.toString() + "|" + normalizeRelPath(relPath));
                Uri existing = findOrCreateSafPath(treeUri, relPath, true, false, mime);
                if (existing != null) {
                    try {
                        DocumentsContract.deleteDocument(getContext().getContentResolver(), existing);
                    } catch (Exception ex) {
                        android.util.Log.w("ElfaroukNative", "SAF delete existing failed before stream write", ex);
                    }
                    safUriCache.remove(treeUri.toString() + "|" + normalizeRelPath(relPath));
                }
                safTargetUri = findOrCreateSafPath(treeUri, relPath, true, true, mime);
                if (safTargetUri == null) throw new IOException("[PERMISSION_REVOKED] تعذر إنشاء الملف في المجلد الخارجي");
                os = getContext().getContentResolver().openOutputStream(safTargetUri, "w");
            } else {
                fallbackTarget = new File(getInternalFallbackRoot(), relPath);
                File parent = fallbackTarget.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("[IO_FAILED] Cannot prepare internal storage directory");
                }
                ensureFreeSpaceForFile(parent != null ? parent : getInternalFallbackRoot(), Math.max(0L, totalBytes));
                os = new FileOutputStream(fallbackTarget);
            }

            if (os == null) throw new IOException("[IO_FAILED] Cannot open output stream");
            byte[] buf = new byte[65536];
            long copied = 0;
            int lastPct = -1;
            int r;
            while ((r = is.read(buf)) > 0) {
                os.write(buf, 0, r);
                copied += r;
                if (totalBytes > 0) {
                    int pct = Math.min(98, Math.round(((float) copied / totalBytes) * 100f));
                    if (pct - lastPct >= 8) {
                        lastPct = pct;
                        emitProgress(pct, "جاري حفظ الملف... " + pct + "%");
                    }
                }
            }
            os.flush();
            if (os instanceof FileOutputStream) {
                try { ((FileOutputStream) os).getFD().sync(); } catch (Exception ex) { android.util.Log.d("ElfaroukNative", "FD sync skipped", ex); }
            }
            os.close();
            os = null;

            if (directTmp != null && directTarget != null) {
                if (directTarget.exists()) directTarget.delete();
                if (!directTmp.renameTo(directTarget)) {
                    try (FileInputStream fis2 = new FileInputStream(directTmp);
                         FileOutputStream fos2 = new FileOutputStream(directTarget)) {
                        while ((r = fis2.read(buf)) > 0) fos2.write(buf, 0, r);
                        fos2.flush();
                        fos2.getFD().sync();
                    }
                    directTmp.delete();
                }
                if (!directTarget.exists() || directTarget.length() != copied) {
                    throw new IOException("[IO_VERIFICATION_FAILED] لم تتطابق مساحة الملف المحفوظ بعد الكتابة");
                }
            } else if (fallbackTarget != null && (!fallbackTarget.exists() || fallbackTarget.length() != copied)) {
                throw new IOException("[IO_VERIFICATION_FAILED] فشل التحقق من الملف الداخلي");
            }
            return copied;
        } finally {
            if (os != null) try { os.close(); } catch (Exception ex) { android.util.Log.d("ElfaroukNative", "Stream close error in finally", ex); }
            if (directTmp != null && directTmp.exists() && directTarget != null && directTarget.exists()) {
                directTmp.delete();
            }
        }
    }

    private boolean deleteFromStorage(String relPath) {
        String mode = getActiveStorageMode();
        if ("direct".equals(mode)) {
            File f = new File(getActiveDirectRoot(), relPath);
            boolean d1 = f.exists() && f.delete();
            File fb = new File(getInternalFallbackRoot(), relPath);
            boolean d2 = fb.exists() && fb.delete();
            return d1 || d2;
        } else if ("saf".equals(mode)) {
            Uri treeUri = getPersistedSafTreeUri();
            Uri u = findOrCreateSafPath(treeUri, relPath, false, false, null);
            if (treeUri != null) safUriCache.remove(treeUri.toString() + "|" + normalizeRelPath(relPath));
            if (u != null) {
                try {
                    return DocumentsContract.deleteDocument(getContext().getContentResolver(), u);
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "SAF deleteDocument failed", ex);
                }
            }
        }
        File fb = new File(getInternalFallbackRoot(), relPath);
        return fb.exists() && fb.delete();
    }

    private static String readFileText(File f) {
        try (FileInputStream fis = new FileInputStream(f);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int r;
            while ((r = fis.read(buf)) > 0) bos.write(buf, 0, r);
            return bos.toString("UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    private static String readSafText(ContentResolver cr, Uri u) {
        try (InputStream is = cr.openInputStream(u);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            if (is == null) return null;
            byte[] buf = new byte[16384];
            int r;
            while ((r = is.read(buf)) > 0) bos.write(buf, 0, r);
            return bos.toString("UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    private String queryFileName(Uri uri) {
        String name = "";
        try (Cursor c = getContext().getContentResolver().query(uri, new String[]{ OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ex) {
            android.util.Log.d("ElfaroukNative", "OpenableColumns.DISPLAY_NAME lookup failed", ex);
        }
        if (name == null || name.trim().isEmpty()) {
            String mime = getContext().getContentResolver().getType(uri);
            String ext = mime != null ? MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) : "bin";
            name = "file_" + System.currentTimeMillis() + "." + (ext != null ? ext : "bin");
        }
        return name;
    }

    private static String extractExt(String name, String def) {
        if (name == null) return def;
        int dot = name.lastIndexOf('.');
        if (dot >= 0 && dot < name.length() - 1) {
            String ext = name.substring(dot + 1).toLowerCase(Locale.US).replaceAll("[^a-z0-9]", "");
            if (!ext.isEmpty()) return ext;
        }
        return def;
    }

    private static boolean isVideoExt(String name) {
        if (name == null) return false;
        String low = name.toLowerCase(Locale.US);
        return low.endsWith(".mp4") || low.endsWith(".mov") || low.endsWith(".m4v")
            || low.endsWith(".webm") || low.endsWith(".mkv") || low.endsWith(".3gp") || low.endsWith(".avi");
    }

    private static String shortRand() {
        return UUID.randomUUID().toString().substring(0, 6);
    }

    private static Bitmap decodeSampledBitmap(String path, int reqWidth, int reqHeight) {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(path, opts);
        int h = opts.outHeight;
        int w = opts.outWidth;
        int inSampleSize = 1;
        if (h > reqHeight || w > reqWidth) {
            int halfH = h / 2;
            int halfW = w / 2;
            while ((halfH / inSampleSize) >= reqHeight && (halfW / inSampleSize) >= reqWidth) {
                inSampleSize *= 2;
            }
        }
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = inSampleSize;
        Bitmap bmp = BitmapFactory.decodeFile(path, opts);
        if (bmp == null) return null;
        return scaleDownBitmap(bmp, Math.max(reqWidth, reqHeight));
    }

    private static Bitmap scaleDownBitmap(Bitmap src, int maxEdge) {
        int w = src.getWidth();
        int h = src.getHeight();
        int longest = Math.max(w, h);
        if (longest <= maxEdge) return src;
        float scale = (float) maxEdge / (float) longest;
        int nw = Math.max(1, Math.round(w * scale));
        int nh = Math.max(1, Math.round(h * scale));
        return Bitmap.createScaledBitmap(src, nw, nh, true);
    }

    private static Bitmap applyExifOrientation(Bitmap bmp, int orientation) {
        Matrix m = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_ROTATE_90: m.postRotate(90); break;
            case ExifInterface.ORIENTATION_ROTATE_180: m.postRotate(180); break;
            case ExifInterface.ORIENTATION_ROTATE_270: m.postRotate(270); break;
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: m.preScale(-1, 1); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: m.preScale(1, -1); break;
            default: return bmp;
        }
        try {
            Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (rotated != bmp) bmp.recycle();
            return rotated;
        } catch (OutOfMemoryError e) {
            return bmp;
        }
    }

    private static byte[] compressBitmapToJpeg(Bitmap bmp, int quality) {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, bos);
        return bos.toByteArray();
    }

    /* ==================== REMINDER ALARMS, PERMISSIONS & RINGTONE ==================== */

    private void captureReminderTapFromIntent(Intent intent, boolean notifyNow) {
        if (intent == null) return;
        boolean isStrict = intent.getBooleanExtra("strictDailyFollowUp", false);
        String clientId = intent.getStringExtra("reminderClientId");
        if (!isStrict && (clientId == null || clientId.trim().isEmpty())) return;
        String logId = intent.getStringExtra("reminderLogId");
        String remId = intent.getStringExtra("reminderId");
        boolean isAlarm = intent.getBooleanExtra("launchAlarmScreen", false);
        intent.removeExtra("reminderClientId");
        intent.removeExtra("reminderLogId");
        intent.removeExtra("reminderId");
        intent.removeExtra("strictDailyFollowUp");
        intent.removeExtra("launchAlarmScreen");

        JSObject payload = new JSObject();
        payload.put("hasTap", true);
        payload.put("clientId", clientId != null ? clientId : "");
        payload.put("logId", logId != null ? logId : "");
        payload.put("reminderId", remId != null ? remId : "");
        payload.put("strictDailyFollowUp", isStrict);
        payload.put("launchAlarmScreen", isAlarm);
        if (notifyNow) {
            notifyListeners("reminderTapped", payload);
        } else {
            pendingReminderTap = payload;
        }
    }

    @PluginMethod
    public void getTrustedTimeStatus(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long wallNow = System.currentTimeMillis();
        long elapsedNow = SystemClock.elapsedRealtime();
        long savedUtc = prefs.getLong(KEY_TRUSTED_UTC, 0L);
        long savedElapsed = prefs.getLong(KEY_TRUSTED_ELAPSED, -1L);
        long maxSeen = prefs.getLong(KEY_MAX_SEEN_UTC, 0L);
        String source = prefs.getString(KEY_TRUSTED_SRC, "device_wall");

        long projected = wallNow;
        boolean tamper = false;
        if (savedUtc > 0L && savedElapsed >= 0L && elapsedNow >= savedElapsed) {
            projected = savedUtc + (elapsedNow - savedElapsed);
            if (Math.abs(wallNow - projected) > 120000L) {
                tamper = true;
            }
        } else if (maxSeen > 0L && wallNow + 45000L < maxSeen) {
            tamper = true;
            projected = maxSeen;
        }
        long effectiveUtc = Math.max(projected, maxSeen);
        if (effectiveUtc > maxSeen) {
            prefs.edit().putLong(KEY_MAX_SEEN_UTC, effectiveUtc).apply();
        }
        JSObject ret = new JSObject();
        ret.put("wallNowMs", wallNow);
        ret.put("projectedUtcMs", effectiveUtc);
        ret.put("maxSeenUtcMs", Math.max(maxSeen, effectiveUtc));
        ret.put("tamperDetected", tamper);
        ret.put("source", source);
        call.resolve(ret);
    }

    @PluginMethod
    public void anchorTrustedUtcTime(PluginCall call) {
        Double rawUtc = call.getDouble("trustedUtcMs", (double) System.currentTimeMillis());
        long trustedUtc = rawUtc != null ? rawUtc.longValue() : System.currentTimeMillis();
        String source = call.getString("source", "network_utc");
        if (trustedUtc > 1700000000000L) {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long prevMax = prefs.getLong(KEY_MAX_SEEN_UTC, 0L);
            prefs.edit()
                .putLong(KEY_TRUSTED_UTC, trustedUtc)
                .putLong(KEY_TRUSTED_ELAPSED, SystemClock.elapsedRealtime())
                .putLong(KEY_MAX_SEEN_UTC, Math.max(prevMax, trustedUtc))
                .putString(KEY_TRUSTED_SRC, source)
                .apply();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private JSObject buildReminderPermStatus() {
        boolean notifGranted = true;
        if (Build.VERSION.SDK_INT >= 33) {
            notifGranted = ContextCompat.checkSelfPermission(getContext(), "android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        }
        if (notifGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && !nm.areNotificationsEnabled()) notifGranted = false;
        }
        boolean exactAllowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            exactAllowed = am != null && am.canScheduleExactAlarms();
        }
        JSObject ret = new JSObject();
        ret.put("notificationsGranted", notifGranted);
        ret.put("exactAlarmsAllowed", exactAllowed);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        return ret;
    }

    @PluginMethod
    public void syncAlarms(PluginCall call) {
        String alarmsJson = call.getString("alarmsJson", "[]");
        ioExecutor.execute(() -> {
            ReminderAlarmScheduler.syncAlarms(getContext(), alarmsJson);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getReminderPermissionStatus(PluginCall call) {
        call.resolve(buildReminderPermStatus());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(getContext(), "android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) {
                call.resolve(buildReminderPermStatus());
            } else {
                requestPermissionForAlias("notifications", call, "onNotificationPermResult");
            }
        } else {
            call.resolve(buildReminderPermStatus());
        }
    }

    @PermissionCallback
    private void onNotificationPermResult(PluginCall call) {
        if (call == null) return;
        call.resolve(buildReminderPermStatus());
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent intent = new Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM");
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                startActivityForResult(call, intent, "onExactAlarmSettingsResult");
                return;
            } catch (Exception ex) {
                android.util.Log.w("ElfaroukNative", "Failed opening exact alarm settings activity", ex);
            }
        }
        call.resolve(buildReminderPermStatus());
    }

    @ActivityCallback
    private void onExactAlarmSettingsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        call.resolve(buildReminderPermStatus());
    }

    @PluginMethod
    public void getPendingReminderTap(PluginCall call) {
        if (pendingReminderTap != null) {
            JSObject out = pendingReminderTap;
            pendingReminderTap = null;
            call.resolve(out);
            return;
        }
        if (getActivity() != null) {
            captureReminderTapFromIntent(getActivity().getIntent(), false);
            if (pendingReminderTap != null) {
                JSObject out = pendingReminderTap;
                pendingReminderTap = null;
                call.resolve(out);
                return;
            }
        }
        JSObject empty = new JSObject();
        empty.put("hasTap", false);
        call.resolve(empty);
    }

    private void stopRingtoneInternal() {
        mainHandler.post(() -> {
            if (activeRingtone != null) {
                try {
                    if (activeRingtone.isPlaying()) activeRingtone.stop();
                } catch (Exception ex) {
                    android.util.Log.d("ElfaroukNative", "Ringtone stop warning", ex);
                }
                activeRingtone = null;
            }
        });
    }

    @PluginMethod
    public void startAlarmRingtone(PluginCall call) {
        mainHandler.post(() -> {
            try {
                if (activeRingtone != null && activeRingtone.isPlaying()) activeRingtone.stop();
                Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (uri != null) {
                    activeRingtone = RingtoneManager.getRingtone(getContext(), uri);
                    if (activeRingtone != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            activeRingtone.setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build());
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            activeRingtone.setLooping(true);
                        }
                        activeRingtone.play();
                        mainHandler.postDelayed(this::stopRingtoneInternal, 18000L);
                    }
                }
                Vibrator vib = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
                if (vib != null && vib.hasVibrator()) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vib.vibrate(VibrationEffect.createWaveform(new long[]{0L, 350L, 200L, 350L}, -1));
                    } else {
                        vib.vibrate(new long[]{0L, 350L, 200L, 350L}, -1);
                    }
                }
            } catch (Exception ex) {
                android.util.Log.w("ElfaroukNative", "Audio focus/ringtone stop error", ex);
            }
        });
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAlarmRingtone(PluginCall call) {
        stopRingtoneInternal();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private boolean isPackageInstalled(String packageName) {
        if (packageName == null || packageName.isEmpty()) return false;
        try {
            getContext().getPackageManager().getPackageInfo(packageName, 0);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private String sanitizePhoneDigits(String raw) {
        if (raw == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch >= '0' && ch <= '9') sb.append(ch);
        }
        return sb.toString();
    }

    @PluginMethod
    public void openWhatsAppBusiness(PluginCall call) {
        final String phoneDigits = sanitizePhoneDigits(call.getString("phone", ""));
        final String text = call.getString("text", "");
        final String relPath = normalizeRelPath(call.getString("relPath", ""));
        final String mimeType = call.getString("mimeType", "");
        final String w4bPkg = "com.whatsapp.w4b";

        ioExecutor.execute(() -> {
            JSObject ret = new JSObject();
            boolean hasW4b = isPackageInstalled(w4bPkg);
            if (!hasW4b) {
                ret.put("ok", false);
                ret.put("notInstalled", true);
                ret.put("packageName", w4bPkg);
                call.resolve(ret);
                return;
            }

            try {
                Uri shareUri = !relPath.isEmpty() ? resolveShareableUri(relPath) : null;
                if (shareUri != null) {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setPackage(w4bPkg);
                    String mime = !mimeType.isEmpty() ? mimeType : LocalMediaServer.guessMimeType(relPath);
                    sendIntent.setType(mime);
                    sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (text != null && !text.isEmpty()) {
                        sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                    }
                    if (!phoneDigits.isEmpty()) {
                        sendIntent.putExtra("jid", phoneDigits + "@s.whatsapp.net");
                    }
                    getContext().startActivity(sendIntent);
                    ret.put("ok", true);
                    ret.put("usedBusiness", true);
                    ret.put("withMedia", true);
                    call.resolve(ret);
                    return;
                }

                if (!phoneDigits.isEmpty()) {
                    StringBuilder url = new StringBuilder("https://api.whatsapp.com/send?phone=").append(phoneDigits);
                    if (text != null && !text.isEmpty()) {
                        url.append("&text=").append(Uri.encode(text));
                    }
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.toString()));
                    viewIntent.setPackage(w4bPkg);
                    viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(viewIntent);
                    ret.put("ok", true);
                    ret.put("usedBusiness", true);
                    ret.put("withMedia", false);
                    call.resolve(ret);
                    return;
                }

                Intent textIntent = new Intent(Intent.ACTION_SEND);
                textIntent.setPackage(w4bPkg);
                textIntent.setType("text/plain");
                textIntent.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                textIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(textIntent);
                ret.put("ok", true);
                ret.put("usedBusiness", true);
                ret.put("withMedia", false);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("تعذر فتح واتساب بيزنس: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openLocationUrl(PluginCall call) {
        final String primaryUrl = call.getString("url", "");
        final String fallbackUrl = call.getString("fallbackUrl", "");
        final String geoUri = call.getString("geoUri", "");
        final String packageName = call.getString("packageName", "");
        final String chooserTitle = call.getString("chooserTitle", "فتح الموقع عبر");
        final boolean preferChooser = Boolean.TRUE.equals(call.getBoolean("preferChooser", false));

        if ((primaryUrl == null || primaryUrl.isEmpty())
            && (geoUri == null || geoUri.isEmpty())
            && (fallbackUrl == null || fallbackUrl.isEmpty())) {
            call.reject("لا يوجد رابط موقع");
            return;
        }

        mainHandler.post(() -> {
            PackageManager pm = getContext().getPackageManager();
            try {
                if (preferChooser) {
                    String target = (geoUri != null && !geoUri.isEmpty()) ? geoUri : primaryUrl;
                    Intent baseIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(target));
                    Intent chooser = Intent.createChooser(baseIntent, chooserTitle);
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(chooser);
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("mode", "chooser");
                    call.resolve(ret);
                    return;
                }

                if (packageName != null && !packageName.isEmpty() && isPackageInstalled(packageName)) {
                    String[] candidates = new String[]{primaryUrl, geoUri, fallbackUrl};
                    for (String cand : candidates) {
                        if (cand == null || cand.isEmpty()) continue;
                        Intent appIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(cand));
                        appIntent.setPackage(packageName);
                        appIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        if (appIntent.resolveActivity(pm) != null) {
                            getContext().startActivity(appIntent);
                            JSObject ret = new JSObject();
                            ret.put("ok", true);
                            ret.put("packageName", packageName);
                            call.resolve(ret);
                            return;
                        }
                    }
                }

                String[] generalCandidates = new String[]{primaryUrl, fallbackUrl, geoUri};
                for (String cand : generalCandidates) {
                    if (cand == null || cand.isEmpty()) continue;
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(cand));
                    viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (viewIntent.resolveActivity(pm) != null) {
                        getContext().startActivity(viewIntent);
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        ret.put("packageName", "");
                        call.resolve(ret);
                        return;
                    }
                }
                call.reject("لا يوجد تطبيق مناسب لفتح الموقع");
            } catch (Exception e) {
                call.reject("تعذر فتح الموقع: " + e.getMessage());
            }
        });
    }

    /* ==================== CONTACTS & TRACKED PHONE DIALER ==================== */
    private static final String KEY_PENDING_CALL_ACTIVE = "pending_call_active";
    private static final String KEY_PENDING_CALL_LEFT = "pending_call_left";
    private static final String KEY_PENDING_CALL_PHONE = "pending_call_phone";
    private static final String KEY_PENDING_CALL_NAME = "pending_call_name";
    private static final String KEY_PENDING_CALL_IS_CLIENT = "pending_call_is_client";
    private static final String KEY_PENDING_CALL_CLIENT_ID = "pending_call_client_id";
    private static final String KEY_PENDING_CALL_START_MS = "pending_call_start_ms";

    private static String normalizePhoneMatchKey(String raw) {
        if (raw == null) return "";
        String digits = raw.replaceAll("[^\\d]", "");
        if (digits.length() > 10) {
            return digits.substring(digits.length() - 10);
        }
        return digits;
    }

    private static boolean phonesLooselyMatch(String a, String b) {
        String da = a != null ? a.replaceAll("[^\\d]", "") : "";
        String db = b != null ? b.replaceAll("[^\\d]", "") : "";
        if (da.isEmpty() || db.isEmpty()) return false;
        if (da.equals(db)) return true;
        int minLen = Math.min(da.length(), db.length());
        int tail = minLen >= 9 ? 9 : minLen;
        return da.substring(da.length() - tail).equals(db.substring(db.length() - tail));
    }

    @PluginMethod
    public void getDialerPermissionsStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("contactsGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED);
        ret.put("callPhoneGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED);
        ret.put("readCallLogGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED);
        ret.put("readPhoneStateGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestContactsPermission(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        } else {
            requestPermissionForAlias("contacts", call, "onContactsPermResult");
        }
    }

    @PermissionCallback
    private void onContactsPermResult(PluginCall call) {
        if (call == null) return;
        boolean granted = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void ensurePhoneCallPermissions(PluginCall call) {
        boolean hasCall = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED;
        boolean hasLog = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED;
        boolean hasState = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED;
        if (hasCall && hasLog && hasState) {
            JSObject ret = new JSObject();
            ret.put("callPhoneGranted", true);
            ret.put("readCallLogGranted", true);
            ret.put("readPhoneStateGranted", true);
            call.resolve(ret);
        } else {
            requestPermissionForAlias("phoneCall", call, "onPhoneCallPermResult");
        }
    }

    @PermissionCallback
    private void onPhoneCallPermResult(PluginCall call) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("callPhoneGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED);
        ret.put("readCallLogGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED);
        ret.put("readPhoneStateGranted", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void getDeviceContacts(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("permissionRequired", true);
            ret.put("contacts", new JSArray());
            call.resolve(ret);
            return;
        }
        ioExecutor.execute(() -> {
            JSArray arr = new JSArray();
            Set<String> seen = new HashSet<>();
            Cursor cursor = null;
            try {
                String[] projection = new String[]{
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.TYPE
                };
                cursor = getContext().getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    projection,
                    null,
                    null,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
                );
                if (cursor != null) {
                    int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                    int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                    while (cursor.moveToNext() && arr.length() < 4500) {
                        String rawName = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                        String rawPhone = numIdx >= 0 ? cursor.getString(numIdx) : "";
                        if (rawPhone == null || rawPhone.trim().isEmpty()) continue;
                        String cleanPhone = rawPhone.replaceAll("\\s+", " ").trim();
                        String cleanName = rawName != null ? rawName.trim() : "";
                        String dedupKey = cleanName.toLowerCase(Locale.US) + "|" + normalizePhoneMatchKey(cleanPhone);
                        if (dedupKey.endsWith("|") || !seen.add(dedupKey)) continue;
                        JSObject item = new JSObject();
                        item.put("name", cleanName.isEmpty() ? cleanPhone : cleanName);
                        item.put("phone", cleanPhone);
                        arr.put(item);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("permissionRequired", false);
                ret.put("contacts", arr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("تعذر قراءة جهات الاتصال: " + e.getMessage());
            } finally {
                if (cursor != null) {
                    try { cursor.close(); } catch (Exception ex) { android.util.Log.d("ElfaroukNative", "Contacts cursor close ignored", ex); }
                }
            }
        });
    }

    @PluginMethod
    public void startTrackedPhoneCall(PluginCall call) {
        final String phoneRaw = call.getString("phone", "").trim();
        final String contactName = call.getString("contactName", "").trim();
        final boolean isClientCall = Boolean.TRUE.equals(call.getBoolean("isClientCall", true));
        final String matchedClientId = call.getString("matchedClientId", "").trim();
        final String dialable = phoneRaw.replaceAll("[^\\d+*#]", "");
        if (dialable.isEmpty()) {
            call.reject("رقم الهاتف غير صالح");
            return;
        }

        final SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_PENDING_CALL_ACTIVE, isClientCall)
            .putBoolean(KEY_PENDING_CALL_LEFT, false)
            .putString(KEY_PENDING_CALL_PHONE, phoneRaw)
            .putString(KEY_PENDING_CALL_NAME, contactName)
            .putBoolean(KEY_PENDING_CALL_IS_CLIENT, isClientCall)
            .putString(KEY_PENDING_CALL_CLIENT_ID, matchedClientId)
            .putLong(KEY_PENDING_CALL_START_MS, System.currentTimeMillis())
            .apply();

        mainHandler.post(() -> {
            Uri telUri = Uri.parse("tel:" + Uri.encode(dialable));
            boolean hasCallPerm = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED;
            try {
                if (hasCallPerm) {
                    Intent callIntent = new Intent(Intent.ACTION_CALL, telUri);
                    callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(callIntent);
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("mode", "direct_call");
                    call.resolve(ret);
                    return;
                }
            } catch (Exception directEx) {
                android.util.Log.w("ElfaroukNative", "ACTION_CALL fallback to ACTION_DIAL", directEx);
            }

            try {
                Intent dialIntent = new Intent(Intent.ACTION_DIAL, telUri);
                dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(dialIntent);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("mode", "dialer");
                call.resolve(ret);
            } catch (Exception e) {
                prefs.edit().putBoolean(KEY_PENDING_CALL_ACTIVE, false).apply();
                call.reject("تعذر فتح تطبيق الهاتف: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void checkPendingPhoneCallOutcome(PluginCall call) {
        final SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_PENDING_CALL_ACTIVE, false)) {
            JSObject ret = new JSObject();
            ret.put("hasPending", false);
            call.resolve(ret);
            return;
        }
        final boolean leftApp = prefs.getBoolean(KEY_PENDING_CALL_LEFT, false);
        final long startMs = prefs.getLong(KEY_PENDING_CALL_START_MS, 0L);
        final long elapsedMs = Math.max(0L, System.currentTimeMillis() - startMs);
        if (!leftApp && elapsedMs < 2000L) {
            JSObject ret = new JSObject();
            ret.put("hasPending", false);
            ret.put("waiting", true);
            call.resolve(ret);
            return;
        }

        final String phone = prefs.getString(KEY_PENDING_CALL_PHONE, "");
        final String contactName = prefs.getString(KEY_PENDING_CALL_NAME, "");
        final boolean isClientCall = prefs.getBoolean(KEY_PENDING_CALL_IS_CLIENT, true);
        final String matchedClientId = prefs.getString(KEY_PENDING_CALL_CLIENT_ID, "");

        mainHandler.postDelayed(() -> ioExecutor.execute(() -> {
            // Re-verify still active so concurrent resume checks don't double-fire
            synchronized (ElfaroukNativePlugin.this) {
                if (!prefs.getBoolean(KEY_PENDING_CALL_ACTIVE, false)) {
                    JSObject ret = new JSObject();
                    ret.put("hasPending", false);
                    call.resolve(ret);
                    return;
                }
                prefs.edit().putBoolean(KEY_PENDING_CALL_ACTIVE, false).putBoolean(KEY_PENDING_CALL_LEFT, false).apply();
            }

            String outcome = "unknown";
            long durationSec = 0L;
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED) {
                Long dur = queryOutgoingCallDurationSec(phone, startMs);
                if (dur != null) {
                    durationSec = dur;
                    outcome = dur > 0 ? "answered" : "no_answer";
                }
            }

            JSObject ret = new JSObject();
            ret.put("hasPending", true);
            ret.put("isClientCall", isClientCall);
            ret.put("phone", phone);
            ret.put("contactName", contactName);
            ret.put("matchedClientId", matchedClientId);
            ret.put("outcome", outcome);
            ret.put("durationSec", durationSec);
            ret.put("elapsedMs", Math.max(0L, System.currentTimeMillis() - startMs));
            call.resolve(ret);
        }), 650);
    }

    private Long queryOutgoingCallDurationSec(String targetPhone, long startedAtMs) {
        Cursor cursor = null;
        try {
            String[] cols = new String[]{
                CallLog.Calls.NUMBER,
                CallLog.Calls.TYPE,
                CallLog.Calls.DATE,
                CallLog.Calls.DURATION
            };
            cursor = getContext().getContentResolver().query(
                CallLog.Calls.CONTENT_URI,
                cols,
                null,
                null,
                CallLog.Calls.DATE + " DESC"
            );
            if (cursor == null) return null;
            int numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER);
            int typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE);
            int dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE);
            int durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION);
            int checked = 0;
            while (cursor.moveToNext() && checked < 25) {
                checked++;
                long callDate = dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L;
                if (callDate < startedAtMs - 15000L) break;
                int type = typeIdx >= 0 ? cursor.getInt(typeIdx) : -1;
                if (type != CallLog.Calls.OUTGOING_TYPE) continue;
                String loggedNum = numIdx >= 0 ? cursor.getString(numIdx) : "";
                if (phonesLooselyMatch(loggedNum, targetPhone)) {
                    long dur = durIdx >= 0 ? cursor.getLong(durIdx) : 0L;
                    return Math.max(0L, dur);
                }
            }
            return null;
        } catch (Exception ex) {
            android.util.Log.w("ElfaroukNative", "CallLog lookup skipped", ex);
            return null;
        } finally {
            if (cursor != null) {
                try { cursor.close(); } catch (Exception ex) { android.util.Log.d("ElfaroukNative", "CallLog cursor close ignored", ex); }
            }
        }
    }
}
