import type { Metadata } from 'next'
import { Montserrat } from 'next/font/google'
import { getSite } from '@/lib/site'
import './globals.css'

const mont = Montserrat({
  subsets: ['latin'],
  weight: ['400', '700', '900'],
  variable: '--font-mont',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Recently Played',
  description: 'A music page of your own, fed by the stylo app.',
}

// Settings come from the environment and the store at request time, so
// nothing here can be baked in at build.
export const dynamic = 'force-dynamic'

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const site = await getSite()
  const accent = { '--accent': site.accent, '--accent-rgb': site.accentRgb } as React.CSSProperties

  return (
    <html lang="en" className={mont.variable} style={accent}>
      <body className="font-mont antialiased">{children}</body>
    </html>
  )
}
