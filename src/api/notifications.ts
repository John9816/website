import { request } from './client'
import type { PageView } from '../types'

export interface NotificationItem {
  id: number
  type: string
  title: string
  content: string | null
  link: string | null
  read: boolean
  createdAt: string
}

export const listNotifications = (query: { unreadOnly?: boolean; page?: number; size?: number } = {}) =>
  request<PageView<NotificationItem>>('/api/user/notifications', { auth: true, query })

export const getUnreadCount = () =>
  request<{ count: number }>('/api/user/notifications/unread-count', { auth: true })

export const markNotificationRead = (id: number) =>
  request<void>(`/api/user/notifications/${id}/read`, { method: 'POST', auth: true })

export const markAllNotificationsRead = () =>
  request<{ updated: number }>('/api/user/notifications/read-all', { method: 'POST', auth: true })
