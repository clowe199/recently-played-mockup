import type { Metadata } from 'next'
import { getSite } from '@/lib/site'

export async function generateMetadata(): Promise<Metadata> {
  const { name } = await getSite()
  return {
    title: name ? `${name} · Recently Played` : 'Recently Played',
    description: name
      ? `What ${name} has been listening to.`
      : 'Recently played music and listening history.',
  }
}

export default function MusicLayout({ children }: { children: React.ReactNode }) {
  return children
}
