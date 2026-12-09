import { createBrowserClient } from '@supabase/ssr'

function cleanEnvValue(value, invalidSubstrings = []) {
  const trimmed = value?.trim() || ''
  if (!trimmed) return ''
  if (invalidSubstrings.some((part) => trimmed.includes(part))) return ''
  return trimmed
}

const SUPABASE_URL = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL, ['your-project'])
const SUPABASE_ANON_KEY = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, ['your_supabase_anon_key'])

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

export function createClient() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return null
  }
  return createBrowserClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  )
}
