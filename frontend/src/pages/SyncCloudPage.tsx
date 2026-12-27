import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  ExternalLink,
  Languages,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { api, IS_STATIC_MODE } from '../api';
import { useApp } from '../context/AppContext';
import { exportVisitorBackup, importVisitorBackup } from '../staticApi';
import type { DriveStatus, SetSummary, SyncTaskStatus } from '../types';
import { formatShortDate } from '../utils/format';

export const SyncCloudPage: React.FC = () => {
  const { health, reloadHealth, reloadDecks, notify } = useApp();
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [drive, setDrive] = useState<DriveStatus | null>(null);
  const [activeTask, setActiveTask] = useState<SyncTaskStatus | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = async () => {
    try {
      const [sRes, dRes, tRes] = await Promise.all([
        api.listSets(),
        api.driveStatus(),
        api.listTasks(),
      ]);
      setSets(sRes.sets);
      setDrive(dRes);
      const running = tRes.tasks.find((t) => t.status === 'running') || tRes.tasks[0] || null;
      setActiveTask(running);
    } catch (e) {
      notify(`讀取狀態失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (IS_STATIC_MODE || !activeTask || activeTask.status !== 'running') return;
    const timer = window.setInterval(async () => {
      try {
        const t = await api.getTask(activeTask.task_id);
        setActiveTask(t);
        if (t.status !== 'running') {
          window.clearInterval(timer);
          await reloadHealth();
          await loadAll();
          notify(
            t.status === 'completed' ? t.message || '任務完成' : `任務失敗：${t.error || t.message}`
          );
        }
      } catch {
        window.clearInterval(timer);
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [activeTask?.task_id, activeTask?.status]);

  const startTask = async (fn: () => Promise<{ task_id: string }>, label: string) => {
    try {
      const { task_id } = await fn();
      const t = await api.getTask(task_id);
      setActiveTask(t);
      notify(`已啟動：${label}`);
    } catch (e) {
      notify(`啟動失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleDrive = async (action: 'push' | 'pull') => {
    setDriveBusy(true);
    try {
      if (action === 'push') {
        await api.drivePush();
        notify('已成功備份至 Google Drive（私人資料夾 HOCG-BottleNeko）');
      } else {
        await api.drivePull();
        notify('已從 Google Drive 還原最新資料');
        await reloadHealth();
      }
      await loadAll();
    } catch (e) {
      notify(`雲端同步失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleExportBackup = () => {
    const json = exportVisitorBackup();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hocg-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('已下載個人牌組與翻譯備份檔');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importVisitorBackup(text);
      await reloadDecks();
      await reloadHealth();
      notify(`已還原 ${res.decks} 組牌組與 ${res.translations} 筆個人翻譯`);
    } catch (err) {
      notify(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const latestPriceDate = sets
    .map((s) => s.price_updated_at || '')
    .filter(Boolean)
    .sort()
    .pop();

  const pricedSetsCount = sets.filter((s) => Boolean(s.price_updated_at)).length;

  const pct =
    activeTask && activeTask.total > 0
      ? Math.min(100, Math.round((activeTask.current / activeTask.total) * 100))
      : 0;

  return (
    <div className="p-4 md:p-7 space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-white">
          {IS_STATIC_MODE ? '資料更新狀態' : '同步與 Google Drive 雲端'}
        </h1>
        <p className="text-xs text-bn-muted mt-0.5">
          資料來源：遊々亭 (yuyu-tei.jp/top/hocg) 與 HOCG 官方卡表
          {IS_STATIC_MODE
            ? ' • 由 GitHub Actions 每日自動更新'
            : ' • 雲端僅同步資料庫與牌組，API Key 絕不上傳'}
        </p>
      </div>

      {IS_STATIC_MODE ? (
        <>
          {/* Public Auto-Update Banner */}
          <div className="rounded-2xl bg-bn-surface border border-bn-mint/35 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-bn-mint/15 border border-bn-mint/40 flex items-center justify-center text-bn-mint">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-white">每日自動更新排程（24/7 公開網站）</div>
                  <div className="text-xs text-bn-muted mt-0.5">
                    每天台灣／香港時間 <span className="text-bn-mint font-mono font-bold">10:00</span>{' '}
                    (UTC 02:00) 自動抓取官方新彈、大賽上位卡組、環境 T 表、限卡表與遊々亭價格。
                  </div>
                </div>
              </div>
              <a
                href="https://github.com/pidpid3/hocg-bottleneko/actions"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-bn-rail border border-bn-border text-xs text-sky-300 hover:border-sky-400"
              >
                查看更新紀錄
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-bn-border/60 text-xs">
              <div className="rounded-xl bg-bn-rail p-3 border border-bn-border/70">
                <div className="text-bn-muted">已收錄系列</div>
                <div className="text-lg font-extrabold font-mono text-white mt-0.5">
                  {health ? `${health.sets_synced}/${health.sets_total}` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-bn-rail p-3 border border-bn-border/70">
                <div className="text-bn-muted">已更新價格系列</div>
                <div className="text-lg font-extrabold font-mono text-amber-300 mt-0.5">
                  {pricedSetsCount}/{sets.length || '—'}
                </div>
              </div>
              <div className="rounded-xl bg-bn-rail p-3 border border-bn-border/70">
                <div className="text-bn-muted">唯一卡號 / 譯文</div>
                <div className="text-lg font-extrabold font-mono text-bn-mint mt-0.5">
                  {health ? `${health.unique_cards} / ${health.translated_cards}` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-bn-rail p-3 border border-bn-border/70">
                <div className="text-bn-muted">最新查價日期</div>
                <div className="text-lg font-extrabold font-mono text-white mt-0.5">
                  {formatShortDate(latestPriceDate)}
                </div>
              </div>
            </div>
          </div>

          {/* Visitor Local Backup */}
          <div className="rounded-2xl bg-bn-surface border border-bn-border p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold text-white">個人資料備份（僅儲存在您的瀏覽器）</div>
              <div className="text-xs text-bn-muted mt-0.5">
                每位訪客的牌組、手動翻譯微調與匯率設定完全獨立，可隨時匯出 JSON 換裝置還原。
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleExportBackup}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-bn-mint text-bn-rail font-bold text-xs hover:bg-bn-mintDark"
              >
                <Download className="w-4 h-4" />
                匯出個人備份
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-bn-surface2 border border-bn-border text-white font-semibold text-xs hover:border-bn-mint"
              >
                <Upload className="w-4 h-4" />
                匯入個人備份
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportBackup}
                className="hidden"
              />
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Google Drive Card */}
          <div className="rounded-2xl bg-bn-surface border border-bn-border p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-bn-mint/15 border border-bn-mint/40 flex items-center justify-center text-bn-mint">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-white flex items-center gap-2">
                    Google Drive 私人備份
                    <span className="text-[11px] px-2 py-0.5 rounded bg-bn-rail border border-bn-border text-bn-muted font-mono">
                      {drive?.folder_name || 'HOCG-BottleNeko'}
                    </span>
                  </div>
                  <div className="text-xs text-bn-muted mt-0.5">
                    上次上傳：{formatShortDate(drive?.last_push_at)} • 上次還原：
                    {formatShortDate(drive?.last_pull_at)} • 已同步檔案：
                    {drive?.synced_files.length || 0} 個
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {drive?.folder_url && (
                  <a
                    href={drive.folder_url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-bn-rail border border-bn-border text-xs text-sky-300 hover:border-sky-400"
                  >
                    開啟雲端資料夾
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  onClick={() => handleDrive('push')}
                  disabled={driveBusy}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-bn-mint text-bn-rail font-bold text-xs hover:bg-bn-mintDark disabled:opacity-50"
                >
                  <CloudUpload className="w-4 h-4" />
                  上傳至雲端
                </button>
                <button
                  onClick={() => handleDrive('pull')}
                  disabled={driveBusy}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-bn-surface2 border border-bn-border text-white font-semibold text-xs hover:border-bn-mint disabled:opacity-50"
                >
                  <CloudDownload className="w-4 h-4" />
                  從雲端還原
                </button>
              </div>
            </div>
          </div>

          {/* Bulk Sync Actions */}
          <div className="rounded-2xl bg-bn-surface border border-bn-border p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-white">遊々亭批次同步與翻譯</div>
                {health && (
                  <div className="text-xs text-bn-muted mt-0.5 font-mono">
                    系列 {health.sets_synced}/{health.sets_total} • 唯一卡號 {health.unique_cards} 張 • 已翻譯{' '}
                    {health.translated_cards} 張（手動校對 {health.manual_translations}）
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => startTask(() => api.syncAll('prices_only', false), '快速更新全彈價格')}
                  disabled={activeTask?.status === 'running'}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold hover:bg-amber-500/30 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  快速更新全彈價格
                </button>
                <button
                  onClick={() => startTask(() => api.syncAll('full', true), '完整同步全部系列')}
                  disabled={activeTask?.status === 'running'}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-bn-mint/20 border border-bn-mint/40 text-bn-mint text-xs font-bold hover:bg-bn-mint/30 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  完整同步全部系列
                </button>
                <button
                  onClick={() => startTask(() => api.syncMeta(), '更新大賽・T表・限卡表')}
                  disabled={activeTask?.status === 'running'}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-500/20 border border-violet-400/40 text-violet-300 text-xs font-bold hover:bg-violet-500/30 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  更新大賽與限卡表
                </button>
                <button
                  onClick={() => startTask(() => api.translateMissing(false), '補翻未翻譯卡片')}
                  disabled={activeTask?.status === 'running'}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-300 text-xs font-bold hover:bg-sky-500/30 disabled:opacity-50"
                >
                  <Languages className="w-3.5 h-3.5" />
                  補翻未翻譯卡片
                </button>
              </div>
            </div>

            {activeTask && (
              <div className="rounded-xl bg-bn-rail border border-bn-border p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {activeTask.status === 'running'
                      ? '⏳ '
                      : activeTask.status === 'completed'
                      ? '✅ '
                      : '❌ '}
                    {activeTask.message}
                  </span>
                  <span className="font-mono text-bn-mint">
                    {activeTask.current}/{activeTask.total} ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-bn-surface2 overflow-hidden">
                  <div
                    className="h-full bg-bn-mint transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {activeTask.logs.length > 0 && (
                  <div className="max-h-28 overflow-y-auto text-[11px] font-mono text-bn-muted space-y-0.5 pt-1">
                    {activeTask.logs.slice(-8).map((ln, i) => (
                      <div key={i}>{ln}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Per-Set Table */}
      <div className="rounded-2xl border border-bn-border bg-bn-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-bn-rail text-bn-muted border-b border-bn-border">
                <th className="py-2.5 px-4">代碼</th>
                <th className="py-2.5 px-3">系列名稱</th>
                <th className="py-2.5 px-3 text-center">卡數 (種 / 版本)</th>
                <th className="py-2.5 px-3 text-center">價格更新</th>
                {!IS_STATIC_MODE && <th className="py-2.5 px-4 text-right">操作</th>}
              </tr>
            </thead>
            <tbody>
              {sets.map((s) => (
                <tr key={s.slug} className="border-b border-bn-border/60 hover:bg-bn-surface2/50">
                  <td className="py-2 px-4 font-mono font-bold text-bn-mint">{s.code}</td>
                  <td className="py-2 px-3">
                    <div className="text-white font-medium">{s.title_zh || s.title_jp}</div>
                    {s.title_zh && s.title_zh !== s.title_jp && (
                      <div className="text-[10px] text-bn-muted">{s.title_jp}</div>
                    )}
                  </td>
                  <td className="py-2 px-3 text-center font-mono text-bn-muted">
                    {s.synced ? `${s.unique_card_count} / ${s.card_count}` : '—'}
                  </td>
                  <td className="py-2 px-3 text-center font-mono text-bn-muted">
                    {formatShortDate(s.price_updated_at)}
                  </td>
                  {!IS_STATIC_MODE && (
                    <td className="py-2 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        onClick={() =>
                          startTask(
                            () => api.syncSet(s.slug, 'prices_only', false),
                            `更新 ${s.code} 價格`
                          )
                        }
                        disabled={activeTask?.status === 'running'}
                        className="px-2.5 py-1 rounded-lg bg-bn-rail border border-bn-border hover:border-amber-400 text-amber-300 disabled:opacity-40"
                      >
                        更新價格
                      </button>
                      <button
                        onClick={() =>
                          startTask(
                            () => api.syncSet(s.slug, 'full', true),
                            `完整同步 ${s.code}`
                          )
                        }
                        disabled={activeTask?.status === 'running'}
                        className="px-2.5 py-1 rounded-lg bg-bn-rail border border-bn-border hover:border-bn-mint text-bn-mint disabled:opacity-40"
                      >
                        完整同步
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
