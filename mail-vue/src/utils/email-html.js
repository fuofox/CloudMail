import DOMPurify from 'dompurify'

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName !== 'A' || node.getAttribute('target')?.toLowerCase() !== '_blank') return
    const rel = new Set((node.getAttribute('rel') || '').split(/\s+/).filter(Boolean))
    rel.add('noopener')
    rel.add('noreferrer')
    node.setAttribute('rel', [...rel].join(' '))
})

// 安全补做：邮件 CSS 作用域化——剥离可逃逸阅读区的定位声明。
// position:fixed/sticky 在 shadow DOM 内仍相对视口定位，可遮罩全站 UI 做视觉欺骗；
// 极值 z-index 同理。普通排版样式（颜色/字号/间距/背景）保留。
export function stripDangerousCss(css) {
    return String(css || '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (m, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/\\(.)/g, '$1')
        .replace(/position\s*:\s*var\([^;}]*;?/gi, '')
        .replace(/z-index\s*:\s*(?:var|calc)\([^;}]*;?/gi, '')
        .replace(/position\s*:\s*(fixed|sticky|absolute)\b[^;}]*;?/gi, '')
        .replace(/z-index\s*:\s*([+-]?\d+)\b[^;}]*;?/gi, (match, value) =>
            Math.abs(Number(value)) > 999 ? '' : match)
}

export function sanitizeEmailHtml(html) {
    if (!html) return html
    const clean = DOMPurify.sanitize(html, {
        WHOLE_DOCUMENT: true,
        ADD_ATTR: ['target'],
    })
    const document = new DOMParser().parseFromString(clean, 'text/html')
    document.querySelectorAll('style').forEach(element => {
        element.textContent = stripDangerousCss(element.textContent)
    })
    document.querySelectorAll('[style]').forEach(element => {
        const position = element.style.getPropertyValue('position').trim().toLowerCase()
        if (position === 'fixed' || position === 'sticky' || position === 'absolute' || position.includes('var(')) {
            element.style.removeProperty('position')
        }
        const zIndexRaw = element.style.getPropertyValue('z-index').trim().toLowerCase()
        if (zIndexRaw.includes('var(') || zIndexRaw.includes('calc(')) {
            element.style.removeProperty('z-index')
        }
        const zIndex = Number(zIndexRaw)
        if (Number.isFinite(zIndex) && Math.abs(zIndex) > 999) {
            element.style.removeProperty('z-index')
        }
    })
    if (document.body?.style) {
        const position = document.body.style.getPropertyValue('position').trim().toLowerCase()
        if (position === 'fixed' || position === 'sticky' || position === 'absolute') {
            document.body.style.removeProperty('position')
        }
    }
    return document.documentElement.outerHTML
}

const IMAGE_URL_ATTRIBUTES = ['src', 'poster', 'background', 'data-src', 'data-original', 'data-lazy-src']
const IMAGE_TAGS = 'img,source,video,audio,track,input'

function emailProxyUrl(value, emailId) {
    const original = String(value || '').trim()
    if (!original || /^(data:|blob:|cid:|#|\/)/i.test(original)) return value
    try {
        const url = new URL(original.startsWith('//') ? `https:${original}` : original)
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return value
        const sourceUrl = original.startsWith('//') ? `https:${original}` : original
        return '/proxy?' + new URLSearchParams({ url: sourceUrl, emailId: String(emailId) })
    } catch {
        return value
    }
}

function hasZeroWidth(image) {
    const width = (image.style.getPropertyValue('width') || image.getAttribute('width') || '')
        .replace(/\s*!important$/i, '')
        .trim()
    return /^(?:0+(?:\.0+)?|\.0+)(?:px|%)?$/i.test(width)
}

function isExternalImageUrl(value) {
    const url = String(value || '').trim()
    if (/^https?:\/\//i.test(url) || url.startsWith('//')) return true
    try {
        const resolved = new URL(url, window.location.origin)
        return resolved.pathname === '/proxy' && resolved.searchParams.has('url')
    } catch {
        return false
    }
}

function hasExternalImageSource(element) {
    if (IMAGE_URL_ATTRIBUTES.some(attribute => isExternalImageUrl(element.getAttribute(attribute)))) {
        return true
    }
    return String(element.getAttribute('srcset') || '').split(',').some(candidate => {
        const url = candidate.trim().split(/\s+/, 1)[0]
        return isExternalImageUrl(url)
    })
}

function rewriteEmailImageSrcset(value, emailId) {
    return String(value || '').split(',').map(candidate => {
        const parts = candidate.trim().split(/\s+/)
        if (parts[0]) parts[0] = emailProxyUrl(parts[0], emailId)
        return parts.join(' ')
    }).join(', ')
}

function rewriteEmailImageCss(css, emailId) {
    return String(css || '').replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, value) => {
        const rewritten = emailProxyUrl(value, emailId)
        return rewritten === value ? match : `url(${quote}${rewritten}${quote})`
    })
}

export function proxyEmailImages(html, emailId) {
    if (!html || !emailId) return html
    const document = new DOMParser().parseFromString(String(html), 'text/html')
    document.querySelectorAll('img').forEach(image => {
        if (!hasZeroWidth(image)) return

        const picture = image.parentElement?.localName === 'picture' ? image.parentElement : null
        const hasExternalSource = hasExternalImageSource(image)
            || (picture && Array.from(picture.querySelectorAll('source')).some(hasExternalImageSource))
        if (hasExternalSource) (picture || image).remove()
    })

    document.querySelectorAll(IMAGE_TAGS).forEach(element => {
        for (const attribute of IMAGE_URL_ATTRIBUTES) {
            if (element.hasAttribute(attribute)) {
                element.setAttribute(attribute, emailProxyUrl(element.getAttribute(attribute), emailId))
            }
        }
        if (element.hasAttribute('srcset')) {
            element.setAttribute('srcset', rewriteEmailImageSrcset(element.getAttribute('srcset'), emailId))
        }
    })
    document.querySelectorAll('[background]').forEach(element => {
        element.setAttribute('background', emailProxyUrl(element.getAttribute('background'), emailId))
    })
    document.querySelectorAll('[style]').forEach(element => {
        element.setAttribute('style', rewriteEmailImageCss(element.getAttribute('style'), emailId))
    })
    document.querySelectorAll('style').forEach(element => {
        element.textContent = rewriteEmailImageCss(element.textContent, emailId)
    })
    return document.documentElement.outerHTML
}
