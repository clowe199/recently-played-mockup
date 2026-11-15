import { redirect } from 'next/navigation'
import { isDemo } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// A fresh deploy opens on setup, because that is the only thing to do with
// it. Once stylo is connected the address is simply the music page.
export default async function Home() {
  redirect((await isDemo()) ? '/setup' : '/music')
}
