'use server'

import { revalidatePath } from 'next/cache'
import { isClaimed } from '@/lib/auth'
import { cleanName, nameIsFromEnv, saveName } from '@/lib/site'

/**
 * Names the page from /setup.
 *
 * Open to whoever is looking at the setup page, the same as the key is, and
 * closed at the same moment: once stylo has connected, an anonymous visitor
 * can no longer rename someone's page. After that the name is SITE_NAME.
 */
export async function setName(formData: FormData): Promise<void> {
  if (nameIsFromEnv() || (await isClaimed())) return
  await saveName(cleanName(formData.get('name')))
  revalidatePath('/', 'layout')
}
