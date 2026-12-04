import type { GameType } from '../../shared/types';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function formatNumber(value: number): string {
  return toPersianDigits(Math.round(value).toLocaleString('en-US'));
}

export function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return toPersianDigits(
    `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  );
}

export function formatPersianDate(dateInput: string): string {
  try {
    const normalized = dateInput.includes('T')
      ? new Date(dateInput)
      : new Date(`${dateInput}T12:00:00Z`);
    if (Number.isNaN(normalized.getTime())) return toPersianDigits(dateInput);
    return new Intl.DateTimeFormat('fa-IR', {
      month: 'short',
      day: 'numeric',
    }).format(normalized);
  } catch {
    return toPersianDigits(dateInput);
  }
}

export function formatPersianWeekday(dateInput: string): string {
  try {
    const normalized = new Date(`${dateInput}T12:00:00Z`);
    return new Intl.DateTimeFormat('fa-IR', { weekday: 'short' }).format(normalized);
  } catch {
    return '';
  }
}

export interface GameMetaInfo {
  id: GameType;
  title: string;
  subtitle: string;
  domain: string;
  description: string;
  gradient: string;
  badgeColor: string;
}

export const GAME_META: Record<GameType, GameMetaInfo> = {
  memory_matrix: {
    id: 'memory_matrix',
    title: 'ماتریس حافظه فضایی',
    subtitle: 'بازسازی الگوهای نوری شبکه',
    domain: 'حافظه تصویری-فضایی',
    description:
      'خانه‌های روشن‌شده را به خاطر بسپارید و پس از پنهان شدن، دقیقاً همان الگو را بازسازی کنید.',
    gradient: 'from-indigo-600 to-violet-600',
    badgeColor: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
  },
  color_stroop: {
    id: 'color_stroop',
    title: 'استروپ رنگی هوشمند',
    subtitle: 'مهار تداخل و تمرکز انتخابی',
    domain: 'تمرکز و کنترل شناختی',
    description:
      'بر اساس قانون لحظه‌ای، رنگ جوهر یا معنای کلمه را با حداکثر سرعت و بدون خطا تشخیص دهید.',
    gradient: 'from-rose-600 to-amber-500',
    badgeColor: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
  },
  speed_math: {
    id: 'speed_math',
    title: 'محاسبات برق‌آسا',
    subtitle: 'چابکی عددی و حل معادله ذهنی',
    domain: 'محاسبات و سرعت ذهن',
    description:
      'در ۶۰ ثانیه بیشترین تعداد معادلات ریاضی و مجهول‌یابی را با حفظ زنجیره پاسخ صحیح حل کنید.',
    gradient: 'from-emerald-600 to-teal-500',
    badgeColor: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
  },
  n_back: {
    id: 'n_back',
    title: 'حافظه کاری N-Back',
    subtitle: 'استاندارد علمی تقویت هوش سیال',
    domain: 'حافظه کاری پویا',
    description:
      'جریان متوالی نمادها را دنبال کنید و تشخیص دهید آیا نماد فعلی با N گام قبل یکسان بوده است یا خیر.',
    gradient: 'from-cyan-600 to-blue-600',
    badgeColor: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/30',
  },
  schulte_table: {
    id: 'schulte_table',
    title: 'جدول شولته ۲۵تایی',
    subtitle: 'گسترش دید پیرامونی و سرعت ادراک',
    domain: 'تندخوانی و سرعت دید',
    description:
      'با نگه داشتن نگاه در مرکز جدول ۵×۵، اعداد ۱ تا ۲۵ را به ترتیب در کوتاه‌ترین زمان پیدا کنید.',
    gradient: 'from-amber-500 to-orange-600',
    badgeColor: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
  },
  sequence_recall: {
    id: 'sequence_recall',
    title: 'توالی نور و صدا (سایمون)',
    subtitle: 'حافظه ترتیبی و الگوی شنیداری-دیداری',
    domain: 'حافظه ترتیبی و شنیداری',
    description:
      'دنباله روشن شدن پدهای رنگی و نت‌های صوتی را به خاطر بسپارید و دقیقاً با همان ترتیب زمانی تکرار کنید.',
    gradient: 'from-fuchsia-600 to-pink-600',
    badgeColor: 'text-fuchsia-400 bg-fuchsia-500/15 border-fuchsia-500/30',
  },
};

export const DAILY_INSIGHTS = [
  {
    quote:
      'مغز انسان مانند عضله‌ای زنده است؛ هر بار که مرزی از تمرکز و یادگیری را جابه‌جا می‌کنید، مدارهای عصبی تازه‌ای ساخته می‌شوند.',
    source: 'اصل نوروپلاستیسیته شناختی',
  },
  {
    quote:
      'کیفیت زندگی و دستاوردهای شما، مستقیماً به کیفیت توجه و تمرکزی وابسته است که هر روز خرج می‌کنید.',
    source: 'فلسفه کار عمیق',
  },
  {
    quote:
      'موفقیت محصول تصمیم‌های ناگهانی نیست، بلکه نتیجه تجمعی عادت‌های کوچک ۱ درصدی در هر روز است.',
    source: 'قانون رشد مرکب ذهنی',
  },
];
