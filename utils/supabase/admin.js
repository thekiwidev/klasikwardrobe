import { createClient } from '@supabase/supabase-js'

function cleanEnvValue(value, invalidSubstrings = []) {
  const trimmed = value?.trim() || ''
  if (!trimmed) return ''
  if (invalidSubstrings.some((part) => trimmed.includes(part))) return ''
  return trimmed
}

export const createAdminClient = () => {
  const url = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL, ['your-project'])
  const key = cleanEnvValue(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ['your_supabase_anon_key', 'your_supabase_service_role_key']
  )
  if (!url || !key) {
    return null
  }
  return createClient(url, key)
}
