import { getSite } from '@/lib/site'
import MusicHistoryPage from './MusicPage'

// The page itself lives in ./MusicPage.tsx. This file only fetches the
// settings that have to come from the server and hands them over.

export const dynamic = 'force-dynamic'

export default async function Page() {
  const site = await getSite()
  return <MusicHistoryPage name={site.name} homeUrl={site.homeUrl} />
}
