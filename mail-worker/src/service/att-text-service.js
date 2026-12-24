import BizError from '../error/biz-error';
import r2Service from './r2-service';
import { stripInvisible, cleanFilename, wrapUntrusted } from '../utils/agent-sanitizer';
import { userKey, assertUnderLimit, recordHit } from '../utils/rate-limit';

// AI/借鉴第二批：附件文本提取（借鉴 prism-mail 附件提取思路，MIT，原创实现）。
// 文本类直接解码；PDF 基础提取（FlateDecode 流解压 + Tj/TJ 文本算子，扫描版无文本层提取不到）；
// 图片走 Workers AI 视觉模型 OCR（失败明确报错降级）。结果缓存 attachments.extracted_text。
const MAX_BYTES = 5 * 1024 * 1024; // 5MB 上限防超时/内存
const MAX_CHARS = 60000;
const TEXT_EXT = ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'xml', 'yml', 'yaml', 'ini', 'text'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

function extOf(name) {
	return String(name || '').split('.').pop().toLowerCase();
}

// D11：流式解压上限防压缩炸弹——边读边计数，超限立即取消，
// 不把解压后全量载入内存。单流上限 2MB、累计上限 8MB（见 extractPdfText）。
const PDF_STREAM_CAP = 2 * 1024 * 1024;
const PDF_TOTAL_CAP = 8 * 1024 * 1024;

async function inflate(bytes, format, cap = PDF_STREAM_CAP) {
	const ds = new DecompressionStream(format);
	const reader = new Blob([bytes]).stream().pipeThrough(ds).getReader();
	const chunks = [];
	let total = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > cap) {
			await reader.cancel().catch(() => {});
			throw new Error('pdf stream too large');
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let off = 0;
	for (const ch of chunks) { out.set(ch, off); off += ch.byteLength; }
	return out;
}

