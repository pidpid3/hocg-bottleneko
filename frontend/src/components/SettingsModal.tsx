import React, { useEffect, useState } from 'react';
import { Save, X } from 'lucide-react';
import { api, IS_STATIC_MODE } from '../api';
import { useApp } from '../context/AppContext';

export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen, settings, reloadSettings, notify } = useApp();
  const [provider, setProvider] = useState<'free' | 'gemini' | 'openai'>('free');
  const [geminiKey, setGeminiKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');
  const [currencyEnabled, setCurrencyEnabled] = useState(false);
  const [currencyCode, setCurrencyCode] = useState('TWD');
  const [currencyRate, setCurrencyRate] = useState(0.21);
  const [autoSyncDrive, setAutoSyncDrive] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settingsOpen || !settings) return;
    setProvider(settings.translation_provider);
    setGeminiKey(settings.gemini_api_key_masked || '');
    setOpenaiKey(settings.openai_api_key_masked || '');
    setCurrencyEnabled(settings.currency_enabled);
    setCurrencyCode(settings.currency_code || 'TWD');
    setCurrencyRate(settings.currency_rate || 0.21);
    setAutoSyncDrive(settings.auto_sync_drive);
  }, [settingsOpen, settings]);

  if (!settingsOpen) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.updateSettings({
        translation_provider: provider,
        gemini_api_key: geminiKey,
        openai_api_key: openaiKey,
        currency_enabled: currencyEnabled,
        currency_code: currencyCode,
        currency_rate: Number(currencyRate) || 0.21,
        auto_sync_drive: autoSyncDrive,
      });
      await reloadSettings();
      setSettingsOpen(false);
      notify(
        IS_STATIC_MODE
          ? '偏好設定已儲存（保存在您的瀏覽器）'
          : '偏好設定已儲存（API Key 僅保存在本機）'
      );
    } catch (e) {
      notify(`儲存失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-bn-surface border border-bn-border shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-bn-border flex items-center justify-between">
          <h3 className="font-bold text-base text-white">偏好設定</h3>
          <button
            onClick={() => setSettingsOpen(false)}
            className="p-1.5 rounded-lg hover:bg-bn-surface2 text-bn-muted hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm">
          {/* Currency */}
          <div className="space-y-2.5">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="font-semibold text-white">顯示自訂匯率換算參考價</span>
              <input
                type="checkbox"
                checked={currencyEnabled}
                onChange={(e) => setCurrencyEnabled(e.target.checked)}
                className="accent-bn-mint w-4 h-4"
              />
            </label>
            {currencyEnabled && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-bn-muted mb-1">目標幣別</label>
                  <select
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-bn-rail border border-bn-border text-white"
                  >
                    <option value="TWD">TWD (NT$)</option>
                    <option value="HKD">HKD (HK$)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-bn-muted mb-1">1 日圓 = 多少目標幣別</label>
                  <input
                    type="number"
                    step="0.001"
                    value={currencyRate}
                    onChange={(e) => setCurrencyRate(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-bn-rail border border-bn-border text-white font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Translation Engine (Local Only) */}
          {!IS_STATIC_MODE && (
            <div className="space-y-2.5 pt-3 border-t border-bn-border">
              <div className="font-semibold text-white">翻譯引擎</div>
              <div className="flex gap-2 text-xs">
                {[
                  { k: 'free', l: '免費詞庫自動翻譯' },
                  { k: 'gemini', l: 'Gemini API' },
                  { k: 'openai', l: 'OpenAI API' },
                ].map((opt) => (
                  <button
                    key={opt.k}
                    onClick={() => setProvider(opt.k as 'free' | 'gemini' | 'openai')}
                    className={`flex-1 py-2 rounded-lg border font-medium transition ${
                      provider === opt.k
                        ? 'bg-bn-mint/20 border-bn-mint text-bn-mint'
                        : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                    }`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>

              {provider === 'gemini' && (
                <div className="text-xs">
                  <label className="block text-bn-muted mb-1">
                    Gemini API Key（僅存於本機 data/settings.json，絕不上傳雲端）
                  </label>
                  <input
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder="AIza..."
                    className="w-full px-3 py-2 rounded-lg bg-bn-rail border border-bn-border text-white font-mono"
                  />
                </div>
              )}

              {provider === 'openai' && (
                <div className="text-xs">
                  <label className="block text-bn-muted mb-1">
                    OpenAI API Key（僅存於本機 data/settings.json，絕不上傳雲端）
                  </label>
                  <input
                    value={openaiKey}
                    onChange={(e) => setOpenaiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full px-3 py-2 rounded-lg bg-bn-rail border border-bn-border text-white font-mono"
                  />
                </div>
              )}
            </div>
          )}

          {/* Drive auto-sync (Local Only) */}
          {!IS_STATIC_MODE && (
            <div className="pt-3 border-t border-bn-border">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <div className="font-semibold text-white">修改資料後自動備份至 Google Drive</div>
                  <div className="text-[11px] text-bn-muted">
                    儲存翻譯校對、牌組或完成同步後自動推上雲端（私人權限）
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoSyncDrive}
                  onChange={(e) => setAutoSyncDrive(e.target.checked)}
                  className="accent-bn-mint w-4 h-4 shrink-0"
                />
              </label>
            </div>
          )}

          {IS_STATIC_MODE && (
            <div className="pt-3 border-t border-bn-border text-xs text-bn-muted leading-relaxed">
              公開版中，您的個人牌組、手動翻譯微調與匯率設定皆安全保存在您自己的瀏覽器內（不會與其他訪客互相覆蓋）。如需跨裝置轉移，可至「資料狀態」頁面匯出或匯入備份檔。
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-bn-border flex justify-end gap-2">
          <button
            onClick={() => setSettingsOpen(false)}
            className="px-4 py-2 rounded-xl bg-bn-surface2 text-xs text-bn-muted hover:text-white"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-bn-mint text-bn-rail font-bold text-xs hover:bg-bn-mintDark disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '儲存中…' : '儲存設定'}
          </button>
        </div>
      </div>
    </div>
  );
};
