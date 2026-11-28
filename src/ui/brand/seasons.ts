// Days when the logo's surprises dress up. Lunar holidays have no simple rule,
// so their dates are listed; extend the lists when they run out.

export type SeasonId = 'tet' | 'midAutumn' | 'halloween' | 'christmas' | 'newYear' | 'birthday'

export type Season = {
  id: SeasonId
  // What the confetti burst is made of.
  confetti: 'blossoms' | 'snow' | 'colors'
  colors: string[]
  emoji: string[]
}

// Mùng 1 Tết (Vietnamese Lunar New Year).
const TET = ['2026-02-17', '2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03', '2031-01-23', '2032-02-11', '2033-01-31', '2034-02-19', '2035-02-08']
// Rằm tháng Tám (Mid-Autumn Festival).
const MID_AUTUMN = ['2026-09-25', '2027-09-15', '2028-10-03', '2029-09-22', '2030-09-12', '2031-10-01', '2032-09-19', '2033-09-08', '2034-09-27', '2035-09-16']

// The author's birthday, celebrated over a few days of one month, or null to leave it out.
export const BIRTHDAY: { month: number; from: number; to: number } | null = { month: 11, from: 13, to: 15 }

const SEASONS: Record<SeasonId, Season> = {
  tet: { id: 'tet', confetti: 'blossoms', colors: ['#f5c518', '#f7d54a', '#f4a6c0', '#f28fb0'], emoji: ['🧧', '🌸', '🌼', '🏮', '🍊', '🎆'] },
  midAutumn: { id: 'midAutumn', confetti: 'colors', colors: ['#e8483b', '#f39c3d', '#f5c518', '#fbe3a1'], emoji: ['🏮', '🥮', '🌕', '🐇', '⭐'] },
  halloween: { id: 'halloween', confetti: 'colors', colors: ['#f28c28', '#8e5cc4', '#3b3b3b', '#f5c518'], emoji: ['🎃', '🦇', '👻', '🕸️', '🍬'] },
  christmas: { id: 'christmas', confetti: 'snow', colors: ['#ffffff', '#e8f1fb', '#d7e6f7'], emoji: ['❄️', '🎄', '🎁', '⛄', '✨', '🦌'] },
  newYear: { id: 'newYear', confetti: 'colors', colors: ['#f5c518', '#e8e8e8', '#c9a227', '#ffffff'], emoji: ['🎆', '🎇', '🥂', '✨', '🎉'] },
  birthday: { id: 'birthday', confetti: 'colors', colors: ['#f4a6c0', '#b8cbdf', '#f5c518', '#bdd5b4', '#cbbedd'], emoji: ['🎂', '🎈', '🎁', '🎉', '🥳'] },
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const DAY = 86_400_000

// Whole days from `day` (yyyy-mm-dd) to `date`, in local time.
function daysSince(day: string, date: Date): number {
  const [y, m, d] = day.split('-').map(Number)
  const start = new Date(y, m - 1, d).getTime()
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  return Math.round((today - start) / DAY)
}

const near = (days: string[], date: Date, before: number, after: number) =>
  days.some((day) => {
    const n = daysSince(day, date)
    return n >= -before && n <= after
  })

let override: Date | null = null
// For trying the seasons out without changing the clock.
export function setSeasonDate(date: Date | null): void {
  override = date
}
export const today = () => override ?? new Date()

export function seasonOn(date: Date = today()): Season | null {
  const m = date.getMonth() + 1
  const d = date.getDate()
  if (BIRTHDAY && BIRTHDAY.month === m && d >= BIRTHDAY.from && d <= BIRTHDAY.to) return SEASONS.birthday
  // From the last days of the old year to mùng 7.
  if (near(TET, date, 3, 6)) return SEASONS.tet
  if (near(MID_AUTUMN, date, 3, 1)) return SEASONS.midAutumn
  if ((m === 12 && d === 31) || (m === 1 && d <= 2)) return SEASONS.newYear
  if (m === 12 && d >= 20 && d <= 26) return SEASONS.christmas
  if ((m === 10 && d >= 30) || (m === 11 && d === 1)) return SEASONS.halloween
  return null
}

// The greeting shows on the first click of each festive day.
export function firstClickToday(): boolean {
  const key = 'board.greeted'
  const day = iso(today())
  try {
    if (localStorage.getItem(key) === day) return false
    localStorage.setItem(key, day)
  } catch {
    // Without storage the greeting simply shows every time.
  }
  return true
}
