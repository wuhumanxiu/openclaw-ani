import { c as resolveAniMentionsFromText, d as sendAniProgress, g as verifyAniConnection, i as fetchConversationMemories, l as runWithAniOutboundActivity, p as toggleAniReaction, r as fetchConversation, s as resolveAniMentionPublicIdsFromText, u as sendAniMessage } from "./send-JpzbAyK7.mjs";
import { i as getAniRuntime, l as createReplyPrefixContext, n as normalizeAniServerUrl, u as createTypingCallbacks } from "./utils-Dhsnnymb.mjs";
import { format } from "node:util";
import { randomBytes } from "node:crypto";
//#region src/version.ts
const ANI_EXTENSION_NAME = "@wuhumanxiu/openclaw-ani";
const ANI_EXTENSION_VERSION = "2026.5.15";
//#endregion
//#region src/monitor/debounce.ts
function createInboundDebouncer(delayMs = 1500) {
	const pending = /* @__PURE__ */ new Map();
	return {
		debounce(key, text, messageId, dispatch) {
			const entry = pending.get(key);
			if (entry) {
				clearTimeout(entry.timer);
				entry.messages.push({
					text,
					messageId
				});
			} else pending.set(key, {
				timer: null,
				messages: [{
					text,
					messageId
				}]
			});
			const e = pending.get(key);
			e.timer = setTimeout(() => {
				pending.delete(key);
				dispatch(e.messages.map((m) => m.text).join("\n"), e.messages.map((m) => m.messageId));
			}, delayMs);
		},
		clear(key) {
			const entry = pending.get(key);
			if (entry) {
				clearTimeout(entry.timer);
				pending.delete(key);
			}
		},
		get size() {
			return pending.size;
		}
	};
}
//#endregion
//#region src/monitor/handler.ts
const ANI_ARTIFACT_SYSTEM_PROMPT = `
## Artifact Output

When you need to produce rich visual or structured content (SVG graphics, HTML pages, diagrams, or substantial code blocks), wrap the output in an <artifact> tag so it can be rendered interactively in the chat UI.

Format:
<artifact type="TYPE" title="TITLE" language="LANG">
CONTENT
</artifact>

Supported types:
- html  — HTML/SVG content (including inline CSS/JS). Use this for charts, diagrams drawn as SVG, interactive widgets.
- code  — Source code. Set language="python" (or js, go, sql, etc.) for syntax highlighting.
- mermaid — Mermaid diagram markup (flowchart, sequence, gantt, etc.).

Rules:
- Only use <artifact> for content that benefits from rendering (SVG, HTML, mermaid, long code). Short inline code snippets should stay as normal markdown.
- Always provide a descriptive title.
- For SVG, output the full <svg> element inside type="html". Use viewBox (not fixed width/height) so it scales responsively. Ensure all text labels and data values are fully visible with no overlap — add enough vertical spacing between rows (min 40px per row for bar charts).
- You may include a brief text explanation before or after the artifact tag.
- Do NOT nest artifact tags.
`.trim();
function shouldSendEmptyResponseFallback(params) {
	if (params.didSendReply || params.queuedFinal) return false;
	const counts = params.counts ?? {};
	return Object.values(counts).some((count) => count > 0);
}
/**
* Parse <artifact> tags from model reply text.
* Returns an array of { before, artifact, after } segments.
*/
function parseArtifacts(text) {
	const TAG_RE = /<artifact\s+type="(?<type>[^"]+)"(?:\s+title="(?<title>[^"]*)")?(?:\s+language="(?<lang>[^"]*)")?\s*>\n?(?<source>[\s\S]*?)\n?<\/artifact>/g;
	const segments = [];
	let lastIndex = 0;
	for (const match of text.matchAll(TAG_RE)) {
		const before = text.slice(lastIndex, match.index);
		const artType = match.groups?.type ?? "html";
		const mappedType = artType === "mermaid" ? "mermaid" : artType === "code" ? "code" : artType === "image" ? "image" : "html";
		segments.push({
			textBefore: before,
			artifact: {
				artifact_type: mappedType,
				source: match.groups?.source ?? "",
				title: match.groups?.title || void 0,
				language: match.groups?.lang || void 0
			},
			raw: match[0]
		});
		lastIndex = (match.index ?? 0) + match[0].length;
	}
	const trailing = text.slice(lastIndex);
	if (trailing.trim() || segments.length === 0) segments.push({ textBefore: trailing });
	return segments;
}
const TEXT_MIME_PREFIXES = [
	"text/",
	"application/json",
	"application/xml",
	"application/yaml"
];
const TEXT_EXTENSIONS = [
	".txt",
	".md",
	".csv",
	".json",
	".xml",
	".yaml",
	".yml",
	".log",
	".toml",
	".ini",
	".cfg",
	".conf",
	".sh",
	".py",
	".js",
	".ts",
	".go",
	".rs",
	".sql"
];
const MAX_TEXT_FILE_SIZE = 102400;
function isTextFile(mimeType, filename) {
	if (mimeType && TEXT_MIME_PREFIXES.some((p) => mimeType.startsWith(p))) return true;
	if (filename) {
		const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
		return TEXT_EXTENSIONS.includes(ext);
	}
	return false;
}
function formatFileSize(bytes) {
	if (bytes == null) return "unknown size";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1048576).toFixed(1)} MB`;
}
/** Classify a MIME type into a human-readable category. */
function classifyMime(mimeType) {
	if (!mimeType) return {
		category: "file",
		label: "unknown type"
	};
	if (mimeType.startsWith("image/")) return {
		category: "image",
		label: `${mimeType.replace("image/", "").toUpperCase()} image`
	};
	if (mimeType.startsWith("audio/")) return {
		category: "audio",
		label: `${mimeType.replace("audio/", "").toUpperCase()} audio`
	};
	if (mimeType.startsWith("video/")) return {
		category: "video",
		label: `${mimeType.replace("video/", "").toUpperCase()} video`
	};
	if (mimeType === "application/pdf") return {
		category: "document",
		label: "PDF document"
	};
	if (mimeType.includes("word") || mimeType.includes("document")) return {
		category: "document",
		label: "Word document"
	};
	if (mimeType.includes("excel") || mimeType.includes("spreadsheet")) return {
		category: "document",
		label: "Excel spreadsheet"
	};
	if (mimeType.includes("powerpoint") || mimeType.includes("presentation")) return {
		category: "document",
		label: "PowerPoint presentation"
	};
	if (mimeType === "application/zip") return {
		category: "archive",
		label: "ZIP archive"
	};
	if (mimeType.includes("tar") || mimeType.includes("gzip")) return {
		category: "archive",
		label: "compressed archive"
	};
	return {
		category: "file",
		label: mimeType
	};
}
/** Format an attachment description for the model without exposing protected download URLs. */
function formatAttachmentDescription(filename, mimeType, size, requiresAuthAccess, duration) {
	const { category, label } = classifyMime(mimeType);
	const sizeStr = formatFileSize(size);
	const durationStr = duration ? `, ${duration}s` : "";
	const accessStr = requiresAuthAccess ? " — available via authenticated ANI attachment access" : "";
	switch (category) {
		case "image": return `[Image attached: ${filename} (${label}, ${sizeStr})${accessStr}]`;
		case "document": return `[Document attached: ${filename} (${label}, ${sizeStr})${accessStr}]`;
		case "audio": return `[Audio attached: ${filename} (${label}${durationStr}, ${sizeStr})${accessStr}]`;
		case "video": return `[Video attached: ${filename} (${label}${durationStr}, ${sizeStr})${accessStr}]`;
		case "archive": return `[Archive attached: ${filename} (${label}, ${sizeStr})${accessStr}]`;
		default: return `[File attached: ${filename} (${label}, ${sizeStr})${accessStr}]`;
	}
}
async function processAttachments(attachments, serverUrl, apiKey) {
	const parts = [];
	for (const att of attachments) {
		const filename = att.filename || "unknown";
		const url = att.url;
		if (!url) {
			parts.push(formatAttachmentDescription(filename, att.mime_type, att.size, false, att.duration));
			continue;
		}
		const fullUrl = url.startsWith("http") ? url : `${serverUrl}${url}`;
		if (isTextFile(att.mime_type, att.filename) && (att.size ?? 0) <= MAX_TEXT_FILE_SIZE) try {
			const res = await fetch(fullUrl, {
				headers: { Authorization: `Bearer ${apiKey}` },
				signal: AbortSignal.timeout(3e4)
			});
			if (res.ok) {
				const contentLength = Number(res.headers.get("content-length") ?? "0");
				if (contentLength > MAX_TEXT_FILE_SIZE) parts.push(formatAttachmentDescription(filename, att.mime_type, contentLength, true, att.duration));
				else {
					const content = await res.text();
					if (content.length > MAX_TEXT_FILE_SIZE) parts.push(formatAttachmentDescription(filename, att.mime_type, content.length, true, att.duration));
					else parts.push(`--- Attached file: ${filename} ---\n${content}\n--- End of file ---`);
				}
			} else parts.push(formatAttachmentDescription(filename, att.mime_type, att.size, true, att.duration));
		} catch {
			parts.push(formatAttachmentDescription(filename, att.mime_type, att.size, true, att.duration));
		}
		else parts.push(formatAttachmentDescription(filename, att.mime_type, att.size, true, att.duration));
	}
	return parts.join("\n\n");
}
/**
* Download ANI attachments and save them to OpenClaw's media directory.
* This enables the media-understanding pipeline (vision, audio transcription, etc.)
* which requires local file paths via MediaPath/MediaPaths context fields.
*/
async function downloadAndSaveAttachments(attachments, serverUrl, apiKey, saveFn, logVerbose) {
	const saved = [];
	for (const att of attachments) {
		const url = att.url;
		if (!url) continue;
		const fullUrl = url.startsWith("http") ? url : `${serverUrl}${url}`;
		try {
			const res = await fetch(fullUrl, {
				headers: { Authorization: `Bearer ${apiKey}` },
				signal: AbortSignal.timeout(3e4)
			});
			if (!res.ok) {
				logVerbose(`ani: media download failed (${res.status}) for ${att.filename ?? url}`);
				continue;
			}
			const result = await saveFn(Buffer.from(await res.arrayBuffer()), att.mime_type ?? res.headers.get("content-type") ?? void 0, "inbound", 10 * 1024 * 1024, att.filename ?? void 0);
			saved.push({
				path: result.path,
				contentType: result.contentType
			});
			logVerbose(`ani: saved media ${att.filename ?? "file"} → ${result.path} (${result.contentType})`);
		} catch (err) {
			logVerbose(`ani: media save failed for ${att.filename ?? url}: ${String(err)}`);
		}
	}
	return saved;
}
/** Generate a short random stream ID. */
function generateStreamId() {
	return `stream-${randomBytes(6).toString("hex")}`;
}
/**
* Creates a handler function for incoming ANI WebSocket messages.
* Only handles `message_new` events, routes them through the OpenClaw
* AI agent pipeline, and delivers replies via ANI REST API.
*
* Phase 2: Replies are streamed incrementally. On the first chunk a
* stream_start message is sent with a generated stream_id. Subsequent
* chunks become stream_delta messages with progress status layers.
* The final flush sends a stream_end message (persisted by the backend).
* Artifacts are still buffered and sent only in the final flush.
*/
function createAniMessageHandler(params) {
	const { core, cfg, runtime, logger, logVerbose, serverUrl, apiKey, selfEntityId, selfName, accountId } = params;
	const debouncer = createInboundDebouncer(1500);
	const MAX_CONCURRENT = 2;
	const concurrencyMap = /* @__PURE__ */ new Map();
	const concurrencyQueue = /* @__PURE__ */ new Map();
	function acquireSlot(convId) {
		const current = concurrencyMap.get(convId) || 0;
		if (current >= MAX_CONCURRENT) return false;
		concurrencyMap.set(convId, current + 1);
		return true;
	}
	function releaseSlot(convId) {
		const current = concurrencyMap.get(convId) || 0;
		if (current <= 1) concurrencyMap.delete(convId);
		else concurrencyMap.set(convId, current - 1);
		const queue = concurrencyQueue.get(convId);
		if (queue && queue.length > 0) {
			const next = queue.shift();
			if (queue.length === 0) concurrencyQueue.delete(convId);
			next();
		}
	}
	function enqueueOrRun(convId, fn) {
		if (acquireSlot(convId)) fn().finally(() => releaseSlot(convId));
		else {
			logVerbose(`ani: concurrency limit reached for conv=${convId}, queueing dispatch`);
			const queue = concurrencyQueue.get(convId) ?? [];
			queue.push(() => {
				acquireSlot(convId);
				fn().finally(() => releaseSlot(convId));
			});
			concurrencyQueue.set(convId, queue);
		}
	}
	/** Maps trigger messageId → streamId assigned during processing. */
	const messageToStreamMap = /* @__PURE__ */ new Map();
	/** Set of trigger messageIds whose source messages have been revoked. */
	const revokedMessages = /* @__PURE__ */ new Set();
	/** Maps streamId → AbortController for in-progress dispatches. */
	const activeStreams = /* @__PURE__ */ new Map();
	const convCache = /* @__PURE__ */ new Map();
	const CACHE_TTL = 300 * 1e3;
	const CACHE_MAX_SIZE = 100;
	async function getConversationContext(conversationId) {
		const cached = convCache.get(conversationId);
		if (cached && Date.now() - cached.fetchedAt < CACHE_TTL) return {
			conv: cached.conv,
			memories: cached.memories
		};
		const [conv, memories] = await Promise.all([fetchConversation({
			serverUrl,
			apiKey,
			conversationId
		}), fetchConversationMemories({
			serverUrl,
			apiKey,
			conversationId
		})]);
		if (conv) {
			if (convCache.size >= CACHE_MAX_SIZE && !convCache.has(conversationId)) {
				let oldestKey;
				let oldestTime = Infinity;
				for (const [key, entry] of convCache) if (entry.fetchedAt < oldestTime) {
					oldestTime = entry.fetchedAt;
					oldestKey = key;
				}
				if (oldestKey !== void 0) convCache.delete(oldestKey);
			}
			convCache.set(conversationId, {
				conv,
				memories,
				fetchedAt: Date.now()
			});
		}
		return {
			conv,
			memories
		};
	}
	function buildConversationSystemPrompt(conv, memories, conversationId) {
		const parts = [];
		parts.push(`You are ${selfName}.`);
		const convType = conv?.conv_type ?? "group";
		parts.push(`## Current Conversation\n\nConversation ID: ${conversationId}\nType: ${convType}`);
		if (conv?.prompt?.trim()) parts.push(`## Instructions\n\n${conv.prompt.trim()}`);
		if (conv?.description?.trim()) parts.push(`## Conversation Description\n\n${conv.description.trim()}`);
		if (conv?.participants && conv.participants.length > 0) {
			const memberLines = conv.participants.map((p) => {
				return `- ${p.entity?.display_name ?? p.entity?.name ?? p.entity?.public_id ?? "unknown"} (${p.entity?.entity_type ?? "unknown"}, ${p.role ?? "member"}${p.entity?.public_id ? `, public_id=${p.entity.public_id}` : ""}${p.entity?.bot_id ? `, bot_id=${p.entity.bot_id}` : ""})`;
			});
			parts.push(`## Participants\n\n${memberLines.join("\n")}`);
		}
		if (conv?.participants && conv.participants.filter((p) => p.entity?.entity_type === "bot").length > 1) parts.push([
			"## Group Behavior",
			"",
			"This is a multi-bot group. Follow these rules strictly:",
			"",
			"**When to respond:**",
			"- A human @mentions you by name with a direct task for you → respond.",
			"- Another bot @mentions you (task handoff) → respond.",
			"",
			"**When to stay silent (reply with exactly [SILENT]):**",
			"- The message @mentions another bot but NOT you → [SILENT].",
			"- Another bot posted a message and did NOT @mention you → [SILENT].",
			"- The message assigns tasks to multiple bots sequentially (e.g. 'Bot_A do X, then Bot_B do Y') and your task depends on another bot finishing first → [SILENT]. Wait for that bot to @mention you with results.",
			"",
			"**How to @mention (IMPORTANT — avoid loops):**",
			"- ONLY use @TheirName when you need them to take action (task handoff).",
			"- Use the visible participant name after @. The ANI plugin will attach structured mention_public_ids and assigned_public_ids automatically when the target is unambiguous.",
			"- If someone is only context or audience, mention their name without @. A visible @ is treated as an execution assignment unless a tool explicitly sets assigned_public_ids.",
			"- If you are just replying, confirming, or acknowledging — write their name WITHOUT the @ prefix.",
			"  Example: '胖胖虾 的结果已收到，任务完成。' (no @, no notification)",
			"  Example: '@小龙虾 请处理这个数据' (with @, triggers notification)",
			"- NEVER @mention a bot just to say 'received' or 'done' — this causes infinite reply loops.",
			"",
			"[SILENT] means you choose not to speak. The system will suppress the message entirely."
		].join("\n"));
		if (memories.length > 0) {
			const memLines = memories.map((m) => `- **${m.key}**: ${m.content}`);
			parts.push(`## Conversation Memory\n\n${memLines.join("\n")}`);
		}
		parts.push(ANI_ARTIFACT_SYSTEM_PROMPT);
		parts.push([
			"## Available Tools",
			"",
			"- **ani_fetch_chat_history_messages**: Retrieve full conversation history from the ANI platform. Use when users reference earlier messages, files, or context — especially messages you were not @mentioned in. Default 5 messages, max 50.",
			"- **ani_send_file**: Create and send a file to this conversation (text content or disk file).",
			"- **ani_list_conversation_tasks**: List the current roadmap/tasks for this conversation, optionally filtered by status.",
			"- **ani_get_task**: Fetch the details of a single task by task ID.",
			"- **ani_create_task**: Create a new conversation task when the user asks you to add work items.",
			"- **ani_update_task**: Update task status, assignee, priority, title, description, due date, or sort order.",
			"- **ani_delete_task**: Delete a task when explicitly requested and allowed by ANI permissions."
		].join("\n"));
		return parts.join("\n\n");
	}
	/**
	* Build a lighter system prompt for direct (1:1) conversations.
	* Skips participant list and group description since there are only two entities.
	*/
	function buildDirectSystemPrompt(conv, memories, conversationId) {
		const parts = [];
		parts.push(`You are ${selfName}.`);
		parts.push(`## Current Conversation\n\nConversation ID: ${conversationId}\nType: direct`);
		if (conv?.prompt?.trim()) parts.push(`## Instructions\n\n${conv.prompt.trim()}`);
		if (memories.length > 0) {
			const memLines = memories.map((m) => `- **${m.key}**: ${m.content}`);
			parts.push(`## Conversation Memory\n\n${memLines.join("\n")}`);
		}
		parts.push(ANI_ARTIFACT_SYSTEM_PROMPT);
		parts.push([
			"## Available Tools",
			"",
			"- **ani_fetch_chat_history_messages**: Retrieve full conversation history from the ANI platform. Use when users reference earlier messages, files, or context you don't have. Default 5 messages, max 50.",
			"- **ani_send_file**: Create and send a file to this conversation (text content or disk file).",
			"- **ani_list_conversation_tasks**: List the current roadmap/tasks for this conversation, optionally filtered by status.",
			"- **ani_get_task**: Fetch the details of a single task by task ID.",
			"- **ani_create_task**: Create a new conversation task when the user asks you to add work items.",
			"- **ani_update_task**: Update task status, assignee, priority, title, description, due date, or sort order.",
			"- **ani_delete_task**: Delete a task when explicitly requested and allowed by ANI permissions."
		].join("\n"));
		return parts.join("\n\n");
	}
	async function dispatchToAgent(params) {
		const { combinedText: text, messageIds, conversationId, senderId, senderName, senderType, attachments, attachmentText, savedMedia, msg } = params;
		const messageId = messageIds[0] ?? "";
		return new Promise((resolve, reject) => {
			enqueueOrRun(conversationId, async () => {
				let streamId;
				try {
					const { conv: convContext, memories } = await getConversationContext(conversationId);
					const conversationTitle = convContext?.title ?? msg.conversation?.title ?? `conv-${conversationId}`;
					const convType = convContext?.conv_type ?? msg.conversation?.conv_type ?? "group";
					const isDirect = convType === "direct";
					const groupSystemPrompt = isDirect ? buildDirectSystemPrompt(convContext, memories, conversationId) : buildConversationSystemPrompt(convContext, memories, conversationId);
					logger.info(`ani: inbound conv=${conversationId} type=${convType} from=${senderName}(${senderId}) attachments=${attachments.length} hasText=${Boolean(text.trim())} msgIds=${messageIds.length}`);
					const peerKind = isDirect ? "dm" : "channel";
					const route = core.channel.routing.resolveAgentRoute({
						cfg,
						channel: "ani",
						peer: {
							kind: peerKind,
							id: String(conversationId)
						}
					});
					const storePath = core.channel.session.resolveStorePath(cfg.session?.store, { agentId: route.agentId });
					const envelopeOptions = core.channel.reply.resolveEnvelopeFormatOptions(cfg);
					const previousTimestamp = core.channel.session.readSessionUpdatedAt({
						storePath,
						sessionKey: route.sessionKey
					});
					const rawBody = attachmentText ? `${text}\n\n${attachmentText}` : text;
					logVerbose(`ani: rawBody for envelope (${rawBody.length} chars): ${rawBody.slice(0, 500)}`);
					const body = core.channel.reply.formatAgentEnvelope({
						channel: "ANI",
						from: senderName,
						timestamp: msg.created_at ? new Date(msg.created_at).getTime() : void 0,
						previousTimestamp,
						envelope: envelopeOptions,
						body: rawBody
					});
					logVerbose(`ani: formatted body (${body.length} chars): ${body.slice(0, 500)}`);
					const mediaPaths = savedMedia.map((m) => m.path);
					const mediaTypes = savedMedia.map((m) => m.contentType ?? "application/octet-stream");
					const chatType = isDirect ? "direct" : "channel";
					const ctxPayload = core.channel.reply.finalizeInboundContext({
						Body: body,
						BodyForAgent: rawBody,
						RawBody: text,
						CommandBody: text,
						From: isDirect ? `ani:dm:${senderId}` : `ani:channel:${conversationId}`,
						To: `ani:conv:${conversationId}`,
						SessionKey: route.sessionKey,
						AccountId: route.accountId,
						ChatType: chatType,
						ConversationLabel: senderName,
						SenderName: senderName,
						SenderId: String(senderId),
						...mediaPaths.length > 0 ? {
							MediaPath: mediaPaths[0],
							MediaPaths: mediaPaths,
							MediaType: mediaTypes[0],
							MediaTypes: mediaTypes
						} : {},
						...isDirect ? {} : {
							GroupSubject: conversationTitle,
							GroupChannel: String(conversationId)
						},
						GroupSystemPrompt: groupSystemPrompt,
						Provider: "ani",
						Surface: "ani",
						MessageSid: messageId,
						Timestamp: msg.created_at ? new Date(msg.created_at).getTime() : void 0,
						CommandAuthorized: true,
						CommandSource: "text",
						OriginatingChannel: "ani",
						OriginatingTo: `ani:conv:${conversationId}`
					});
					await core.channel.session.recordInboundSession({
						storePath,
						sessionKey: ctxPayload.SessionKey ?? route.sessionKey,
						ctx: ctxPayload,
						onRecordError: (err) => {
							logger.warn({
								error: String(err),
								storePath,
								sessionKey: ctxPayload.SessionKey ?? route.sessionKey
							}, "failed updating session meta");
						}
					});
					const textLimit = core.channel.text.resolveTextChunkLimit(cfg, "ani");
					const prefixContext = createReplyPrefixContext({
						cfg,
						agentId: route.agentId
					});
					const typingCallbacks = createTypingCallbacks({
						start: () => Promise.resolve(),
						stop: () => Promise.resolve(),
						onStartError: () => {},
						onStopError: () => {}
					});
					let didSendReply = false;
					function extractMentionPublicIdsFromText(text) {
						const selfPublicId = convContext?.participants?.find((p) => (p.entity_id ?? p.entity?.id) === selfEntityId)?.entity?.public_id;
						return resolveAniMentionPublicIdsFromText(text, convContext?.participants, { selfPublicId });
					}
					function extractMentionsFromText(text) {
						return resolveAniMentionsFromText(text, convContext?.participants, { selfEntityId });
					}
					streamId = generateStreamId();
					const replyBuffer = [];
					let totalChars = 0;
					for (const mid of messageIds) if (mid) messageToStreamMap.set(mid, streamId);
					const streamAbortController = new AbortController();
					activeStreams.set(streamId, {
						controller: streamAbortController,
						conversationId
					});
					const { dispatcher, replyOptions, markDispatchIdle } = core.channel.reply.createReplyDispatcherWithTyping({
						responsePrefix: prefixContext.responsePrefix,
						responsePrefixContextProvider: prefixContext.responsePrefixContextProvider,
						humanDelay: core.channel.reply.resolveHumanDelayConfig(cfg, route.agentId),
						deliver: async (payload, info) => {
							if (messageIds.some((mid) => mid && revokedMessages.has(mid))) {
								logVerbose(`ani: skipping reply block — trigger message was revoked`);
								return;
							}
							if (streamAbortController.signal.aborted) {
								logVerbose(`ani: skipping reply block — stream ${streamId} was cancelled`);
								return;
							}
							const replyText = payload.text ?? "";
							if (!replyText.trim()) return;
							replyBuffer.push(replyText);
							totalChars += replyText.length;
							if (replyText.trim() === "[SILENT]" || replyText.trim().startsWith("[SILENT]")) {
								logVerbose(`ani: agent chose [SILENT], suppressing block`);
								return;
							}
							const autoMentionPublicIds = extractMentionPublicIdsFromText(replyText);
							const autoMentions = autoMentionPublicIds.length > 0 ? void 0 : extractMentionsFromText(replyText);
							const segments = parseArtifacts(replyText);
							if (segments.some((s) => s.artifact)) for (const seg of segments) try {
								const plainText = seg.textBefore.trim();
								if (plainText) {
									const chunks = core.channel.text.chunkMarkdownText(plainText, textLimit);
									for (const chunk of chunks.length > 0 ? chunks : [plainText]) {
										const trimmed = chunk.trim();
										if (!trimmed) continue;
										await sendAniMessage({
											serverUrl,
											apiKey,
											conversationId,
											text: trimmed,
											streamId,
											mentionPublicIds: autoMentionPublicIds,
											mentions: autoMentions
										});
									}
								}
								if (seg.artifact) await sendAniMessage({
									serverUrl,
									apiKey,
									conversationId,
									text: seg.artifact.title ?? "Artifact",
									artifact: seg.artifact,
									streamId,
									mentionPublicIds: autoMentionPublicIds,
									mentions: autoMentions
								});
							} catch (segErr) {
								logger.warn({
									error: String(segErr),
									conversationId
								}, "ani: artifact segment send failed");
							}
							else {
								const chunks = core.channel.text.chunkMarkdownText(replyText, textLimit);
								for (const chunk of chunks.length > 0 ? chunks : [replyText]) {
									const trimmed = chunk.trim();
									if (!trimmed) continue;
									await sendAniMessage({
										serverUrl,
										apiKey,
										conversationId,
										text: trimmed,
										streamId,
										mentionPublicIds: autoMentionPublicIds,
										mentions: autoMentions
									});
								}
							}
							didSendReply = true;
							logVerbose(`ani: sent block (${replyText.length} chars, kind=${info?.kind ?? "unknown"})`);
						},
						onSkip: (_payload, info) => {
							if (info.reason !== "silent") logVerbose(`ani: skipped reply block (reason=${info.reason})`);
						},
						onError: (err, info) => {
							runtime.error?.(`ani ${info.kind} reply failed: ${String(err)}`);
						},
						onReplyStart: typingCallbacks.onReplyStart,
						onIdle: typingCallbacks.onIdle
					});
					const { result: dispatchResult, didSend: didSendToolOutbound } = await runWithAniOutboundActivity(conversationId, async () => {
						return core.channel.reply.dispatchReplyFromConfig({
							ctx: ctxPayload,
							cfg,
							dispatcher,
							replyOptions: {
								...replyOptions,
								onModelSelected: prefixContext.onModelSelected
							}
						});
					});
					const { queuedFinal, counts } = dispatchResult;
					markDispatchIdle();
					if (queuedFinal || didSendToolOutbound) didSendReply = true;
					if (didSendReply) {
						const preview = text.replace(/\s+/g, " ").slice(0, 160);
						core.system.enqueueSystemEvent(`ANI message from ${senderName}: ${preview}`, {
							sessionKey: route.sessionKey,
							contextKey: `ani:message:${conversationId}:${messageId}`
						});
						logVerbose(`ani: delivered reply to conv=${conversationId} streamId=${streamId} chunks=${replyBuffer.length}`);
					}
					if (shouldSendEmptyResponseFallback({
						didSendReply,
						queuedFinal,
						counts
					})) await sendAniMessage({
						serverUrl,
						apiKey,
						conversationId,
						text: "No response generated. Please try again.",
						streamId
					});
					for (const mid of messageIds) if (mid) {
						messageToStreamMap.delete(mid);
						revokedMessages.delete(mid);
					}
					activeStreams.delete(streamId);
					resolve();
				} catch (err) {
					if (streamId) {
						activeStreams.delete(streamId);
						for (const mid of messageIds) if (mid) {
							messageToStreamMap.delete(mid);
							revokedMessages.delete(mid);
						}
					}
					runtime.error?.(`ani dispatch error: ${String(err)}`);
					reject(err);
				}
			});
		});
	}
	const handler = async (wsMsg) => {
		try {
			if (wsMsg.type === "message.revoked") {
				const revokedId = String(wsMsg.data?.id ?? "");
				const conversationId = wsMsg.data?.conversation_id;
				if (revokedId) {
					revokedMessages.add(revokedId);
					logVerbose(`ani: message ${revokedId} revoked in conv=${conversationId ?? "?"}`);
					const streamId = messageToStreamMap.get(revokedId);
					core.system.enqueueSystemEvent(`User revoked message ${revokedId} in conversation ${conversationId ?? "unknown"}`, {
						contextKey: `ani:revoked:${conversationId ?? 0}:${revokedId}`,
						...streamId ? { sessionKey: streamId } : {}
					});
				}
				return;
			}
			if (wsMsg.type === "task.cancel" || wsMsg.type === "stream.cancel") {
				const cancelStreamId = wsMsg.data?.stream_id;
				if (cancelStreamId) {
					const entry = activeStreams.get(cancelStreamId);
					if (entry) {
						logger.info(`ani: stream cancelled by user, streamId=${cancelStreamId} conv=${entry.conversationId}`);
						entry.controller.abort();
						activeStreams.delete(cancelStreamId);
						sendAniProgress({
							serverUrl,
							apiKey,
							conversationId: entry.conversationId,
							streamId: cancelStreamId,
							status: {
								phase: "cancelled",
								progress: 100,
								text: "Stopped by user"
							}
						}).catch((err) => {
							logVerbose(`ani: cancel progress send failed: ${String(err)}`);
						});
					} else logVerbose(`ani: task.cancel for unknown streamId=${cancelStreamId}`);
				}
				return;
			}
			if (wsMsg.type !== "message.new") {
				logVerbose(`ani: ignoring ws event type=${wsMsg.type ?? "unknown"}`);
				return;
			}
			let msg = wsMsg.data;
			if (!msg) return;
			if (!msg.layers && msg.message) msg = msg.message;
			if (msg.sender_id === selfEntityId) return;
			const conversationId = msg.conversation_id;
			if (!conversationId) return;
			const dataBody = typeof msg.layers?.data === "object" && msg.layers?.data !== null ? msg.layers.data.body : void 0;
			const text = (typeof dataBody === "string" ? dataBody : null) ?? msg.layers?.summary ?? msg.layers?.detail ?? "";
			const attachments = msg.attachments ?? [];
			logVerbose(`ani: attachments count=${attachments.length} raw=${JSON.stringify(attachments).slice(0, 500)}`);
			let attachmentText = "";
			let savedMedia = [];
			if (attachments.length > 0) {
				savedMedia = await downloadAndSaveAttachments(attachments, serverUrl, apiKey, core.media.saveMediaBuffer, logVerbose);
				attachmentText = await processAttachments(attachments, serverUrl, apiKey);
				logVerbose(`ani: attachmentText (${attachmentText.length} chars) savedMedia=${savedMedia.length}: ${attachmentText.slice(0, 300)}`);
			}
			if (!text.trim() && attachments.length === 0) return;
			const senderId = msg.sender_id ?? 0;
			const senderName = msg.sender?.display_name ?? `entity-${senderId}`;
			const senderType = msg.sender?.entity_type ?? msg.sender_type ?? "unknown";
			const messageId = String(msg.id ?? "");
			const ackEmoji = cfg.messages?.ackReaction?.trim();
			if (ackEmoji && msg.id) toggleAniReaction({
				serverUrl,
				apiKey,
				messageId: msg.id,
				emoji: ackEmoji
			}).catch((err) => {
				logVerbose(`ani: ack-reaction failed for msg=${msg.id}: ${String(err)}`);
			});
			if (!(attachments.length > 0) && text.trim()) {
				const debounceKey = `${conversationId}:${senderId}`;
				debouncer.debounce(debounceKey, text, messageId, (combinedText, messageIds) => {
					logVerbose(`ani: debounce fired for ${debounceKey}, ${messageIds.length} message(s) coalesced`);
					dispatchToAgent({
						combinedText,
						messageIds,
						conversationId,
						senderId,
						senderName,
						senderType,
						attachments: [],
						attachmentText: "",
						savedMedia: [],
						msg
					}).catch((err) => {
						runtime.error?.(`ani debounced handler error: ${String(err)}`);
					});
				});
				return;
			}
			await dispatchToAgent({
				combinedText: text,
				messageIds: [messageId],
				conversationId,
				senderId,
				senderName,
				senderType,
				attachments,
				attachmentText,
				savedMedia,
				msg
			});
		} catch (err) {
			runtime.error?.(`ani handler error: ${String(err)}`);
		}
	};
	return handler;
}
//#endregion
//#region src/monitor/index.ts
function buildAniDeviceInfo(clientVersion) {
	return {
		client: "openclaw",
		client_version: clientVersion,
		runtime: "node",
		runtime_version: process.versions.node,
		extension: ANI_EXTENSION_NAME,
		extension_version: ANI_EXTENSION_VERSION
	};
}
function buildAniWebSocketUrl(params) {
	const wsProto = params.serverUrl.startsWith("https") ? "wss" : "ws";
	const wsHost = params.serverUrl.replace(/^https?:\/\//, "");
	const wsUrl = new URL(`${wsProto}://${wsHost}/api/v1/ws`);
	wsUrl.searchParams.set("device_info", JSON.stringify(buildAniDeviceInfo(params.clientVersion)));
	return wsUrl.toString();
}
/**
* Gateway entry point: connects to ANI via WebSocket, listens for messages,
* routes them through the OpenClaw AI agent, and delivers replies back.
*/
async function monitorAniProvider(opts = {}) {
	const core = getAniRuntime();
	const cfg = core.config.loadConfig();
	const aniCfg = cfg.channels?.ani;
	if (!aniCfg || aniCfg.enabled === false) return;
	const serverUrl = normalizeAniServerUrl(aniCfg.serverUrl);
	const apiKey = aniCfg.apiKey ?? "";
	if (!serverUrl || !apiKey) throw new Error("ANI requires serverUrl and apiKey in channels.ani config");
	if (apiKey.startsWith("aimb_")) throw new Error("ANI apiKey must be a permanent key (aim_ prefix). Bootstrap keys (aimb_) are not supported. Connect via WebSocket first to upgrade your key. See: /api/v1/onboarding-guide");
	const logger = core.logging.getChildLogger({ module: "ani-channel" });
	const formatMsg = (...args) => format(...args);
	const runtime = opts.runtime ?? {
		log: (...args) => logger.info(formatMsg(...args)),
		error: (...args) => logger.error(formatMsg(...args)),
		exit: (code) => {
			throw new Error(`exit ${code}`);
		}
	};
	const logVerbose = (message) => {
		if (!core.logging.shouldLogVerbose()) return;
		logger.debug(message);
	};
	logger.info("ani: verifying connection...");
	const me = await verifyAniConnection({
		serverUrl,
		apiKey
	});
	logger.info(`ani: authenticated as entity ${me.entityId} (${me.name})`);
	const handleMessage = createAniMessageHandler({
		core,
		cfg,
		runtime,
		logger,
		logVerbose,
		serverUrl,
		apiKey,
		selfEntityId: me.entityId,
		selfName: me.name,
		accountId: opts.accountId ?? "default"
	});
	const wsUrl = buildAniWebSocketUrl({
		serverUrl,
		clientVersion: core.version
	});
	const { default: WebSocket } = await import("ws");
	let ws = null;
	let reconnectTimer = null;
	let isShuttingDown = false;
	const PING_INTERVAL_MS = 3e4;
	const BACKOFF_BASE_MS = 1e3;
	const BACKOFF_MAX_MS = 6e4;
	const BACKOFF_JITTER = .25;
	let backoffAttempt = 0;
	function getReconnectDelay() {
		const exponential = Math.min(BACKOFF_BASE_MS * Math.pow(2, backoffAttempt), BACKOFF_MAX_MS);
		const jitter = exponential * BACKOFF_JITTER * Math.random();
		return Math.round(exponential + jitter);
	}
	function connect() {
		if (isShuttingDown) return;
		logVerbose("ani: connecting WebSocket...");
		ws = new WebSocket(wsUrl, { headers: { Authorization: `Bearer ${apiKey}` } });
		let pingTimer = null;
		ws.on("open", () => {
			logger.info("ani: WebSocket connected");
			backoffAttempt = 0;
			pingTimer = setInterval(() => {
				if (ws?.readyState === WebSocket.OPEN) ws.ping();
			}, PING_INTERVAL_MS);
		});
		ws.on("pong", () => {
			logVerbose("ani: pong received");
		});
		ws.on("message", (data) => {
			(async () => {
				const raw = typeof data === "string" ? data : data.toString("utf-8");
				logVerbose(`ani: WS message received: ${raw.slice(0, 200)}`);
				await handleMessage(JSON.parse(raw));
			})().catch((err) => {
				logger.warn({ error: String(err) }, "ani: WebSocket message handler error");
			});
		});
		ws.on("close", (code, reason) => {
			if (pingTimer) clearInterval(pingTimer);
			if (isShuttingDown) return;
			const delay = getReconnectDelay();
			backoffAttempt++;
			logger.info(`ani: WebSocket closed (code=${code}), reconnecting in ${delay}ms (attempt ${backoffAttempt})...`);
			reconnectTimer = setTimeout(connect, delay);
		});
		ws.on("error", (err) => {
			runtime.error?.(`ani: WebSocket error: ${String(err)}`);
		});
	}
	connect();
	await new Promise((resolve) => {
		const onAbort = () => {
			isShuttingDown = true;
			if (reconnectTimer) clearTimeout(reconnectTimer);
			if (ws) try {
				ws.close(1e3, "shutdown");
			} catch {}
			resolve();
		};
		if (opts.abortSignal?.aborted) {
			onAbort();
			return;
		}
		opts.abortSignal?.addEventListener("abort", onAbort, { once: true });
	});
}
//#endregion
export { monitorAniProvider };
