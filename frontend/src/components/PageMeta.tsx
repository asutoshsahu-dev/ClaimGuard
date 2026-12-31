import { useEffect } from 'react'

const BASE_URL = (import.meta.env.VITE_PUBLIC_SITE_URL || 'https://myclaimguard.vercel.app').replace(/\/$/, '')

function setMetaTag(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

export function PageMeta({
  title,
  description,
  canonicalPath = '/',
  noIndex = false,
}: {
  title: string
  description: string
  canonicalPath?: string
  noIndex?: boolean
}) {
  useEffect(() => {
    const fullTitle = title.includes('ClaimGuard') ? title : `${title} | ClaimGuard`
    document.title = fullTitle

    const normalizedPath = canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`
    const canonicalUrl = `${BASE_URL}${normalizedPath === '/' ? '/' : normalizedPath}`

    setMetaTag('meta[name="description"]', 'name', 'description', description)
    setMetaTag('meta[name="robots"]', 'name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow')
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', fullTitle)
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', description)
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl)
    setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', fullTitle)
    setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', description)

    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'canonical')
      document.head.appendChild(link)
    }
    link.setAttribute('href', canonicalUrl)
  }, [title, description, canonicalPath, noIndex])

  return null
}
