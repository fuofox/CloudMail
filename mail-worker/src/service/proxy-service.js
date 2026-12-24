import { parseHTML } from 'linkedom';
import { and, eq, or, sql } from 'drizzle-orm';
import orm from '../entity/orm';
import email from '../entity/email';
import settingService from './setting-service';
import { signedProxyPath, signedOssPath, verifyProxySign } from '../utils/signing';
import { memHit } from '../utils/rate-limit';

// 可能带远程图地址的属性；data-* 覆盖懒加载写法。
const ATTRS = ['src', 'poster', 'background', 'data-src', 'data-original', 'data-lazy-src'];

const PROXY_BLOCKED_MEDIA_TYPES = new Set([
	'image/svg+xml', 'text/html', 'text/css',
	'application/pdf',
	'application/javascript', 'application/x-javascript', 'application/ecmascript', 'application/x-ecmascript',
	'text/javascript', 'text/ecmascript', 'text/xml', 'application/xml'
]);

const PROXY_IMAGE_EXTENSIONS = new Map([
	['avif', 'image/avif'], ['bmp', 'image/bmp'], ['gif', 'image/gif'],
	['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['jpe', 'image/jpeg'], ['jfif', 'image/jpeg'],
	['pjpeg', 'image/pjpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
	['apng', 'image/apng'], ['ico', 'image/x-icon']
]);

const PROXY_IP_PLACEHOLDER = '192.0.2.1';
const PROXY_MAX_REDIRECTS = 10;
const PROXY_MAX_BYTES = 15 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 10000;
const PROXY_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const proxyService = {

	// Telegram 邮件预览使用邮件 ID，让代理端按邮件正文验证图片 URL。
	async rewriteHtml(c, html, emailId) {
		if (!html || !emailId) {
			return html;
		}
		const { r2Domain } = await settingService.query(c);
		return this.applyRewrite(html, this.rewriter(c, emailId, r2Domain), r2Domain);
	},

	// 发出邮件前把 /proxy?url= 还原成原始外链，避免引用正文把代理地址带给收件人。
	restoreHtml(html) {
		if (!html) {
			return html;
		}
		return this.applyRestore(html);
	},

	// Worker 入口 /proxy：邮件正文包含目标 URL 时，代拉图片。
	async fetchImage(c, params, clientIpAddr = '') {
		const rawUrl = params.get('url');
		const emailId = params.get('emailId');
		if (!rawUrl || !/^[1-9]\d{0,12}$/.test(emailId || '')) return new Response(null, { status: 403 });
		// A9：HMAC 签名（emailId+url+过期）必填，旧无签名链接失效，重新打开邮件即重新签发
		if (!await verifyProxySign(c, emailId, rawUrl, params.get('exp'), params.get('sig'))) {
			return new Response(null, { status: 403 });
		}
		// A9：限速（内存滑动窗口，IP 600/分钟、单邮件 300/分钟）
		if (!memHit(`proxy:ip:${clientIpAddr || 'unknown'}`, 600, 60000)
			|| !memHit(`proxy:email:${emailId}`, 300, 60000)) {
			return new Response(null, { status: 429 });
		}
		try {
			const target = this.proxyTarget(rawUrl);
			if (!target) return new Response(null, { status: 400 });
			const sourceForms = [rawUrl, rawUrl.replace(/&/g, '&amp;'), rawUrl.replace(/^https:/i, '')];
			const match = await orm(c).select({ emailId: email.emailId }).from(email)
				.where(and(
					eq(email.emailId, Number(emailId)),
					or(...sourceForms.map(source => sql`instr(${email.content}, ${source}) > 0`))
				))
				.limit(1)
				.get();
			if (!match) return new Response(null, { status: 403 });

			return this.fetchValidatedImage(target);
		} catch {
			return new Response(null, { status: 502 });
		}
	},

	async fetchValidatedImage(initialTarget) {
		try {
			let target = initialTarget;

			const requestOptions = {
				redirect: 'manual',
				// 使用文档保留地址覆盖可修改的访客 IP 头。
				headers: {
					'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
					'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
					'Accept-Encoding': 'gzip, deflate, br, zstd',
					'X-Real-IP': PROXY_IP_PLACEHOLDER,
					'CF-Connecting-IP': PROXY_IP_PLACEHOLDER
				}
			};

			let res = await fetch(target.href, { ...requestOptions, signal: AbortSignal.timeout(PROXY_TIMEOUT_MS) });

			for (let redirects = 0; PROXY_REDIRECT_STATUSES.has(res.status); redirects++) {
				const location = res.headers.get('Location');
				await res.body?.cancel();
				if (redirects >= PROXY_MAX_REDIRECTS) {
					return new Response(null, { status: 502 });
				}
				target = this.proxyTarget(location, target);
				if (!target) {
					return new Response(null, { status: 502 });
				}
				res = await fetch(target.href, { ...requestOptions, signal: AbortSignal.timeout(PROXY_TIMEOUT_MS) });
			}

			if (!res.ok) {
				// Upstream error pages are untrusted documents, not images. Never
				// forward their body, cookies, redirects or content type on our origin.
				await res.body?.cancel();
				return new Response(null, { status: 502, headers: {
					'Cache-Control': 'no-store',
					'X-Content-Type-Options': 'nosniff',
					'Content-Security-Policy': "sandbox; default-src 'none'",
					'Referrer-Policy': 'no-referrer'
				} });
			}

			// A9：大小上限（声明长度先判，流式计数兜底见下方 body 包装）
			const declaredLength = Number(res.headers.get('Content-Length'));
			if (Number.isFinite(declaredLength) && declaredLength > PROXY_MAX_BYTES) {
				await res.body?.cancel();
				return new Response(null, { status: 413 });
			}

			let type = res.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();

			if (!type || type === 'application/octet-stream') {
				// 从最终 URL 去掉查询参数和片段后，按结尾扩展名推断图片类型。
				const urlWithoutQuery = target.href.split(/[?#]/, 1)[0];
				const extension = urlWithoutQuery.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
				type = PROXY_IMAGE_EXTENSIONS.get(extension) || 'application/octet-stream';
			}

			if (!res.body || (type !== 'image/svg+xml' && (PROXY_BLOCKED_MEDIA_TYPES.has(type) || type.endsWith('+xml')))) {
				await res.body?.cancel();
				return new Response(null, { status: 415 });
			}

			if (type === 'image/svg+xml') {
				const rawSvg = await res.text();
				if (rawSvg.length > PROXY_MAX_BYTES) return new Response(null, { status: 413 });
				const svg = await this.sanitizeSvg(rawSvg);
				if (!svg) return new Response(null, { status: 415 });
				return new Response(svg, {
					status: res.status,
					headers: new Headers({
						'Content-Type': 'image/svg+xml',
						'X-Content-Type-Options': 'nosniff',
						'Content-Security-Policy': "sandbox; default-src 'none'",
						'Referrer-Policy': 'no-referrer',
						'Cache-Control': 'public, max-age=3600'
					})
				});
			}

			const headers = new Headers({
				'Content-Type': type,
				'X-Content-Type-Options': 'nosniff',
				'Content-Security-Policy': "sandbox; default-src 'none'",
				'Referrer-Policy': 'no-referrer',
				'Cache-Control': 'public, max-age=3600'
			});

			const disposition = res.headers.get('Content-Disposition');
			if (disposition) {
				headers.set('Content-Disposition', disposition);
			}

			let body = res.body;
			// A9：流式计数，超 15MB 中断（无 Content-Length 或声明不实时兜底）
			let seenBytes = 0;
			body = body.pipeThrough(new TransformStream({
				transform(chunk, controller) {
					seenBytes += chunk.byteLength;
					if (seenBytes > PROXY_MAX_BYTES) {
						controller.error(new Error('proxy image too large'));
						return;
					}
					controller.enqueue(chunk);
				}
			}));
			const length = res.headers.get('Content-Length');
			const encoding = res.headers.get('Content-Encoding')?.toLowerCase();

			// Workers 从固定长度流生成 Content-Length。压缩响应的上游长度可能与解码后的内容不同。
			if (length && /^\d+$/.test(length) && Number.isSafeInteger(Number(length)) && (!encoding || encoding === 'identity')) {
				const { readable, writable } = new FixedLengthStream(Number(length));
				// 传输错误会通过 readable 传给客户端。
				body.pipeTo(writable).catch(() => {});
				body = readable;
			}

			return new Response(body, { status: res.status, headers });
		} catch {
			return new Response(null, { status: 502 });
		}
	},

	sanitizeSvg(source) {
		let svg = String(source || '').match(/<svg\b[\s\S]*<\/svg\s*>/i)?.[0];
		if (!svg) return '';

		svg = svg.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, '');
		svg = svg.replace(/<(script|iframe|object|embed|foreignObject|audio|video|image|use|style|link|meta|animate|animateMotion|animateTransform|set|feImage)\b[^>]*>[\s\S]*?<\/\1\s*>|<(?:script|iframe|object|embed|foreignObject|audio|video|image|use|style|link|meta|animate|animateMotion|animateTransform|set|feImage)\b[^>]*\/?>/gi, '');
		svg = svg.replace(/\s+(?:on[a-z0-9_:-]*|style|srcdoc|xml:base)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
		svg = svg.replace(/\s+((?:xlink:)?href)\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/gi, (attribute, name, quotedValue, doubleQuotedValue, singleQuotedValue) => {
			const value = doubleQuotedValue ?? singleQuotedValue ?? quotedValue;
			return value.startsWith('#') ? attribute : '';
		});
		svg = svg.replace(/\s+([^\s=/>]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (attribute, name) => {
			return /url\s*\(/i.test(attribute) ? '' : attribute;
		});

		return svg;
	},

	// ---------- 私有方法 ----------

	// B6 复测修复：站内附件 key 只有属于本邮件时才签发下载 URL，
	// 防止把他人附件 key 植入自己邮件正文借签名 oracle 下载。
	async allowedAttKeys(c, emailId) {
		try {
			const rows = await c.env.db.prepare(
				'SELECT key FROM attachments WHERE email_id = ?'
			).bind(Number(emailId)).all();
			return new Set((rows.results || []).map(r => r.key));
		} catch { return new Set(); }
	},

	rewriter(c, emailId, r2Domain) {
		let allowedPromise = null;
		return async raw => {
			allowedPromise = allowedPromise || this.allowedAttKeys(c, emailId);
			return this.signedUrlFor(c, raw, emailId, r2Domain, await allowedPromise);
		};
	},

	// 单个图片地址 → 签名地址：站内附件走签名 /oss，外链走签名 /proxy，其余不动
	async signedUrlFor(c, raw, emailId, r2Domain, allowedAttKeys = null) {
		if (!raw) return null;
		const value = String(raw).trim();
		if (!value || /^(data:|blob:|cid:|#)/i.test(value)) return null;
		const attKey = this.attKeyOf(value, r2Domain);
		if (attKey) {
			const allowed = allowedAttKeys || await this.allowedAttKeys(c, emailId);
			return allowed.has(attKey) ? signedOssPath(c, attKey) : null;
		}
		const restored = this.fromProxyPath(value);
		const url = restored || (this.shouldProxyUrl(value, r2Domain) ? this.absoluteUrl(value) : null);
		if (!url) return null;
		return signedProxyPath(c, emailId, url);
	},

	// 识别站内附件地址形态，返回存储 key（旧 key 兼容：key 本身不变，只加签名）
	attKeyOf(value, r2Domain) {
		let v = String(value || '').trim();
		if (v.startsWith('{{domain}}')) v = '/' + v.slice('{{domain}}'.length);
		const origin = this.r2Origin(r2Domain);
		if (origin && v.startsWith(origin + '/')) v = v.slice(origin.length);
		// 去掉已有签名/查询，只认 attachments/ 前缀的 key
		const pathOnly = v.split(/[?#]/)[0];
		const m = pathOnly.match(/^(?:\.{0,2}\/(?:oss\/)?|\/(?:oss\/)?|)(attachments\/[A-Za-z0-9._/-]+)$/);
		if (!m) return null;
		const key = m[1];
		if (key.includes('..')) return null;
		return key;
	},

	// 网页阅读区：给邮件正文里的外链图/内嵌附件批量签名（正则改属性值，不重排 HTML）。
	// 前端 proxyEmailImages 对已签名 /proxy、/oss 地址保持不动，远程图片屏蔽/加载流程不变。
	async signMailContent(c, html, emailId) {
		if (!html || !emailId) return html;
		if (!/(https?:|\/\/|{{domain}}|attachments\/)/i.test(html)) return html;
		const { r2Domain } = await settingService.query(c);
		const attrRe = /\b(src|poster|background|data-src|data-original|data-lazy-src)\s*=\s*("([^"]*)"|'([^']*)')/gi;
		const urls = new Set();
		for (const m of html.matchAll(attrRe)) urls.add(m[3] ?? m[4] ?? '');
		for (const m of html.matchAll(/\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
			for (const part of String(m[2] ?? m[3] ?? '').split(',')) {
				const u = part.trim().split(/\s+/)[0];
				if (u) urls.add(u);
			}
		}
		for (const m of html.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) urls.add(m[2]);
		const signed = new Map();
		const allowedAttKeys = await this.allowedAttKeys(c, emailId);
		await Promise.all([...urls].map(async u => {
			const s2 = await this.signedUrlFor(c, u, emailId, r2Domain, allowedAttKeys).catch(() => null);
			if (s2 && s2 !== u) signed.set(u, s2);
		}));
		if (!signed.size) return html;
		let out = html.replace(attrRe, (whole, attr, quoted, dq, sq) => {
			const u = dq ?? sq ?? '';
			const s2 = signed.get(u);
			if (!s2) return whole;
			const q = quoted.startsWith('"') ? '"' : "'";
			return `${attr}=${q}${s2.replace(/&/g, '&amp;')}${q}`;
		});
		out = out.replace(/\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/gi, (whole, quoted, dq, sq) => {
			const val = dq ?? sq ?? '';
			const replaced = val.split(',').map(part => {
				const bits = part.trim().split(/\s+/);
				if (bits[0] && signed.has(bits[0])) bits[0] = signed.get(bits[0]).replace(/&/g, '&amp;');
				return bits.join(' ');
			}).join(', ');
			const q = quoted.startsWith('"') ? '"' : "'";
			return `srcset=${q}${replaced}${q}`;
		});
		out = out.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (whole, quote, u) => {
			const s2 = signed.get(u);
			return s2 ? `url(${quote}${s2}${quote})` : whole;
		});
		return out;
	},

	proxyTarget(rawUrl, base) {
		if (!rawUrl?.trim()) {
			return null;
		}
		try {
			const url = new URL(rawUrl, base);
			const host = url.hostname.replace(/\.$/, '');
			if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
				return null;
			}
			// 过滤 IP 字面量和本地域名，不解析 DNS 记录。
			if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) ||
				/\.(localhost|local|internal)$/.test(host)) {
				return null;
			}
			return url;
		} catch {
			return null;
		}
	},

	// 在生成代理链接前移除疑似追踪图：宽或高为 0，或宽高均为 1px 的外链图片。
	// 检查普通、懒加载和响应式图片来源，也识别已经改写过的代理链接。
	removeTrackingImages(document, r2Domain) {
		const isExternal = url => this.fromProxyPath(url) || this.shouldProxyUrl(url, r2Domain);
		const hasExternalImage = el => ATTRS.some(attr => isExternal(el.getAttribute(attr))) ||
			el.getAttribute('srcset')?.split(',').some(candidate => isExternal(candidate.trim().split(/\s+/, 1)[0]));

		for (const img of document.querySelectorAll('img')) {
			const width = this.imageDimension(img, 'width');
			const height = this.imageDimension(img, 'height');
			if (width !== 0 && height !== 0 && !(width === 1 && height === 1)) {
				continue;
			}

			// picture 的 source 也可能提供外链，命中后一起移除。
			const picture = img.parentElement?.localName === 'picture' ? img.parentElement : null;
			if (hasExternalImage(img) || (picture && Array.from(picture.querySelectorAll('source')).some(hasExternalImage))) {
				(picture || img).remove();
			}
		}
	},

	// 优先读取内联样式，再回退到对应的 HTML 属性。
	// 仅识别过滤规则所需的 0 和 1px，其余值返回 undefined。
	imageDimension(img, name) {
		const value = (img.style.getPropertyValue(name) || img.getAttribute(name) || '').replace(/\s*!important$/i, '').trim();
		if (/^(?:0+(?:\.0+)?|\.0+)(?:px|%)?$/i.test(value)) {
			return 0;
		}
		if (/^0*1(?:\.0+)?(?:px)?$/i.test(value)) {
			return 1;
		}
	},

	// Telegram 预览将图片属性、srcset 和 CSS url 改成同源代理地址。
	async applyRewrite(html, rewriteUrl, r2Domain) {
		const { document } = parseHTML(html);
		this.removeTrackingImages(document, r2Domain);
		const updates = [];
		const rewriteAttr = async (el, attr) => {
			const path = await rewriteUrl(el.getAttribute(attr));
			if (path) {
				el.setAttribute(attr, path);
			}
		};

		document.querySelectorAll('img,source,video,audio,track,input').forEach(el => {
			ATTRS.forEach(attr => updates.push(rewriteAttr(el, attr)));
			const srcset = el.getAttribute('srcset');
			if (srcset) {
				updates.push(this.rewriteSrcset(srcset, rewriteUrl).then(value => el.setAttribute('srcset', value)));
			}
		});

		document.querySelectorAll('[background]').forEach(el => updates.push(rewriteAttr(el, 'background')));
		document.querySelectorAll('[style]').forEach(el => {
			updates.push(this.rewriteCssUrls(el.getAttribute('style'), rewriteUrl).then(value => el.setAttribute('style', value)));
		});
		document.querySelectorAll('style').forEach(el => {
			updates.push(this.rewriteCssUrls(el.textContent, rewriteUrl).then(value => { el.textContent = value; }));
		});

		await Promise.all(updates);
		return document.toString();
	},

	// 把正文里的 /proxy?url= 还原成原始地址。
	applyRestore(html) {
		const { document } = parseHTML(html);
		const restoreAttr = (el, attr) => {
			const original = this.fromProxyPath(el.getAttribute(attr));
			if (original) {
				el.setAttribute(attr, original);
			}
		};

		document.querySelectorAll('img,source,video,audio,track,input').forEach(el => {
			ATTRS.forEach(attr => restoreAttr(el, attr));
			const srcset = el.getAttribute('srcset');
			if (srcset) {
				el.setAttribute('srcset', this.restoreSrcset(srcset));
			}
		});

		document.querySelectorAll('[background]').forEach(el => restoreAttr(el, 'background'));
		document.querySelectorAll('[style]').forEach(el => {
			el.setAttribute('style', this.restoreCssUrls(el.getAttribute('style')));
		});
		document.querySelectorAll('style').forEach(el => {
			el.textContent = this.restoreCssUrls(el.textContent);
		});

		return document.toString();
	},

	// 从新旧代理链接中还原原图地址，兼容编辑器输出的相对地址。
	fromProxyPath(raw) {
		if (!raw || !String(raw).includes('proxy?')) {
			return null;
		}
		try {
			const path = new URL(raw, 'https://proxy.invalid/');
			if (path.pathname !== '/proxy') {
				return null;
			}
			const original = path.searchParams.get('url');
			return /^https?:\/\//i.test(original || '') ? original : null;
		} catch {
			return null;
		}
	},

	// 协议相对地址 //cdn.example/a.png 补成 https:。
	absoluteUrl(value) {
		const trimmed = String(value).trim();
		if (trimmed.startsWith('//')) {
			return 'https:' + trimmed;
		}
		return trimmed;
	},

	// 只代理 http(s) 外链；跳过 CID、data/blob、本站附件、已代理地址、自有 R2。
	shouldProxyUrl(raw, r2Domain) {
		if (!raw) {
			return false;
		}
		const value = String(raw).trim();
		if (!value || value.startsWith('{{domain}}') || /^(data:|blob:|cid:)/i.test(value)) {
			return false;
		}
		if (value.includes('proxy?url=')) {
			return false;
		}
		if (value.startsWith('//')) {
			return this.shouldProxyUrl('https:' + value, r2Domain);
		}
		if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
			return false;
		}

		let parsed;
		try {
			parsed = new URL(value);
		} catch {
			return false;
		}
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return false;
		}
		const origin = this.r2Origin(r2Domain);
		return !(origin && parsed.origin === origin);
	},

	// 改写 srcset 里每一段 URL，保留 1x / 2x 等描述符。
	async rewriteSrcset(srcset, rewriteUrl) {
		const parts = await Promise.all(String(srcset).split(',').map(async part => {
			const bits = part.trim().split(/\s+/);
			const path = await rewriteUrl(bits[0]);
			if (path) {
				bits[0] = path;
			}
			return bits.join(' ');
		}));
		return parts.join(', ');
	},

	// 还原 srcset 里每一段代理地址。
	restoreSrcset(srcset) {
		return String(srcset).split(',').map(part => {
			const bits = part.trim().split(/\s+/);
			const original = this.fromProxyPath(bits[0]);
			if (original) {
				bits[0] = original;
			}
			return bits.join(' ');
		}).join(', ');
	},

	// 改写 style / <style> 中的 url(...)，一般是背景图。
	async rewriteCssUrls(css, rewriteUrl) {
		if (!css) {
			return css;
		}
		const pattern = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
		const paths = await Promise.all(Array.from(css.matchAll(pattern), match => rewriteUrl(match[2])));
		let index = 0;
		return css.replace(pattern, (match, quote) => {
			const path = paths[index++];
			return path ? 'url(' + quote + path + quote + ')' : match;
		});
	},

	// 还原 CSS url(...) 里的代理地址。
	restoreCssUrls(css) {
		if (!css) {
			return css;
		}
		return String(css).replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, url) => {
			const original = this.fromProxyPath(url);
			if (!original) {
				return match;
			}
			return `url(${quote}${original}${quote})`;
		});
	},

	// 把配置里的 R2 域名收成 origin，用来识别自有对象存储上的图。
	r2Origin(r2Domain) {
		if (!r2Domain) {
			return '';
		}
		try {
			const withScheme = /^https?:\/\//i.test(r2Domain) ? r2Domain : `https://${r2Domain}`;
			return new URL(withScheme).origin;
		} catch {
			return '';
		}
	}
};

export default proxyService;
