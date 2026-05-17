import { AsyncLocalStorage } from "node:async_hooks";
//#region \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
//#endregion
//#region src/monitor/send.ts
var send_exports = /* @__PURE__ */ __exportAll({
	createAniTask: () => createAniTask,
	deleteAniTask: () => deleteAniTask,
	fetchConversation: () => fetchConversation,
	fetchConversationMemories: () => fetchConversationMemories,
	getAniTask: () => getAniTask,
	listAniTasks: () => listAniTasks,
	resolveAniMentionPublicIdsFromText: () => resolveAniMentionPublicIdsFromText,
	resolveAniMentionsFromText: () => resolveAniMentionsFromText,
	runWithAniOutboundActivity: () => runWithAniOutboundActivity,
	sendAniMessage: () => sendAniMessage,
	sendAniProgress: () => sendAniProgress,
	toggleAniReaction: () => toggleAniReaction,
	updateAniTask: () => updateAniTask,
	uploadAniFile: () => uploadAniFile,
	verifyAniConnection: () => verifyAniConnection
});
const aniOutboundActivity = new AsyncLocalStorage();
async function runWithAniOutboundActivity(conversationId, fn) {
	const activity = {
		conversationId,
		didSend: false
	};
	return {
		result: await aniOutboundActivity.run(activity, fn),
		didSend: activity.didSend
	};
}
function markAniOutboundSent(conversationId, opts = {}) {
	if (opts.statusLayer) return;
	const activity = aniOutboundActivity.getStore();
	if (activity?.conversationId === conversationId) activity.didSend = true;
}
/**
* Fetch wrapper with exponential backoff retry for transient failures.
* Retries on network errors, 429 (rate limit), and 502/503/504 server errors.
*/
async function fetchWithRetry(url, opts, maxAttempts = 3, baseDelayMs = 1e3) {
	let lastErr = null;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) try {
		const res = await fetch(url, opts);
		if (res.status === 429 && attempt < maxAttempts) {
			const retryAfterSec = Number(res.headers.get("Retry-After") || 0);
			const retryDelay = retryAfterSec > 0 ? Math.min(retryAfterSec, 30) * 1e3 : baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500;
			await res.body?.cancel();
			await new Promise((r) => setTimeout(r, retryDelay));
			continue;
		}
		if (res.status >= 502 && res.status <= 504 && attempt < maxAttempts) {
			await res.body?.cancel();
			const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500;
			await new Promise((r) => setTimeout(r, delay));
			continue;
		}
		return res;
	} catch (err) {
		lastErr = err;
		if (attempt < maxAttempts) {
			const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500;
			await new Promise((r) => setTimeout(r, delay));
		}
	}
	throw lastErr ?? /* @__PURE__ */ new Error("fetchWithRetry: all attempts failed");
}
/**
* Upload a file to the ANI backend via multipart form data.
* Endpoint: POST /api/v1/files/upload (max 32MB).
*/
async function uploadAniFile(opts) {
	const url = `${opts.serverUrl}/api/v1/files/upload`;
	const form = new FormData();
	const blob = new Blob([opts.buffer]);
	form.append("file", blob, opts.filename);
	const res = await fetchWithRetry(url, {
		method: "POST",
		headers: { Authorization: `Bearer ${opts.apiKey}` },
		body: form,
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI file upload failed (${res.status}): ${body}`);
	}
	const data = (await res.json()).data ?? {};
	return {
		url: data.url ?? "",
		filename: data.filename ?? opts.filename,
		size: data.size ?? 0
	};
}
/** Send a message to an ANI conversation via REST API. */
async function sendAniMessage(opts) {
	const url = `${opts.serverUrl}/api/v1/messages/send`;
	const layers = opts.artifact ? {
		summary: opts.text,
		data: opts.artifact
	} : { summary: opts.text };
	if (opts.interaction) layers.interaction = opts.interaction;
	if (opts.statusLayer) layers.status = opts.statusLayer;
	let contentType;
	if (opts.artifact) contentType = "artifact";
	else if (opts.contentType) contentType = opts.contentType;
	const payload = {
		conversation_id: opts.conversationId,
		layers,
		...opts.mentionPublicIds && opts.mentionPublicIds.length > 0 ? { mention_public_ids: opts.mentionPublicIds } : {},
		...opts.assignedPublicIds ? { assigned_public_ids: opts.assignedPublicIds } : opts.mentionPublicIds && opts.mentionPublicIds.length > 0 ? { assigned_public_ids: opts.mentionPublicIds } : {},
		...contentType ? { content_type: contentType } : {},
		...opts.mentions && opts.mentions.length > 0 ? { mentions: opts.mentions } : {},
		...opts.attachments && opts.attachments.length > 0 ? { attachments: opts.attachments } : {},
		...opts.replyTo ? { reply_to: opts.replyTo } : {},
		...opts.streamId ? { stream_id: opts.streamId } : {}
	};
	const res = await fetchWithRetry(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${opts.apiKey}`
		},
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI send failed (${res.status}): ${body}`);
	}
	const json = await res.json();
	const msg = json.data ?? json;
	markAniOutboundSent(opts.conversationId, { statusLayer: opts.statusLayer });
	return { messageId: msg.id ?? 0 };
}
/** Fetch conversation details (title, description, prompt, participants). */
async function fetchConversation(opts) {
	const url = `${opts.serverUrl}/api/v1/conversations/${opts.conversationId}`;
	try {
		const res = await fetchWithRetry(url, {
			headers: { Authorization: `Bearer ${opts.apiKey}` },
			signal: AbortSignal.timeout(3e4)
		});
		if (!res.ok) return null;
		return (await res.json()).data ?? null;
	} catch {
		return null;
	}
}
/** Fetch conversation memories. */
async function fetchConversationMemories(opts) {
	const url = `${opts.serverUrl}/api/v1/conversations/${opts.conversationId}/memories`;
	try {
		const res = await fetchWithRetry(url, {
			headers: { Authorization: `Bearer ${opts.apiKey}` },
			signal: AbortSignal.timeout(3e4)
		});
		if (!res.ok) return [];
		return (await res.json()).data?.memories ?? [];
	} catch {
		return [];
	}
}
function resolveAniMentionPublicIdsFromText(text, participants, opts = {}) {
	if (!text || !participants || participants.length === 0) return [];
	const aliasToPublicIds = /* @__PURE__ */ new Map();
	for (const participant of participants) {
		const publicId = participant.entity?.public_id?.trim();
		if (!publicId || publicId === opts.selfPublicId) continue;
		for (const alias of participantAliases(participant)) {
			const key = alias.toLowerCase();
			const ids = aliasToPublicIds.get(key) ?? /* @__PURE__ */ new Set();
			ids.add(publicId);
			aliasToPublicIds.set(key, ids);
		}
	}
	const mentions = [];
	const seen = /* @__PURE__ */ new Set();
	for (const participant of participants) {
		const publicId = participant.entity?.public_id?.trim();
		if (!publicId || publicId === opts.selfPublicId || seen.has(publicId)) continue;
		if (participantAliases(participant).some((alias) => {
			return aliasToPublicIds.get(alias.toLowerCase())?.size === 1 && textMentionsAlias(text, alias);
		})) {
			seen.add(publicId);
			mentions.push(publicId);
		}
	}
	return mentions;
}
function resolveAniMentionsFromText(text, participants, opts = {}) {
	if (!text || !participants || participants.length === 0) return [];
	const mentions = [];
	const seen = /* @__PURE__ */ new Set();
	for (const participant of participants) {
		const entityId = participant.entity_id ?? participant.entity?.id;
		if (!entityId || entityId === opts.selfEntityId || seen.has(entityId)) continue;
		if (participantAliases(participant).some((alias) => textMentionsAlias(text, alias))) {
			seen.add(entityId);
			mentions.push(entityId);
		}
	}
	return mentions;
}
function participantAliases(participant) {
	const candidates = [
		participant.entity?.display_name,
		participant.entity?.name,
		participant.entity?.bot_id,
		participant.entity?.public_id
	];
	const aliases = [];
	const seen = /* @__PURE__ */ new Set();
	for (const candidate of candidates) {
		const alias = candidate?.trim().replace(/^@+/, "");
		if (!alias) continue;
		const key = alias.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		aliases.push(alias);
	}
	return aliases;
}
function textMentionsAlias(text, alias) {
	const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`(^|\\s)@${escaped}(?=$|[\\s:：,，.。!！?？;；、])`, "i").test(text);
}
async function listAniTasks(opts) {
	const query = opts.status ? `?status=${encodeURIComponent(opts.status)}` : "";
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/conversations/${opts.conversationId}/tasks${query}`, {
		headers: { Authorization: `Bearer ${opts.apiKey}` },
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI list tasks failed (${res.status}): ${body}`);
	}
	return (await res.json()).data ?? [];
}
async function getAniTask(opts) {
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/tasks/${opts.taskId}`, {
		headers: { Authorization: `Bearer ${opts.apiKey}` },
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI get task failed (${res.status}): ${body}`);
	}
	const json = await res.json();
	if (!json.data) throw new Error("ANI get task failed: missing task payload");
	return json.data;
}
async function createAniTask(opts) {
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/conversations/${opts.conversationId}/tasks`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${opts.apiKey}`
		},
		body: JSON.stringify({
			title: opts.title,
			...opts.description ? { description: opts.description } : {},
			...opts.assignee_id != null ? { assignee_id: opts.assignee_id } : {},
			...opts.priority ? { priority: opts.priority } : {},
			...opts.due_date ? { due_date: opts.due_date } : {},
			...opts.parent_task_id != null ? { parent_task_id: opts.parent_task_id } : {}
		}),
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI create task failed (${res.status}): ${body}`);
	}
	const json = await res.json();
	if (!json.data) throw new Error("ANI create task failed: missing task payload");
	return json.data;
}
async function updateAniTask(opts) {
	const url = `${opts.serverUrl}/api/v1/tasks/${opts.taskId}`;
	const body = {};
	if (opts.title !== void 0) body.title = opts.title;
	if (opts.description !== void 0) body.description = opts.description;
	if (opts.assignee_id !== void 0) body.assignee_id = opts.assignee_id;
	if (opts.status !== void 0) body.status = opts.status;
	if (opts.priority !== void 0) body.priority = opts.priority;
	if (opts.due_date !== void 0) body.due_date = opts.due_date;
	if (opts.sort_order !== void 0) body.sort_order = opts.sort_order;
	const res = await fetchWithRetry(url, {
		method: "PUT",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${opts.apiKey}`
		},
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const bodyText = await res.text().catch(() => "");
		throw new Error(`ANI update task failed (${res.status}): ${bodyText}`);
	}
	const json = await res.json();
	if (!json.data) throw new Error("ANI update task failed: missing task payload");
	return json.data;
}
async function deleteAniTask(opts) {
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/tasks/${opts.taskId}`, {
		method: "DELETE",
		headers: { Authorization: `Bearer ${opts.apiKey}` },
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI delete task failed (${res.status}): ${body}`);
	}
}
/** Verify the API key works and return entity info. */
async function verifyAniConnection(opts) {
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/me`, {
		headers: { Authorization: `Bearer ${opts.apiKey}` },
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI /me failed (${res.status}): ${body}`);
	}
	const json = await res.json();
	const entity = json.data ?? json;
	const entityId = entity.id ?? 0;
	if (!entityId) throw new Error("ANI /me returned no entity ID — check API key validity");
	return {
		entityId,
		name: entity.display_name ?? "unknown",
		entityType: entity.entity_type ?? "bot"
	};
}
/**
* Send a transient progress event via POST /conversations/:id/progress.
* This is NOT persisted to the database — broadcast to WebSocket clients only.
*/
async function sendAniProgress(opts) {
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/conversations/${opts.conversationId}/progress`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${opts.apiKey}`
		},
		body: JSON.stringify({
			stream_id: opts.streamId,
			status: opts.status
		}),
		signal: AbortSignal.timeout(1e4)
	}, 2);
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI progress failed (${res.status}): ${body}`);
	}
}
/** Toggle an emoji reaction on a message. POST /messages/:id/reactions */
async function toggleAniReaction(opts) {
	const res = await fetchWithRetry(`${opts.serverUrl}/api/v1/messages/${opts.messageId}/reactions`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${opts.apiKey}`
		},
		body: JSON.stringify({ emoji: opts.emoji }),
		signal: AbortSignal.timeout(3e4)
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`ANI reaction failed (${res.status}): ${body}`);
	}
}
//#endregion
export { getAniTask as a, resolveAniMentionsFromText as c, sendAniProgress as d, send_exports as f, verifyAniConnection as g, uploadAniFile as h, fetchConversationMemories as i, runWithAniOutboundActivity as l, updateAniTask as m, deleteAniTask as n, listAniTasks as o, toggleAniReaction as p, fetchConversation as r, resolveAniMentionPublicIdsFromText as s, createAniTask as t, sendAniMessage as u };
