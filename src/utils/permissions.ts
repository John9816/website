import type { CurrentUserView } from '../types'

export type AdminPermission = 'authenticated' | 'admin' | 'systemConfig'

export function canManageSystemConfig(user?: CurrentUserView | null) {
  return isAdminUser(user) && user?.canManageSystemConfig === true
}

export function isAdminUser(user?: CurrentUserView | null) {
  return user?.role === 'ADMIN'
}

export function canAccessAdminPermission(
  user: CurrentUserView | null | undefined,
  permission: AdminPermission,
) {
  if (!user) return false
  if (permission === 'systemConfig') return canManageSystemConfig(user)
  if (permission === 'admin') return isAdminUser(user)
  return true
}

export function getAdminPermissionForPath(pathname: string): AdminPermission {
  if (pathname.startsWith('/admin/configs') || pathname.startsWith('/admin/users') || pathname.startsWith('/admin/redeem-codes')) {
    return 'systemConfig'
  }
  if (pathname.startsWith('/admin/notifications')) {
    return 'admin'
  }
  return 'authenticated'
}

export function getFirstAccessibleAdminPath(user?: CurrentUserView | null) {
  return '/admin/categories'
}
