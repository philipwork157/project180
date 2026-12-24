// Who may see and manage whom. Owners see everyone; a coach (role admin) sees
// themselves and the clients they coach; a client sees only themselves.
// A person's programs and workouts (coachedPerson / coachedUsers): themselves, their own coach,
// and the owners of their business (clients only, not other staff). Owners see only their own business: nobody in
// another business is theirs to see or manage. The platform admin's own account belongs to no
// business, so no owner ever sees it, and they see nobody (they're not staff).
import { type Db, users } from '@project180/db'
import {
  isBusinessAdmin,
  isMember,
  isPlatformAdmin,
  isStaff,
  type Me,
  type Role,
} from '@project180/shared'
import { and, eq, or } from 'drizzle-orm'
import { notFound } from './errors'

export interface Person {
  id: number
  name: string
  timezone: string
  role: Role
  coachId: number | null
  businessId: number | null
}

export function canManage(
  me: Me,
  person: { id: number; coachId: number | null; role?: Role; businessId: number | null },
): boolean {
  if (person.id === me.id) return true
  if (isPlatformAdmin(person.role)) return false
  if (isBusinessAdmin(me.role)) return me.businessId !== null && person.businessId === me.businessId
  return isStaff(me.role) && person.coachId === me.id
}

/** SQL filter on `users` for the people `me` may see. */
export function managedUsers(me: Me) {
  // Owners see everyone in their own business (never the platform admin, who has none).
  if (isBusinessAdmin(me.role))
    return me.businessId === null ? eq(users.id, me.id) : eq(users.businessId, me.businessId)
  if (isStaff(me.role)) return or(eq(users.id, me.id), eq(users.coachId, me.id))
  return eq(users.id, me.id)
}

/**
 * The clients `me` coaches themselves: what the People list, the Overview and the Messages inbox
 * show, for owners too. An owner can still open any client directly (managedPerson); the lists
 * just stay about their own clients until there are other coaches to oversee.
 */
export function myClients(me: Me) {
  return and(eq(users.role, 'member'), eq(users.coachId, me.id))
}

/**
 * Whether `me` may see `person`'s programs, workouts and training history: themselves, a client
 * they coach, or (owners) any client in their own business, whoever coaches them. Owners don't
 * see other staff's own training.
 */
export function canCoach(
  me: Me,
  person: { id: number; coachId: number | null; businessId: number | null; role: Role },
): boolean {
  if (person.id === me.id) return true
  if (isStaff(me.role) && person.coachId === me.id) return true
  return (
    isBusinessAdmin(me.role) &&
    me.businessId !== null &&
    person.businessId === me.businessId &&
    isMember(person.role)
  )
}

/** SQL filter on `users` for the people whose programs and workouts `me` may see. */
export function coachedUsers(me: Me) {
  if (isBusinessAdmin(me.role) && me.businessId !== null)
    return or(
      eq(users.id, me.id),
      eq(users.coachId, me.id),
      and(eq(users.businessId, me.businessId), eq(users.role, 'member')),
    )
  if (isStaff(me.role)) return or(eq(users.id, me.id), eq(users.coachId, me.id))
  return eq(users.id, me.id)
}

/**
 * SQL filter on `users` for the people whose training `me` may change: themselves and the clients
 * they coach. Owners look at other coaches' clients (coachedUsers) but never change anything.
 */
export function changeableUsers(me: Me) {
  return isStaff(me.role) ? or(eq(users.id, me.id), eq(users.coachId, me.id)) : eq(users.id, me.id)
}

/** The person, if `me` may manage them; otherwise 404 (so nobody learns who else exists). */
export async function managedPerson(db: Db, me: Me, id: number): Promise<Person> {
  const person = await findPerson(db, id)
  if (!person || !canManage(me, person)) notFound('User not found')
  return person
}

/**
 * The person, if `me` may see their training, food, water, habits and body profile (canCoach);
 * otherwise 404. With `change`, only they or their own coach: owners look at other coaches'
 * clients but change nothing there (their coach does), and never see other staff's own.
 */
export async function coachedPerson(
  db: Db,
  me: Me,
  id: number,
  opts: { change?: boolean } = {},
): Promise<Person> {
  const person = await findPerson(db, id)
  const allowed = opts.change
    ? person && (person.id === me.id || (isStaff(me.role) && person.coachId === me.id))
    : person && canCoach(me, person)
  if (!person || !allowed) notFound('User not found')
  return person
}

async function findPerson(db: Db, id: number): Promise<Person | undefined> {
  const [person] = await db
    .select({
      id: users.id,
      name: users.name,
      timezone: users.timezone,
      role: users.role,
      coachId: users.coachId,
      businessId: users.businessId,
    })
    .from(users)
    .where(eq(users.id, id))
  return person
}
