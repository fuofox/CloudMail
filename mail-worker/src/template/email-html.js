import { parseHTML } from 'linkedom';

// 安全修复 A3：TG 预览页清洗。
// - 移除 script/iframe/object/embed/form/meta/base/style/link 等危险元素
//   （取舍：邮件 <style> 样式块被移除，靠样式块排版的邮件预览会降级；
//   内联 style 属性保留，多数营销邮件以行内样式为主，影响可控）。
// - 内联事件、srcdoc、javascript:/vbscript:/data: 链接一律剥离
//   （data: 仅允许 img 的 data:image/* 内嵌图）。
// - body style 不再拼进 <style> 文本（曾可 `</style><img onerror>` 注入），
//   改为白名单校验后经 CSSOM 逐条 setProperty 应用。
// - 页面脚本/样式走 nonce CSP（见 telegram-api），不再 unsafe-inline。

const REMOVE_TAGS = 'script, iframe, object, embed, form, meta, base, style, link, title, noscript, template, frame, frameset, applet, audio, video, source, track, input, button, select, textarea, keygen, portal';
const URL_ATTRS = ['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'cite', 'data', 'ping', 'manifest'];

function sanitizeStyleAttr(value) {
	return String(value || '')
		.split(';')
		.filter(decl => {
			const d = decl.trim().toLowerCase();
			if (!d) return false;
			if (/expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:/.test(d)) return false;
			// url() 只允许 http(s)/相对/data:image，防 data:text/html 等
			const urlMatch = d.match(/url\(\s*['"]?([^'")]+)/);
			if (urlMatch) {
				const u = urlMatch[1].trim();
				if (!/^(https?:\/\/|\/|\.\/|data:image\/)/i.test(u)) return false;
			}
			return true;
		})
		.join(';');
}

// body style 白名单：只保留常见排版属性，值不含 <>{} 等注入字符
const BODY_STYLE_PROPS = new Set([
	'background', 'background-color', 'color', 'font-family', 'font-size',
	'line-height', 'margin', 'margin-top', 'margin-bottom', 'margin-left',
	'margin-right', 'padding', 'padding-top', 'padding-bottom',
	'padding-left', 'padding-right', 'text-align', 'width', 'max-width',
	'min-width', 'direction'
]);

export function sanitizeBodyStyle(value) {
	const out = [];
	for (const decl of String(value || '').split(';')) {
		const idx = decl.indexOf(':');
		if (idx < 0) continue;
		const prop = decl.slice(0, idx).trim().toLowerCase();
		const val = decl.slice(idx + 1).trim();
		if (!BODY_STYLE_PROPS.has(prop)) continue;
		if (!val || /[<>{}\\]|url\s*\(|expression/i.test(val)) continue;
		out.push(`${prop}: ${val}`);
	}
	return out.join('; ');
}

export default function emailHtmlTemplate(html, nonce = '') {
	const { document } = parseHTML(String(html || ''));
	document.querySelectorAll(REMOVE_TAGS).forEach(el => el.remove());
	document.querySelectorAll('*').forEach(el => {
		for (const name of el.getAttributeNames()) {
			const lower = name.toLowerCase();
			if (lower.startsWith('on') || lower === 'srcdoc') {
				el.removeAttribute(name);
				continue;
			}
			if (lower === 'style') {
				const cleaned = sanitizeStyleAttr(el.getAttribute(name));
				if (cleaned) el.setAttribute(name, cleaned);
				else el.removeAttribute(name);
				continue;
			}
			if (!URL_ATTRS.includes(lower)) continue;
			const value = (el.getAttribute(name) || '').replace(/[\u0000-\u0020]+/g, '').trim();
			const tag = (el.tagName || '').toLowerCase();
			const isDataImage = lower === 'src' && tag === 'img' && /^data:image\//i.test(value);
			if (/^(javascript|vbscript|data|blob|file):/i.test(value) && !isDataImage) {
				el.removeAttribute(name);
			}
		}
		// srcset 中的 data:/javascript: 一并剥离
		const srcset = el.getAttribute && el.getAttribute('srcset');
		if (srcset && /(javascript|vbscript|data):/i.test(srcset)) el.removeAttribute('srcset');
	});

	// body style 提取后白名单化，单独下发，绝不拼进样式文本
	const bodyStyle = sanitizeBodyStyle(document.body?.getAttribute?.('style') || '');
	if (document.body) document.body.removeAttribute('style');

	html = document.toString();
	html = html.replace(/{{domain}}/g, '/');
	const safeHtmlJson = JSON.stringify(html).replace(/</g, '\\u003C');
	const safeBodyStyleJson = JSON.stringify(bodyStyle).replace(/</g, '\\u003C');
	const nonceAttr = nonce ? ` nonce="${nonce}"` : '';

	return `<!DOCTYPE html>
<html lang='en' >
<head>
    <meta charset='UTF-8'>
    <meta name='viewport' content='width=device-width, initial-scale=1.0'>
    <style${nonceAttr}>
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            background: #FFF;
        }
        .content-box {
            padding: 15px 10px;
            width: 100%;
            height: 100%;
            overflow: auto;
            font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        }
        .content-html {
            width: 100%;
            height: 100%;
        }
    </style>
</head>
<body>
    <div class='content-box'>
        <div id='container' class='content-html'></div>
    </div>
    <script${nonceAttr}>
        function renderHTML(html, bodyStyle) {
            const container = document.getElementById('container');
            const shadowRoot = container.attachShadow({ mode: 'open' });
            const cleanedHtml = html.replace(/<\\/?body[^>]*>/gi, '');
            shadowRoot.innerHTML = \`
                <style${nonceAttr}>
                    :host {
                        all: initial;
                        width: 100%;
                        height: 100%;
                        font-family: Inter, -apple-system, BlinkMacSystemFont,
                                    'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
                        font-size: 14px;
                        line-height: 1.5;
                        color: #13181D;
                        word-break: break-word;
                        overflow: auto;
                    }
                    h1, h2, h3, h4 { font-size: 18px; font-weight: 700; }
                    p { margin: 0; }
                    a { text-decoration: none; color: #0E70DF; }
                    .shadow-content {
                        background: #FFFFFF;
                        width: fit-content;
                        height: fit-content;
                        min-width: 100%;
                    }
                    img:not(table img) {
                        max-width: 100% !important;
                        height: auto !important;
                    }
                </style>
                <div class="shadow-content">\${cleanedHtml}</div>
            \`;
            // body style 经 CSSOM 逐条应用，不拼样式文本
            if (bodyStyle) {
                const box = shadowRoot.querySelector('.shadow-content');
                for (const decl of bodyStyle.split(';')) {
                    const idx = decl.indexOf(':');
                    if (idx < 0) continue;
                    try {
                        box.style.setProperty(decl.slice(0, idx).trim(), decl.slice(idx + 1).trim());
                    } catch (e) { /* 单条非法声明忽略 */ }
                }
            }
            autoScale(shadowRoot, container);
        }
        function autoScale(shadowRoot, container) {
            if (!shadowRoot || !container) return;
            const shadowContent = shadowRoot.querySelector('.shadow-content');
            if (!shadowContent) return;
            const parentWidth = container.offsetWidth;
            const childWidth = shadowContent.scrollWidth;
            if (childWidth === 0) return;
            shadowRoot.host.style.zoom = parentWidth / childWidth;
        }
        const exampleHtml = ${safeHtmlJson};
        renderHTML(exampleHtml, ${safeBodyStyleJson});
    </script>
</body>
</html>`
}