// PDF 字符串解码：(...) 转义与 <...> 十六进制（UTF-16BE 优先）
function decodePdfString(raw) {
	if (raw.startsWith('<')) {
		const hex = raw.slice(1, -1).replace(/\s/g, '');
		const bytes = [];
		for (let i = 0; i + 1 < hex.length; i += 2) bytes.push(parseInt(hex.substr(i, 2), 16));
		if (bytes[0] === 0xfe && bytes[1] === 0xff) {
			let s = '';
			for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
			return s;
		}
		return new TextDecoder('latin1').decode(new Uint8Array(bytes));
	}
	return raw.slice(1, -1)
		.replace(/\\n/g, '\n').replace(/\\r/g, '').replace(/\\t/g, '\t')
		.replace(/\\([()\\])/g, '$1')
		.replace(/\\([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
}

async function extractPdfText(buf) {
	const bytes = new Uint8Array(buf);
	const latin = new TextDecoder('latin1').decode(bytes);
	const chunks = [];
	// 逐个 stream...endstream：FlateDecode 解压后找文本算子；未压缩流直接找
	const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
	let m;
	let inflatedTotal = 0;
	let streamCount = 0;
	while ((m = re.exec(latin)) && chunks.join('').length < MAX_CHARS) {
		if (++streamCount > 200 || inflatedTotal > PDF_TOTAL_CAP) break;
		const start = m.index + m[0].indexOf(m[1]);
		const raw = bytes.slice(start, start + m[1].length);
		let content = null;
		for (const fmt of ['deflate', 'deflate-raw', 'gzip']) {
			try {
				const inflated = await inflate(raw, fmt,
					Math.min(PDF_STREAM_CAP, PDF_TOTAL_CAP - inflatedTotal));
				inflatedTotal += inflated.byteLength;
				content = new TextDecoder('latin1').decode(inflated);
				break;
			} catch { /* 下一种格式/超限跳过该流 */ }
		}
		if (!content) content = m[1];
		if (!content.includes('Tj') && !content.includes('TJ') && !content.includes("'")) continue;
		// [(...)-120(...)] TJ 与 (...) Tj / ' / "
		const tokenRe = /(\((?:\\.|[^()\\])*\)|<[0-9a-fA-F\s]+>)\s*(?:-?\d+(?:\.\d+)?\s*)?(Tj|TJ|'|")?/g;
		let t, line = '';
		while ((t = tokenRe.exec(content))) {
			const s = decodePdfString(t[1]);
			if (s) line += s;
			if (t[2] === 'Tj' || t[2] === "'" || t[2] === '"') { chunks.push(line); line = ''; }
		}
		if (line) chunks.push(line);
		// Td/TD/T* 换行近似
	}
	const text = chunks.map(s => s.trim()).filter(Boolean).join('\n').trim();
	return text;
}

const attTextService = {
	async extract(c, attId, userId, isAdmin) {
		const row = await c.env.db.prepare(`SELECT * FROM attachments WHERE att_id=?`).bind(attId).first();
		if (!row || (!isAdmin && row.user_id !== userId)) throw new BizError('附件不存在或不属于当前用户', 404);
		if (row.extracted_text) {
			return { attId, filename: cleanFilename(row.filename), text: row.extracted_text, cached: true, extractedAt: row.extracted_at };
		}
		if ((row.size || 0) > MAX_BYTES) throw new BizError(`附件超过 ${MAX_BYTES / 1048576}MB 提取上限，请下载后查看`, 400);
		// B5 同类：未缓存提取限流（OCR/解析成本），每用户 60 次/小时，缓存命中不计
		if (userId) {
			const extractKey = userKey('att-extract', userId);
			await assertUnderLimit(c, extractKey, 60, '附件提取过于频繁，请稍后再试');
			await recordHit(c, extractKey, 3600);
		}
		const ext = extOf(row.filename);
		const isText = TEXT_EXT.includes(ext) || String(row.mime_type || '').startsWith('text/') || row.mime_type === 'application/json';
		const isPdf = ext === 'pdf' || row.mime_type === 'application/pdf';
		const isImage = IMAGE_EXT.includes(ext) || String(row.mime_type || '').startsWith('image/');
		if (!isText && !isPdf && !isImage) {
			throw new BizError('暂不支持该类型附件提取（支持 txt/md/csv/json/log 等文本、PDF、图片 OCR）', 400);
		}
		const obj = await r2Service.getObj(c, row.key, row);
		if (!obj) throw new BizError('附件文件不存在（可能已被清理）', 404);
		const buf = obj instanceof ArrayBuffer ? obj : await obj.arrayBuffer();
		if (buf.byteLength > MAX_BYTES) throw new BizError(`附件超过 ${MAX_BYTES / 1048576}MB 提取上限`, 400);

		let text = '', method = '';
		if (isText) {
			text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
			if (text.includes('\uFFFD')) {
				// 可能是 GBK 中文文本，尝试 gb18030
				try { text = new TextDecoder('gb18030').decode(buf); } catch { /* 保持 utf8 */ }
			}
			method = 'text';
		} else if (isPdf) {
			text = await extractPdfText(buf);
			method = 'pdf';
			if (!text) throw new BizError('PDF 未提取到文本层（可能是扫描版/图片型 PDF），请下载查看', 422);
		} else {
			if (!c.env.ai) throw new BizError('Workers AI 未绑定，无法 OCR', 503);
			method = 'ocr';
			try {
				const result = await c.env.ai.run(c.env.ai_ocr_model || '@cf/llava-hf/llava-1.5-7b-hf', {
					image: [...new Uint8Array(buf)],
					prompt: 'Transcribe all text visible in this image exactly, preserving line breaks. Output only the transcribed text, no explanation. If there is no text, output nothing.',
					max_tokens: 1024,
				});
				text = typeof result === 'string' ? result : (result?.description || result?.response || result?.choices?.[0]?.message?.content || '');
			} catch (e) {
				console.error('附件 OCR 失败: ', e);
				throw new BizError('图片 OCR 失败（模型不可用或图片过大），请下载查看', 503);
			}
			if (!String(text).trim()) throw new BizError('图片中未识别到文字', 422);
		}
		text = stripInvisible(String(text)).slice(0, MAX_CHARS).trim();
		if (!text) throw new BizError('未提取到文本内容', 422);
		const at = new Date().toISOString().slice(0, 19).replace('T', ' ');
		await c.env.db.prepare(`UPDATE attachments SET extracted_text=?, extracted_at=? WHERE att_id=?`)
			.bind(text, at, attId).run();
		return { attId, filename: cleanFilename(row.filename), text, method, cached: false, extractedAt: at };
	},

	// AI 摘要喂入：已提取附件文本拼接（上限 4000 字）
	async extractedForEmail(c, emailId) {
		try {
			const { results } = await c.env.db.prepare(
				`SELECT filename, extracted_text FROM attachments WHERE email_id=? AND extracted_text IS NOT NULL AND extracted_text<>'' LIMIT 5`
			).bind(emailId).all();
			if (!results?.length) return '';
			return results.map(r => `【附件 ${cleanFilename(r.filename)}】\n${wrapUntrusted(String(r.extracted_text).slice(0, 2000), 'ATTACHMENT_TEXT')}`).join('\n\n').slice(0, 4000);
		} catch { return ''; }
	},
};

export default attTextService;
