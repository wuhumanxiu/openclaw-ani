import { a as getAniTask, c as resolveAniMentionsFromText, h as uploadAniFile, m as updateAniTask, n as deleteAniTask, o as listAniTasks, r as fetchConversation, s as resolveAniMentionPublicIdsFromText, t as createAniTask, u as sendAniMessage } from "./send-JpzbAyK7.mjs";
import { a as setAniRuntime, c as buildChannelConfigSchema, d as deleteAccountFromConfigSection, f as emptyPluginConfigSchema, i as getAniRuntime, m as setAccountEnabledInConfigSection, n as normalizeAniServerUrl, o as DEFAULT_ACCOUNT_ID, p as normalizeAccountId, r as resolveAniCredentials, s as applyAccountNameToChannelSection, t as getMimeType } from "./utils-Dhsnnymb.mjs";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "@sinclair/typebox";
//#region src/config-schema.ts
const AniConfigSchema = z.object({
	enabled: z.boolean().optional(),
	name: z.string().optional(),
	serverUrl: z.string().optional(),
	apiKey: z.string().optional(),
	entityId: z.number().optional(),
	dm: z.object({ policy: z.enum(["open", "disabled"]).optional() }).optional(),
	textChunkLimit: z.number().optional()
});
//#endregion
//#region src/outbound.ts
/** Parse conversation ID from target string like "ani:conv:123" or "123". */
function parseConversationId(to) {
	const cleaned = to.replace(/^ani:/i, "").replace(/^conv:/i, "").replace(/^channel:/i, "").trim();
	if (!/^[1-9]\d*$/.test(cleaned)) throw new Error(`ANI outbound: invalid conversation target "${to}"`);
	return Number.parseInt(cleaned, 10);
}
const aniOutbound = {
	deliveryMode: "direct",
	chunker: (text, limit) => getAniRuntime().channel.text.chunkMarkdownText(text, limit),
	chunkerMode: "markdown",
	textChunkLimit: 4e3,
	sendText: async ({ to, text, mentions }) => {
		const mentionIds = Array.isArray(mentions) ? mentions.map((m) => typeof m === "number" ? m : Number.parseInt(String(m), 10)).filter((n) => !Number.isNaN(n) && n > 0) : void 0;
		const { serverUrl, apiKey } = resolveAniCredentials();
		const conversationId = parseConversationId(to);
		const mentionPublicIds = await resolveOutboundMentionPublicIds({
			serverUrl,
			apiKey,
			conversationId,
			text
		});
		const result = await sendAniMessage({
			serverUrl,
			apiKey,
			conversationId,
			text,
			mentionPublicIds,
			mentions: mentionPublicIds.length > 0 ? void 0 : mentionIds && mentionIds.length > 0 ? mentionIds : await resolveOutboundMentions({
				serverUrl,
				apiKey,
				conversationId,
				text
			})
		});
		return {
			channel: "ani",
			messageId: String(result.messageId),
			roomId: String(conversationId)
		};
	},
	sendMedia: async ({ to, text, mediaUrl }) => {
		const { serverUrl, apiKey } = resolveAniCredentials();
		const conversationId = parseConversationId(to);
		let attachments;
		if (mediaUrl) try {
			const mediaRes = await fetch(mediaUrl, { signal: AbortSignal.timeout(3e4) });
			if (!mediaRes.ok) throw new Error(`Failed to download media (${mediaRes.status})`);
			const contentLength = Number(mediaRes.headers.get("content-length") || 0);
			if (contentLength > 32 * 1024 * 1024) {
				await mediaRes.body?.cancel();
				throw new Error(`Media too large: ${contentLength} bytes (max 32MB)`);
			}
			const contentType = mediaRes.headers.get("content-type") ?? "application/octet-stream";
			const buffer = new Uint8Array(await mediaRes.arrayBuffer());
			let filename = "file";
			try {
				const lastSegment = new URL(mediaUrl).pathname.split("/").pop();
				if (lastSegment && lastSegment.includes(".")) filename = lastSegment;
			} catch {}
			const uploaded = await uploadAniFile({
				serverUrl,
				apiKey,
				buffer,
				filename
			});
			let attachType = "file";
			if (contentType.startsWith("image/")) attachType = "image";
			else if (contentType.startsWith("audio/")) attachType = "audio";
			else if (contentType.startsWith("video/")) attachType = "video";
			attachments = [{
				type: attachType,
				url: uploaded.url,
				filename: uploaded.filename,
				mime_type: contentType,
				size: uploaded.size
			}];
		} catch (err) {
			getAniRuntime().logging?.verbose(`ani: sendMedia failed, falling back to text: ${String(err)}`);
			const fallbackText = text ? `${text}\n\n[Media link: ${mediaUrl}]` : `[Media link: ${mediaUrl}]`;
			const mentionPublicIds = await resolveOutboundMentionPublicIds({
				serverUrl,
				apiKey,
				conversationId,
				text: fallbackText
			});
			const result = await sendAniMessage({
				serverUrl,
				apiKey,
				conversationId,
				text: fallbackText,
				mentionPublicIds,
				mentions: mentionPublicIds.length > 0 ? void 0 : await resolveOutboundMentions({
					serverUrl,
					apiKey,
					conversationId,
					text: fallbackText
				})
			});
			return {
				channel: "ani",
				messageId: String(result.messageId),
				roomId: String(conversationId)
			};
		}
		const contentType = attachments?.[0]?.type;
		const mentionPublicIds = await resolveOutboundMentionPublicIds({
			serverUrl,
			apiKey,
			conversationId,
			text: text ?? ""
		});
		const result = await sendAniMessage({
			serverUrl,
			apiKey,
			conversationId,
			text: text ?? "",
			attachments,
			contentType,
			mentionPublicIds,
			mentions: mentionPublicIds.length > 0 ? void 0 : await resolveOutboundMentions({
				serverUrl,
				apiKey,
				conversationId,
				text: text ?? ""
			})
		});
		return {
			channel: "ani",
			messageId: String(result.messageId),
			roomId: String(conversationId)
		};
	}
};
async function resolveOutboundMentions(opts) {
	if (!opts.text.includes("@")) return void 0;
	const conversation = await fetchConversation(opts);
	const mentions = resolveAniMentionsFromText(opts.text, conversation?.participants);
	return mentions.length > 0 ? mentions : void 0;
}
async function resolveOutboundMentionPublicIds(opts) {
	if (!opts.text.includes("@")) return [];
	const conversation = await fetchConversation(opts);
	return resolveAniMentionPublicIdsFromText(opts.text, conversation?.participants);
}
//#endregion
//#region src/channel.ts
const meta = {
	id: "ani",
	label: "Agent-Native IM",
	selectionLabel: "Agent-Native IM (plugin)",
	docsPath: "/channels/ani",
	docsLabel: "ani",
	blurb: "Agent-Native IM — messaging platform built for AI Bots.",
	order: 80,
	quickstartAllowFrom: false
};
function resolveAniAccount(params) {
	const accountId = normalizeAccountId(params.accountId);
	const aniCfg = params.cfg.channels?.ani ?? {};
	const enabled = aniCfg.enabled !== false;
	const serverUrl = normalizeAniServerUrl(aniCfg.serverUrl);
	const apiKey = aniCfg.apiKey ?? "";
	const configured = Boolean(serverUrl && apiKey && !apiKey.startsWith("aimb_"));
	return {
		accountId,
		enabled,
		name: aniCfg.name?.trim(),
		configured,
		serverUrl: serverUrl || void 0,
		entityId: aniCfg.entityId,
		config: aniCfg
	};
}
const aniPlugin = {
	id: "ani",
	meta,
	capabilities: {
		chatTypes: ["group", "direct"],
		polls: false,
		reactions: true,
		threads: false,
		media: true
	},
	reload: { configPrefixes: ["channels.ani"] },
	configSchema: buildChannelConfigSchema(AniConfigSchema),
	config: {
		listAccountIds: () => [DEFAULT_ACCOUNT_ID],
		resolveAccount: (cfg, accountId) => resolveAniAccount({
			cfg,
			accountId
		}),
		defaultAccountId: () => DEFAULT_ACCOUNT_ID,
		setAccountEnabled: ({ cfg, accountId, enabled }) => setAccountEnabledInConfigSection({
			cfg,
			sectionKey: "ani",
			accountId,
			enabled,
			allowTopLevel: true
		}),
		deleteAccount: ({ cfg, accountId }) => deleteAccountFromConfigSection({
			cfg,
			sectionKey: "ani",
			accountId,
			clearBaseFields: [
				"name",
				"serverUrl",
				"apiKey",
				"entityId"
			]
		}),
		isConfigured: (account) => account.configured,
		describeAccount: (account) => ({
			accountId: account.accountId,
			name: account.name,
			enabled: account.enabled,
			configured: account.configured,
			baseUrl: account.serverUrl
		})
	},
	security: { resolveDmPolicy: ({ account }) => ({
		policy: account.config.dm?.policy ?? "open",
		allowFrom: [],
		policyPath: "channels.ani.dm.policy",
		allowFromPath: "channels.ani.dm.allowFrom"
	}) },
	setup: {
		resolveAccountId: ({ accountId }) => normalizeAccountId(accountId),
		applyAccountName: ({ cfg, accountId, name }) => applyAccountNameToChannelSection({
			cfg,
			channelKey: "ani",
			accountId,
			name
		}),
		validateInput: ({ input }) => {
			if (input.useEnv) return null;
			if (!input.serverUrl?.trim()) return "ANI requires --server-url";
			if (!input.apiKey?.trim()) return "ANI requires --api-key (permanent aim_ key)";
			if ((input.apiKey?.trim() ?? "").startsWith("aimb_")) return "ANI requires a permanent key (aim_ prefix), not a bootstrap key (aimb_). Connect via WebSocket first to upgrade.";
			return null;
		},
		applyAccountConfig: ({ cfg, input }) => {
			const named = applyAccountNameToChannelSection({
				cfg,
				channelKey: "ani",
				accountId: DEFAULT_ACCOUNT_ID,
				name: input.name
			});
			if (input.useEnv) return {
				...named,
				channels: {
					...named.channels,
					ani: {
						...named.channels?.ani,
						enabled: true
					}
				}
			};
			const existing = named.channels?.ani ?? {};
			return {
				...named,
				channels: {
					...named.channels,
					ani: {
						...existing,
						enabled: true,
						...input.serverUrl ? { serverUrl: input.serverUrl.trim().replace(/\/+$/, "") } : {},
						...input.apiKey ? { apiKey: input.apiKey.trim() } : {}
					}
				}
			};
		}
	},
	streaming: { blockStreamingCoalesceDefaults: {
		minChars: 1500,
		idleMs: 1e3
	} },
	outbound: aniOutbound,
	status: {
		defaultRuntime: {
			accountId: DEFAULT_ACCOUNT_ID,
			running: false,
			lastStartAt: null,
			lastStopAt: null,
			lastError: null
		},
		collectStatusIssues: (accounts) => accounts.flatMap((account) => {
			const lastError = typeof account.lastError === "string" ? account.lastError.trim() : "";
			if (!lastError) return [];
			return [{
				channel: "ani",
				accountId: account.accountId,
				kind: "runtime",
				message: `Channel error: ${lastError}`
			}];
		}),
		buildChannelSummary: ({ snapshot }) => ({
			configured: snapshot.configured ?? false,
			baseUrl: snapshot.baseUrl ?? null,
			running: snapshot.running ?? false,
			lastStartAt: snapshot.lastStartAt ?? null,
			lastStopAt: snapshot.lastStopAt ?? null,
			lastError: snapshot.lastError ?? null
		}),
		probeAccount: async ({ account }) => {
			if (!account.serverUrl || !account.config.apiKey) return {
				ok: false,
				error: "not configured",
				elapsedMs: 0
			};
			const start = Date.now();
			try {
				const { verifyAniConnection } = await import("./send-JpzbAyK7.mjs").then((n) => n.f);
				await verifyAniConnection({
					serverUrl: account.serverUrl,
					apiKey: account.config.apiKey
				});
				return {
					ok: true,
					elapsedMs: Date.now() - start
				};
			} catch (err) {
				return {
					ok: false,
					error: err instanceof Error ? err.message : String(err),
					elapsedMs: Date.now() - start
				};
			}
		},
		buildAccountSnapshot: ({ account, runtime, probe }) => ({
			accountId: account.accountId,
			name: account.name,
			enabled: account.enabled,
			configured: account.configured,
			baseUrl: account.serverUrl,
			running: runtime?.running ?? false,
			lastStartAt: runtime?.lastStartAt ?? null,
			lastStopAt: runtime?.lastStopAt ?? null,
			lastError: runtime?.lastError ?? null,
			probe,
			lastProbeAt: runtime?.lastProbeAt ?? null,
			lastInboundAt: runtime?.lastInboundAt ?? null,
			lastOutboundAt: runtime?.lastOutboundAt ?? null
		})
	},
	gateway: { startAccount: async (ctx) => {
		const account = ctx.account;
		ctx.setStatus({
			accountId: account.accountId,
			baseUrl: account.serverUrl
		});
		ctx.log?.info(`[${account.accountId}] starting ANI provider (${account.serverUrl ?? "ani"})`);
		const { monitorAniProvider } = await import("./monitor-CF0OrVNB.mjs");
		return monitorAniProvider({
			runtime: ctx.runtime,
			abortSignal: ctx.abortSignal,
			accountId: account.accountId
		});
	} }
};
//#endregion
//#region src/tools.ts
const TASK_STATUS_VALUES = [
	"pending",
	"in_progress",
	"done",
	"cancelled",
	"handed_over"
];
const TASK_PRIORITY_VALUES = [
	"low",
	"medium",
	"high"
];
function formatTask(task) {
	const assignee = task.assignee?.display_name ?? (task.assignee_id != null ? `#${task.assignee_id}` : "unassigned");
	const creator = task.creator?.display_name ?? `#${task.created_by}`;
	const due = task.due_date ? `, due ${task.due_date}` : "";
	const parent = task.parent_task_id != null ? `, parent #${task.parent_task_id}` : "";
	return [
		`#${task.id} ${task.title}`,
		`status=${task.status}, priority=${task.priority}, assignee=${assignee}, creator=${creator}${due}${parent}`,
		task.description?.trim() ? `description: ${task.description.trim()}` : ""
	].filter(Boolean).join("\n");
}
function validateTaskStatus(status) {
	if (!status) return null;
	return TASK_STATUS_VALUES.includes(status) ? status : `Error: status must be one of ${TASK_STATUS_VALUES.join(", ")}`;
}
function validateTaskPriority(priority) {
	if (!priority) return null;
	return TASK_PRIORITY_VALUES.includes(priority) ? priority : `Error: priority must be one of ${TASK_PRIORITY_VALUES.join(", ")}`;
}
/**
* Agent tool: ani_send_file
*
* Unified file sending tool — handles both generated text content and existing
* files on disk. The tool auto-detects the mode based on which parameter is provided:
*
* - `file_path`: Read binary/text file from disk and send (for screenshots, PDFs, etc.)
* - `content`: Create a new file from text content and send (for generated .md, .csv, etc.)
*
* If both are provided, `file_path` takes precedence.
*/
function createSendFileTool() {
	return {
		label: "Send File to ANI",
		name: "ani_send_file",
		description: [
			"Send a file to the current ANI conversation as a downloadable attachment.",
			"Two modes: (1) provide file_path to send an existing file from disk (screenshot, PDF, image, etc.),",
			"or (2) provide content to create and send a new text file (.md, .csv, .json, etc.).",
			"You MUST provide conversation_id. Provide either file_path OR content (not both)."
		].join(" "),
		parameters: Type.Object({
			conversation_id: Type.Number({ description: "The ANI conversation ID to send the file to" }),
			file_path: Type.Optional(Type.String({ description: "Absolute path to an existing file on disk to send" })),
			filename: Type.Optional(Type.String({ description: "Filename with extension (required when using content mode, optional for file_path mode)" })),
			content: Type.Optional(Type.String({ description: "Text content to create as a new file (for .md, .csv, .json, .txt, etc.)" })),
			caption: Type.Optional(Type.String({ description: "Optional message text to accompany the file" })),
			mention_public_ids: Type.Optional(Type.Array(Type.String(), { description: "ANI public UUIDs to mention. If omitted, visible @names in caption are resolved automatically." })),
			assigned_public_ids: Type.Optional(Type.Array(Type.String(), { description: "Subset of mention_public_ids that should take action. Use [] for mention-only/no agent wake-up." }))
		}),
		execute: async (_toolCallId, args) => {
			const params = args;
			const conversationId = params.conversation_id;
			if (!conversationId) return { content: [{
				type: "text",
				text: "Error: conversation_id is required"
			}] };
			const filePath = params.file_path?.trim();
			const textContent = params.content;
			const caption = params.caption?.trim() ?? "";
			if (!filePath && !textContent) return { content: [{
				type: "text",
				text: "Error: provide either file_path or content"
			}] };
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				let buffer;
				let filename;
				if (filePath) {
					const resolved = path.resolve(filePath);
					const workspace = process.cwd();
					if (!resolved.startsWith(workspace + path.sep) && resolved !== workspace) return { content: [{
						type: "text",
						text: `Access denied: file must be within workspace (${workspace})`
					}] };
					const stat = await fs.stat(resolved);
					if (!stat.isFile()) return { content: [{
						type: "text",
						text: `Error: ${resolved} is not a file`
					}] };
					if (stat.size > 32 * 1024 * 1024) return { content: [{
						type: "text",
						text: `Error: file too large (${(stat.size / 1024 / 1024).toFixed(1)}MB, max 32MB)`
					}] };
					buffer = await fs.readFile(resolved);
					filename = params.filename?.trim() || path.basename(filePath);
				} else {
					filename = params.filename?.trim() || "file.txt";
					buffer = Buffer.from(textContent, "utf-8");
				}
				const mimeType = getMimeType(filename);
				const uploaded = await uploadAniFile({
					serverUrl,
					apiKey,
					buffer,
					filename
				});
				let attachType = "file";
				if (mimeType.startsWith("image/")) attachType = "image";
				else if (mimeType.startsWith("audio/")) attachType = "audio";
				else if (mimeType.startsWith("video/")) attachType = "video";
				const attachments = [{
					type: attachType,
					url: uploaded.url,
					filename: uploaded.filename,
					mime_type: mimeType,
					size: buffer.length
				}];
				const mentionPayload = params.mention_public_ids ? { mentionPublicIds: params.mention_public_ids } : await resolveToolMentions({
					serverUrl,
					apiKey,
					conversationId,
					text: caption || ""
				});
				const result = await sendAniMessage({
					serverUrl,
					apiKey,
					conversationId,
					text: caption || `📎 ${filename}`,
					attachments,
					contentType: attachType,
					...mentionPayload,
					assignedPublicIds: params.assigned_public_ids
				});
				return { content: [{
					type: "text",
					text: `File "${filename}" (${(buffer.length / 1024).toFixed(1)}KB, ${mimeType}) sent to conversation ${conversationId}. Message ID: ${result.messageId}`
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error sending file: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
async function resolveToolMentions(opts) {
	if (!opts.text.includes("@")) return {};
	const conversation = await fetchConversation(opts);
	const mentionPublicIds = resolveAniMentionPublicIdsFromText(opts.text, conversation?.participants);
	if (mentionPublicIds.length > 0) return { mentionPublicIds };
	const mentions = resolveAniMentionsFromText(opts.text, conversation?.participants);
	return mentions.length > 0 ? { mentions } : {};
}
/**
* Agent tool: ani_fetch_chat_history_messages
*
* Fetch the FULL conversation history directly from the ANI platform.
* This is different from sessions_history which only shows messages YOU received.
* This tool returns ALL messages — including those between other participants,
* messages sent while you were offline, and messages you were not @mentioned in.
*/
function createGetHistoryTool() {
	return {
		label: "Fetch Chat Messages from ANI",
		name: "ani_fetch_chat_history_messages",
		description: [
			"Retrieve the full message history of an ANI conversation directly from the platform.",
			"Returns ALL messages including those you were NOT @mentioned in — human-to-human messages, other bots' replies, files shared while you were offline, etc.",
			"Use this when:",
			"- A user says 'look at what I sent earlier' or 'check the file I shared'",
			"- You need context about what happened in the group before you were @mentioned",
			"- You want to summarize the entire conversation, not just your interactions",
			"- sessions_history is missing messages you know exist",
			"Default: returns the 5 most recent messages. Use limit to get more (max 50)."
		].join(" "),
		parameters: Type.Object({
			conversation_id: Type.Number({ description: "The conversation ID to fetch messages from. You can find this in the system prompt under 'Current Conversation'." }),
			limit: Type.Optional(Type.Number({
				description: "Number of messages to return. Default: 5, max: 50. Use 50 to get a fuller picture.",
				default: 5
			})),
			since_id: Type.Optional(Type.Number({ description: "Only return messages with ID greater than this value. Useful for incremental fetching — pass the ID of the last message you already have." }))
		}),
		execute: async (_toolCallId, args) => {
			const params = args;
			const conversationId = params.conversation_id;
			if (!conversationId) return { content: [{
				type: "text",
				text: "Error: conversation_id is required"
			}] };
			const limit = Math.min(Math.max(params.limit ?? 5, 1), 50);
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				let url = `${serverUrl}/api/v1/conversations/${conversationId}/messages?limit=${limit}`;
				if (params.since_id) url += `&since_id=${params.since_id}`;
				const res = await fetch(url, {
					headers: { Authorization: `Bearer ${apiKey}` },
					signal: AbortSignal.timeout(15e3)
				});
				if (!res.ok) return { content: [{
					type: "text",
					text: `Error fetching history: HTTP ${res.status}`
				}] };
				const messages = (await res.json()).data?.messages ?? [];
				const formatted = messages.map((m) => {
					const sender = m.sender?.display_name ?? `entity-${m.sender_id}`;
					const text = m.layers?.summary ?? "";
					const time = m.created_at;
					const atts = m.attachments ?? [];
					return `[${time}] ${sender}: ${text}${atts.length > 0 ? ` [${atts.length} attachment(s): ${atts.map((a) => a.filename ?? a.type).join(", ")}]` : ""}`;
				}).reverse();
				return { content: [{
					type: "text",
					text: `Conversation ${conversationId} — last ${messages.length} messages:\n\n${formatted.join("\n")}`
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
function createListTasksTool() {
	return {
		label: "List ANI Conversation Tasks",
		name: "ani_list_conversation_tasks",
		description: [
			"List the current task roadmap for an ANI conversation.",
			"Use this to inspect task titles, assignees, priorities, parent dependencies, and statuses",
			"before planning work or reporting progress."
		].join(" "),
		parameters: Type.Object({
			conversation_id: Type.Number({ description: "The ANI conversation ID whose tasks should be listed." }),
			status: Type.Optional(Type.String({ description: "Optional status filter: pending, in_progress, done, cancelled, handed_over." }))
		}),
		execute: async (_toolCallId, args) => {
			const params = args;
			if (!params.conversation_id) return { content: [{
				type: "text",
				text: "Error: conversation_id is required"
			}] };
			const statusErr = validateTaskStatus(params.status);
			if (statusErr) return { content: [{
				type: "text",
				text: statusErr
			}] };
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				const tasks = await listAniTasks({
					serverUrl,
					apiKey,
					conversationId: params.conversation_id,
					status: params.status
				});
				if (tasks.length === 0) return { content: [{
					type: "text",
					text: `Conversation ${params.conversation_id} has no tasks${params.status ? ` with status ${params.status}` : ""}.`
				}] };
				return { content: [{
					type: "text",
					text: `Conversation ${params.conversation_id} tasks (${tasks.length}):\n\n${tasks.map(formatTask).join("\n\n")}`
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error listing tasks: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
function createGetTaskTool() {
	return {
		label: "Get ANI Task Details",
		name: "ani_get_task",
		description: "Get the full details and current status for a single ANI task by task ID.",
		parameters: Type.Object({ task_id: Type.Number({ description: "The ANI task ID to retrieve." }) }),
		execute: async (_toolCallId, args) => {
			const params = args;
			if (!params.task_id) return { content: [{
				type: "text",
				text: "Error: task_id is required"
			}] };
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				return { content: [{
					type: "text",
					text: formatTask(await getAniTask({
						serverUrl,
						apiKey,
						taskId: params.task_id
					}))
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error getting task: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
function createCreateTaskTool() {
	return {
		label: "Create ANI Task",
		name: "ani_create_task",
		description: ["Create a new task in the current ANI conversation roadmap.", "The ANI backend will enforce conversation membership and any existing task permissions."].join(" "),
		parameters: Type.Object({
			conversation_id: Type.Number({ description: "The ANI conversation ID where the task should be created." }),
			title: Type.String({ description: "Short task title." }),
			description: Type.Optional(Type.String({ description: "Optional detailed description." })),
			assignee_id: Type.Optional(Type.Number({ description: "Optional entity ID to assign the task to." })),
			priority: Type.Optional(Type.String({ description: "Optional priority: low, medium, or high." })),
			due_date: Type.Optional(Type.String({ description: "Optional due date as RFC3339 timestamp." })),
			parent_task_id: Type.Optional(Type.Number({ description: "Optional parent task ID for dependency trees." }))
		}),
		execute: async (_toolCallId, args) => {
			const params = args;
			if (!params.conversation_id) return { content: [{
				type: "text",
				text: "Error: conversation_id is required"
			}] };
			if (!params.title?.trim()) return { content: [{
				type: "text",
				text: "Error: title is required"
			}] };
			const priorityErr = validateTaskPriority(params.priority);
			if (priorityErr) return { content: [{
				type: "text",
				text: priorityErr
			}] };
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				return { content: [{
					type: "text",
					text: `Task created:\n${formatTask(await createAniTask({
						serverUrl,
						apiKey,
						conversationId: params.conversation_id,
						title: params.title.trim(),
						description: params.description?.trim(),
						assignee_id: params.assignee_id,
						priority: params.priority,
						due_date: params.due_date,
						parent_task_id: params.parent_task_id
					}))}`
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error creating task: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
function createUpdateTaskTool() {
	return {
		label: "Update ANI Task",
		name: "ani_update_task",
		description: [
			"Update an existing ANI task.",
			"Use this to change status, title, description, assignee, priority, due date, or sort order.",
			"The ANI backend enforces existing permissions for creator, assignee, and admin roles."
		].join(" "),
		parameters: Type.Object({
			task_id: Type.Number({ description: "The ANI task ID to update." }),
			title: Type.Optional(Type.String({ description: "Optional new task title." })),
			description: Type.Optional(Type.String({ description: "Optional new description." })),
			assignee_id: Type.Optional(Type.Number({ description: "Optional new assignee entity ID." })),
			status: Type.Optional(Type.String({ description: "Optional new status: pending, in_progress, done, cancelled, handed_over." })),
			priority: Type.Optional(Type.String({ description: "Optional new priority: low, medium, high." })),
			due_date: Type.Optional(Type.String({ description: "Optional new due date as RFC3339 timestamp." })),
			sort_order: Type.Optional(Type.Number({ description: "Optional new sort order integer." }))
		}),
		execute: async (_toolCallId, args) => {
			const params = args;
			if (!params.task_id) return { content: [{
				type: "text",
				text: "Error: task_id is required"
			}] };
			if (params.title === void 0 && params.description === void 0 && params.assignee_id === void 0 && params.status === void 0 && params.priority === void 0 && params.due_date === void 0 && params.sort_order === void 0) return { content: [{
				type: "text",
				text: "Error: provide at least one field to update"
			}] };
			const statusErr = validateTaskStatus(params.status);
			if (statusErr) return { content: [{
				type: "text",
				text: statusErr
			}] };
			const priorityErr = validateTaskPriority(params.priority);
			if (priorityErr) return { content: [{
				type: "text",
				text: priorityErr
			}] };
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				return { content: [{
					type: "text",
					text: `Task updated:\n${formatTask(await updateAniTask({
						serverUrl,
						apiKey,
						taskId: params.task_id,
						title: params.title?.trim(),
						description: params.description?.trim(),
						assignee_id: params.assignee_id,
						status: params.status,
						priority: params.priority,
						due_date: params.due_date,
						sort_order: params.sort_order
					}))}`
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error updating task: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
function createDeleteTaskTool() {
	return {
		label: "Delete ANI Task",
		name: "ani_delete_task",
		description: ["Delete an ANI task by task ID.", "Use with care; the ANI backend still enforces creator/admin permissions."].join(" "),
		parameters: Type.Object({ task_id: Type.Number({ description: "The ANI task ID to delete." }) }),
		execute: async (_toolCallId, args) => {
			const params = args;
			if (!params.task_id) return { content: [{
				type: "text",
				text: "Error: task_id is required"
			}] };
			try {
				const { serverUrl, apiKey } = resolveAniCredentials();
				await deleteAniTask({
					serverUrl,
					apiKey,
					taskId: params.task_id
				});
				return { content: [{
					type: "text",
					text: `Task #${params.task_id} deleted.`
				}] };
			} catch (err) {
				return { content: [{
					type: "text",
					text: `Error deleting task: ${err instanceof Error ? err.message : String(err)}`
				}] };
			}
		}
	};
}
//#endregion
//#region index.ts
const plugin = {
	id: "ani",
	name: "Agent-Native IM",
	description: "ANI Agent-Native IM channel plugin",
	configSchema: emptyPluginConfigSchema(),
	register(api) {
		setAniRuntime(api.runtime);
		const sendFileTool = createSendFileTool();
		const getHistoryTool = createGetHistoryTool();
		const listTasksTool = createListTasksTool();
		const getTaskTool = createGetTaskTool();
		const createTaskTool = createCreateTaskTool();
		const updateTaskTool = createUpdateTaskTool();
		const deleteTaskTool = createDeleteTaskTool();
		const tools = [
			sendFileTool,
			getHistoryTool,
			listTasksTool,
			getTaskTool,
			createTaskTool,
			updateTaskTool,
			deleteTaskTool
		];
		api.registerTool(sendFileTool);
		api.registerTool(getHistoryTool);
		api.registerTool(listTasksTool);
		api.registerTool(getTaskTool);
		api.registerTool(createTaskTool);
		api.registerTool(updateTaskTool);
		api.registerTool(deleteTaskTool);
		api.registerChannel({ plugin: {
			...aniPlugin,
			agentTools: () => tools
		} });
	}
};
//#endregion
export { plugin as default };
