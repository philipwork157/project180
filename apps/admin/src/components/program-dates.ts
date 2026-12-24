import { personProgressQuery } from '@project180/client'
import type { useQueryClient } from '@tanstack/react-query'

export const firstNameOf = (name: string) => name.split(' ')[0] ?? name

export function invalidatePerson(queryClient: ReturnType<typeof useQueryClient>, userId: number) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: personProgressQuery(userId).queryKey }),
    queryClient.invalidateQueries({ queryKey: ['enrollments'] }),
  ])
}

export function shortDate(iso: string) {
  return new Intl.DateTimeFormat('en-ZA', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`))
}

export function formatHours(minutes: number) {
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export function relativeDay(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short' }).format(new Date(iso))
}
