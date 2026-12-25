/** The calendar for the window: what is known, asking, a search, reminders, and notifications of Windows. */
import type { IpcMain, Notification as NotificationType } from 'electron'
import type { CalendarSnapshot, CalendarWish } from '../../shared/calendar/api'
import { isIssuePage } from '../../shared/calendar/issue-pages'
import { isUpdatesPage } from '../../shared/calendar/mangaupdates'
import { PAGES } from '../../shared/calendar/pages'
import { isDay } from '../../shared/calendar/days'
import { readReminder } from '../../shared/calendar/reminders'
import { isShopPage, SHOP } from '../../shared/calendar/shop'
import { readKnownWork } from '../../shared/calendar/work'
import { isWorkPage } from '../../shared/calendar/work-pages'
import type { CalendarService } from './service'
import type { ReminderStore } from './reminder-store'

interface Parts {
  service: CalendarService
  reminders: ReminderStore
  /** Hand something to the window, when there is one. */
  send: (channel: string, news: unknown) => void
  Notification: typeof NotificationType
  /** Bring the window to the front. */
  focus: () => void
  openPage: (url: string) => void
}

const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, 600) : [])
const text = (value: unknown, most: number): string => (typeof value === 'string' ? value.slice(0, most) : '')
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
/** Only pages a day is known from. */
const mayOpen = (url: string): boolean => isUpdatesPage(url) || url === SHOP.url || isShopPage(url) || isWorkPage(url) || isIssuePage(url) || Object.values(PAGES).some((page) => page.url === url)

export function registerCalendar(ipcMain: IpcMain, { service, reminders, send, Notification, focus, openPage }: Parts): void {
  ipcMain.handle('calendar:get', (_event, own: unknown): CalendarSnapshot => service.snapshot(numbers(own)))
  ipcMain.handle('calendar:look', (_event, raw: unknown) => {
    const said = isObject(raw) ? raw : {}
    const wish: CalendarWish = {
      works: numbers(said.works), famous: said.famous === true, ...(said.byHand === true ? { byHand: true } : {}), bells: reminders.list().map(({ id }) => id),
      known: (Array.isArray(said.known) ? said.known : []).slice(0, 600).flatMap((work) => readKnownWork(work) ?? [])
    }
    // What comes is told as it comes; the window does not wait.
    void service.look(wish).catch((error) => console.error('The calendar could not be asked for', error))
  })
  ipcMain.handle('calendar:known', () => service.known())
  ipcMain.handle('calendar:find', (_event, words: unknown) => service.find(text(words, 200)))
  ipcMain.on('calendar:open-page', (_event, url: unknown) => { if (typeof url === 'string' && mayOpen(url)) openPage(url) })

  ipcMain.handle('calendar:reminders', () => reminders.list())
  ipcMain.handle('calendar:remind', (_event, work: unknown, on: unknown) => {
    if (!isObject(work) || !Number.isSafeInteger(work.id)) return reminders.list()
    const list = reminders.set({ id: work.id as number, title: text(work.title, 300), cover: text(work.cover, 1000) || null, ...(work.site ? { site: text(work.site, 2000) } : {}), last: isDay(work.last) ? work.last : null }, on === true)
    send('calendar:reminders-changed', list)
    return list
  })
  ipcMain.handle('calendar:keep-reminders', (_event, changed: unknown) => {
    const list = (Array.isArray(changed) ? changed : []).flatMap((one) => readReminder(one) ?? [])
    if (list.length) send('calendar:reminders-changed', reminders.keep(list))
  })

  /** Held on to until they are gone: one that is swept away no longer answers a press. */
  const shown = new Set<NotificationType>()
  ipcMain.on('calendar:tell', (_event, news: unknown) => {
    if (!isObject(news) || !Notification.isSupported()) return
    const note = new Notification({ title: text(news.title, 120), body: text(news.text, 300) })
    const ids = numbers(news.ids)
    const gone = (): void => { shown.delete(note) }
    note.on('click', () => { gone(); focus(); send('calendar:reminder-opened', ids) })
    note.on('close', gone)
    note.on('failed', gone)
    if (shown.size > 20) shown.clear()
    shown.add(note)
    note.show()
  })
}
