'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }

/**
 * Re-asks the server every few seconds whether stylo has connected, so the
 * page turns to "Connected" by itself while you are looking at your phone.
 */
export function WaitForConnection() {
  const router = useRouter()
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 4000)
    return () => clearInterval(id)
  }, [router])

  return (
    <p className="flex items-center gap-2 text-[11px] text-white/40" style={MONO}>
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
      Waiting for stylo. This page updates when it connects.
    </p>
  )
}

/** One labelled value with a copy button, for entering the details by hand. */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be refused; the value is on screen to select.
    }
  }

  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.2em] text-white/40 mb-1.5" style={MONO}>{label}</p>
      <div className="flex items-stretch gap-2">
        <code
          className="flex-1 min-w-0 break-all rounded-lg bg-black/40 border border-white/[0.08] px-3 py-2 text-[12px] text-white/85 select-all"
          style={MONO}
        >
          {value}
        </code>
        <button
          type="button"
          onClick={copy}
          className="shrink-0 rounded-lg border border-white/[0.12] px-3 text-[11px] text-white/70 hover:border-white/25 hover:text-white transition-colors"
          style={MONO}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}
