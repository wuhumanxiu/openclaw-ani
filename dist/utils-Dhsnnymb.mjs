import { createReplyPrefixContext, createTypingCallbacks } from "openclaw/plugin-sdk/channel-reply-pipeline";
import { DEFAULT_ACCOUNT_ID, applyAccountNameToChannelSection, buildChannelConfigSchema, deleteAccountFromConfigSection, emptyPluginConfigSchema, normalizeAccountId, setAccountEnabledInConfigSection } from "openclaw/plugin-sdk/core";
//#region src/runtime.ts
let runtime = null;
function setAniRuntime(next) {
	runtime = next;
}
function getAniRuntime() {
	if (!runtime) throw new Error("ANI runtime not initialized");
	return runtime;
}
//#endregion
//#region src/utils.ts
/** Normalize an ANI server URL: trim, remove trailing slashes. */
function normalizeAniServerUrl(url) {
	return (url ?? "").replace(/\/+$/, "").trim();
}
/**
* Shared MIME type mapping for common text file extensions.
* Used by tools.ts (ani_send_file) and handler.ts (attachment processing).
*/
const MIME_MAP = {
	".md": "text/markdown",
	".txt": "text/plain",
	".csv": "text/csv",
	".json": "application/json",
	".xml": "application/xml",
	".yaml": "text/yaml",
	".yml": "text/yaml",
	".html": "text/html",
	".css": "text/css",
	".js": "text/javascript",
	".ts": "text/typescript",
	".py": "text/x-python",
	".go": "text/x-go",
	".sql": "text/x-sql",
	".sh": "text/x-shellscript",
	".log": "text/plain",
	".toml": "text/toml",
	".ini": "text/plain",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".svg": "image/svg+xml",
	".webp": "image/webp",
	".bmp": "image/bmp",
	".ico": "image/x-icon",
	".mp3": "audio/mpeg",
	".wav": "audio/wav",
	".ogg": "audio/ogg",
	".m4a": "audio/mp4",
	".flac": "audio/flac",
	".aac": "audio/aac",
	".mp4": "video/mp4",
	".webm": "video/webm",
	".mov": "video/quicktime",
	".avi": "video/x-msvideo",
	".mkv": "video/x-matroska",
	".pdf": "application/pdf",
	".doc": "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xls": "application/vnd.ms-excel",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".ppt": "application/vnd.ms-powerpoint",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".zip": "application/zip",
	".tar": "application/x-tar",
	".gz": "application/gzip",
	".7z": "application/x-7z-compressed",
	".rar": "application/vnd.rar"
};
/** Get MIME type for a filename based on its extension. Falls back to "application/octet-stream" for binary. */
function getMimeType(filename) {
	return MIME_MAP[filename.includes(".") ? filename.slice(filename.lastIndexOf(".")).toLowerCase() : ""] ?? "application/octet-stream";
}
/** Resolve ANI serverUrl and apiKey from config. Throws if not configured. */
function resolveAniCredentials() {
	const cfg = getAniRuntime().config.loadConfig();
	const serverUrl = normalizeAniServerUrl(cfg.channels?.ani?.serverUrl);
	const apiKey = cfg.channels?.ani?.apiKey ?? "";
	if (!serverUrl || !apiKey) throw new Error("ANI: serverUrl and apiKey required");
	return {
		serverUrl,
		apiKey
	};
}
//#endregion
export { setAniRuntime as a, buildChannelConfigSchema as c, deleteAccountFromConfigSection as d, emptyPluginConfigSchema as f, getAniRuntime as i, createReplyPrefixContext as l, setAccountEnabledInConfigSection as m, normalizeAniServerUrl as n, DEFAULT_ACCOUNT_ID as o, normalizeAccountId as p, resolveAniCredentials as r, applyAccountNameToChannelSection as s, getMimeType as t, createTypingCallbacks as u };
