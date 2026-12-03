import React, { useState } from 'react';
import { Trophy, Crown, Medal, UserCog, Check } from 'lucide-react';
import type { LeaderboardEntry, UserProfile } from '../../shared/types';
import { formatNumber, toPersianDigits } from '../utils/format';
import { apiRequest } from '../api/client';

interface LeaderboardViewProps {
  leaderboard: LeaderboardEntry[];
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  darkMode: boolean;
}

const AVATAR_COLORS = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
];

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  leaderboard,
  currentUser,
  onUserUpdated,
  darkMode,
}) => {
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [avatarColor, setAvatarColor] = useState(currentUser.avatarColor);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(
    currentUser.dailyGoalMinutes
  );
  const [savedToast, setSavedToast] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          displayName,
          avatarColor,
          dailyGoalMinutes,
        }),
      });
      onUserUpdated(res.user);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 3000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black flex items-center gap-2.5">
          <Trophy className="w-7 h-7 text-amber-400" />
          <span>تالار افتخارات و تنظیمات پروفایل</span>
        </h2>
        <p
          className={`text-xs md:text-sm mt-1 ${
            darkMode ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          مقایسه امتیاز کل (XP) و مجموع بهترین رکوردها با سایر اعضای پلتفرم ذهن برتر
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Leaderboard Table */}
        <div
          className={`lg:col-span-8 rounded-3xl p-6 border space-y-3 ${
            darkMode
              ? 'bg-slate-900/85 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          {leaderboard.map((entry, idx) => {
            const rank = idx + 1;
            const isMe = entry.userId === currentUser.id;
            return (
              <div
                key={entry.userId}
                className={`p-4 rounded-2xl border flex items-center justify-between gap-4 transition-all ${
                  isMe
                    ? 'bg-indigo-600/15 border-indigo-500/50'
                    : darkMode
                    ? 'bg-slate-950/60 border-slate-800/80'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-8 text-center font-black text-base shrink-0">
                    {rank === 1 ? (
                      <Crown className="w-6 h-6 text-amber-400 mx-auto" />
                    ) : rank === 2 ? (
                      <Medal className="w-5 h-5 text-slate-300 mx-auto" />
                    ) : rank === 3 ? (
                      <Medal className="w-5 h-5 text-amber-600 mx-auto" />
                    ) : (
                      <span className="text-slate-400">
                        {toPersianDigits(rank)}
                      </span>
                    )}
                  </div>

                  <div
                    style={{ backgroundColor: entry.avatarColor }}
                    className="w-10 h-10 rounded-2xl text-white font-black flex items-center justify-center text-sm shrink-0"
                  >
                    {entry.displayName.slice(0, 1)}
                  </div>

                  <div className="min-w-0">
                    <div className="font-extrabold text-sm flex items-center gap-2 truncate">
                      <span>{entry.displayName}</span>
                      {isMe && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500 text-white">
                          شما
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      سطح {toPersianDigits(entry.level)} • {entry.rankTitle}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-6 shrink-0 text-left">
                  <div className="hidden sm:block">
                    <div className="text-xs font-bold text-emerald-400">
                      {formatNumber(entry.bestTotalScore)}
                    </div>
                    <div className="text-[10px] text-slate-500">مجموع رکوردها</div>
                  </div>
                  <div>
                    <div className="text-base font-black text-amber-400">
                      {formatNumber(entry.xp)} XP
                    </div>
                    <div className="text-[10px] text-slate-500">امتیاز کل</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Profile Settings */}
        <form
          onSubmit={handleSaveProfile}
          className={`lg:col-span-4 rounded-3xl p-6 border space-y-4 self-start ${
            darkMode
              ? 'bg-slate-900/85 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <h3 className="text-base font-extrabold flex items-center gap-2">
            <UserCog className="w-5 h-5 text-indigo-400" />
            <span>تنظیمات شخصی پروفایل</span>
          </h3>

          <div>
            <label className="block text-xs font-bold mb-1.5">نام نمایشی</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1.5">
              هدف تمرکز روزانه ({toPersianDigits(dailyGoalMinutes)} دقیقه)
            </label>
            <input
              type="range"
              min={15}
              max={180}
              step={15}
              value={dailyGoalMinutes}
              onChange={(e) => setDailyGoalMinutes(Number(e.target.value))}
              className="w-full accent-indigo-500 cursor-pointer"
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1.5">رنگ نشان کاربری</label>
            <div className="flex items-center gap-2.5">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAvatarColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                    avatarColor === c ? 'scale-115 ring-2 ring-white' : 'opacity-70'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {savedToast ? (
              <>
                <Check className="w-4 h-4" />
                <span>تغییرات ذخیره شد</span>
              </>
            ) : (
              <span>ذخیره تنظیمات پروفایل</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
