import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_KIND_LABELS,
  accountKind,
  canUseAdmin,
  isBusinessAdmin,
  isCoach,
  isMember,
  isOnOwn,
  isPlatformAdmin,
  isStaff,
  ROLE_LABELS,
  ROLES,
  roleFrom,
  STAFF_ROLES,
} from './enums'

describe('roles', () => {
  it('has four stored roles, two of them staff', () => {
    expect(ROLES).toEqual(['platform_admin', 'business_admin', 'coach', 'member'])
    expect(STAFF_ROLES.every((r) => isStaff(r))).toBe(true)
    expect(isStaff('member')).toBe(false)
    expect(isStaff('platform_admin')).toBe(false)
    expect(Object.keys(ROLE_LABELS).sort()).toEqual([...ROLES].sort())
  })

  it('lets staff and the platform admin into the dashboard, never members', () => {
    expect(canUseAdmin('business_admin')).toBe(true)
    expect(canUseAdmin('coach')).toBe(true)
    expect(canUseAdmin('platform_admin')).toBe(true)
    expect(canUseAdmin('member')).toBe(false)
    expect(isBusinessAdmin('coach')).toBe(false)
    expect(isCoach('coach')).toBe(true)
    expect(isMember('member')).toBe(true)
    expect(isPlatformAdmin('business_admin')).toBe(false)
  })

  it('reads the old role names from sign-ins made before the rename', () => {
    expect(roleFrom('owner')).toBe('business_admin')
    expect(roleFrom('admin')).toBe('coach')
    expect(roleFrom('platform')).toBe('platform_admin')
    expect(roleFrom('coach')).toBe('coach')
    expect(roleFrom('nonsense')).toBe('member')
    expect(roleFrom(undefined)).toBe('member')
  })

  it('tells a coach’s client from a user on their own by the coach link', () => {
    expect(accountKind({ role: 'member', coachId: 7 })).toBe('client')
    expect(accountKind({ role: 'member', coachId: null })).toBe('user')
    expect(accountKind({ role: 'coach', coachId: null })).toBe('coach')
    expect(accountKind({ role: 'business_admin', coachId: null })).toBe('business_admin')
    expect(accountKind({ role: 'platform_admin', coachId: null })).toBe('platform_admin')
    expect(isOnOwn({ role: 'member', coachId: null })).toBe(true)
    expect(isOnOwn({ role: 'member', coachId: 7 })).toBe(false)
    // Staff without a coach are not "on their own": they run or work in a business.
    expect(isOnOwn({ role: 'coach', coachId: null })).toBe(false)
    expect(ACCOUNT_KIND_LABELS.user).toBe('User')
  })
})
