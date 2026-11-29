import type {Post} from '../providers/types';

const timeZone = 'Europe/Rome';
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const weekdayFormat = new Intl.DateTimeFormat('en', {timeZone, weekday: 'long'});
const timeFormat = new Intl.DateTimeFormat('it-IT', {
  timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const weekdaysItalian = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

type CalendarDay = {
  key: string;
  label: string;
  date?: string;
  today?: boolean;
  posts: Post[];
};

function releaseTimestamp(post: Post) {
  const value = Date.parse(post.calendar?.releaseTime || '');
  return Number.isFinite(value) ? value : undefined;
}

export function getCalendarDays(posts: Post[], now: number): CalendarDay[] {
  const withoutDate: CalendarDay = {key: 'undetermined', label: 'Calendar undated', posts: []};
  if (!posts.some(post => post.calendar)) {
    const today = weekdayFormat.format(now);
    const days = weekdays.map((label, index) => ({
      key: label, label, today: label === today,
      posts: posts.filter(post => {
        const day = post.day?.trim().toLowerCase();
        return day === label.toLowerCase() || day === weekdaysItalian[index];
      }),
    }));
    withoutDate.posts = posts.filter(post => ['undetermined', 'indeterminato'].includes(post.day?.trim().toLowerCase() || ''));
    return [...days, withoutDate].filter(day => day.posts.length > 0);
  }

  const today = dateFormat.format(now);
  const [day, month, year] = today.split('/').map(Number);
  const days = new Map<string, CalendarDay>();
  const getDay = (time: number) => {
    const key = dateFormat.format(time);
    let entry = days.get(key);
    if (!entry) {
      entry = {key, label: weekdayFormat.format(time), date: key.slice(0, 5), today: key === today, posts: []};
      days.set(key, entry);
    }
    return entry;
  };
  for (let offset = 0; offset < 7; offset += 1) {
    getDay(Date.UTC(year, month - 1, day + offset, 12));
  }
  for (const post of posts) {
    const time = releaseTimestamp(post);
    (time === undefined ? withoutDate : getDay(time)).posts.push(post);
  }
  const sorted = [...days.values()].sort((left, right) => {
    const order = (key: string) => key.split('/').reverse().join('-');
    return order(left.key).localeCompare(order(right.key));
  });
  return withoutDate.posts.length ? [...sorted, withoutDate] : sorted;
}

export function getCalendarRelease(post: Post) {
  const time = releaseTimestamp(post);
  const calendar = post.calendar;
  const state: 'paused' | 'available' | 'late' | 'next' | undefined = calendar?.pausedUntil ? 'paused'
    : calendar?.isAired ? 'available'
    : calendar?.isLate ? 'late'
    : calendar?.isNextAiring ? 'next'
    : undefined;
  const pauseEnd = Date.parse(calendar?.pausedUntil || '');
  return {
    time: time === undefined ? undefined : timeFormat.format(time),
    state,
    pauseDate: Number.isFinite(pauseEnd) ? dateFormat.format(pauseEnd).slice(0, 5) : undefined,
  };
}
