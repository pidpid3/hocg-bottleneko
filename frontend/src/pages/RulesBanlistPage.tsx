import React, { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Scale, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { CardDetailModal } from '../components/CardDetailModal';
import { useApp } from '../context/AppContext';
import type { BanlistData, CardRecord } from '../types';
import { formatJpy, formatShortDate } from '../utils/format';

const STAGE_ZONES: Record<string, { title: string; desc: string }> = {
  collab: {
    title: '聯動位置（Collab Position）',
    desc: '主要階段可將 1 名後台成員橫置移至此處，發動【聯動效果】並可在本回合執行藝能技攻擊。',
  },
  center: {
    title: '中央位置（Center Position）',
    desc: '場上最前線的主力位置，每回合主要階段可 Bloom 進化或支付「接力費用」與後台交換。',
  },
  back: {
    title: '後台位置（Back Stage ×5）',
    desc: '最多可放置 5 名待機成員，可貼上應援卡培養並在下回合透過 Bloom 或接力上場。',
  },
  oshi: {
    title: '主推位置（Oshi Holomen）',
    desc: '放置 1 張主推成員卡，不會被擊倒。可消耗 Holo Power 發動主推技能與每場限 1 次的 SP 主推技能。',
  },
  life: {
    title: '生命區（Life）',
    desc: '依主推成員的 LIFE 數值覆蓋應援卡；每當我方成員被擊倒時，將 1 張生命卡加入手牌或貼到成員身上（若歸 0 則落敗）。',
  },
  holopower: {
    title: 'Holo Power 區',
    desc: '發動聯動時從牌組頂端覆蓋放置；發動主推技能時需將指定張數送入棄牌區。',
  },
  yell: {
    title: '應援牌組（20 張）',
    desc: '固定 20 張應援卡（エール）。每回合應援階段會翻開 1 張並貼到舞台上的任意成員身上。',
  },
  main: {
    title: '主牌組（50 張）',
    desc: '固定 50 張成員與支援卡。每回合抽牌階段抽 1 張；抽牌階段若牌庫耗盡則落敗。',
  },
  archive: {
    title: '棄牌區（Archive）',
    desc: '使用完的支援卡、被擊倒的成員以及支付的 Holo Power 皆放置於此處（公開資訊，雙方皆可檢視）。',
  },
};

const TURN_STEPS = [
  { num: '1', name: '重置階段', desc: '將休止狀態的成員與主推重置，清除聯動狀態。' },
  { num: '2', name: '抽牌階段', desc: '從主牌組抽 1 張（先攻第 1 回合也照常抽）。' },
  { num: '3', name: '應援階段', desc: '從應援牌組翻開 1 張應援卡，貼給舞台任意成員。' },
  {
    num: '4',
    name: '主要階段',
    desc: '自由順序執行：出場 Debut、Bloom 進化、聯動、接力、使用支援卡、發動主推技能。',
  },
  {
    num: '5',
    name: '演出階段',
    desc: '中央與聯動成員依序使用藝能技攻擊（克制屬性特攻 +50！）。先攻第 1 回合不可攻擊。',
  },
];

export const RulesBanlistPage: React.FC = () => {
  const { showTranslation, notify } = useApp();
  const [tab, setTab] = useState<'banlist' | 'rules'>('banlist');
  const [banlist, setBanlist] = useState<BanlistData | null>(null);
  const [cardMap, setCardMap] = useState<Record<string, CardRecord>>({});
  const [selectedCard, setSelectedCard] = useState<CardRecord | null>(null);
  const [activeZone, setActiveZone] = useState<string>('center');

  useEffect(() => {
    api
      .getBanlist()
      .then((bl) => {
        setBanlist(bl);
        const ids = [...bl.forbidden, ...bl.limited].map((x) => x.card_id);
        ids.forEach((cid) => {
          api
            .getCard(cid)
            .then((res) => setCardMap((prev) => ({ ...prev, [cid]: res.card })))
            .catch(() => {});
        });
      })
      .catch((e) => notify(`讀取限卡表失敗：${e instanceof Error ? e.message : String(e)}`));
  }, []);

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <div className="border-b border-slate-700/40 bg-gradient-to-r from-violet-950/35 via-bn-bg to-emerald-950/30 px-5 md:px-8 py-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/35 text-violet-300 text-[11px] font-semibold mb-2">
              <Scale className="w-3 h-3" />
              官方同步規範・組牌器自動檢核
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold prism-text tracking-tight">
              官方限卡表與 HOCG 規則介紹
            </h1>
            <p className="text-xs text-bn-muted mt-1">
              最新施行日：{banlist?.effective_date || '—'} • 最後檢查：{formatShortDate(banlist?.updated_at)}
            </p>
          </div>

          <div className="flex bg-bn-rail/90 rounded-2xl p-1 border border-slate-700/60">
            <button
              onClick={() => setTab('banlist')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                tab === 'banlist'
                  ? 'bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail shadow-prism'
                  : 'text-bn-muted hover:text-white'
              }`}
            >
              官方限卡表
            </button>
            <button
              onClick={() => setTab('rules')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                tab === 'rules'
                  ? 'bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail shadow-prism'
                  : 'text-bn-muted hover:text-white'
              }`}
            >
              HOCG 規則介紹
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 md:p-7 space-y-6">
        {tab === 'banlist' ? (
          <>
            {/* Forbidden Section */}
            <div className="prism-card border border-slate-700/50 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-bn-mint/15 border border-bn-mint/40 flex items-center justify-center text-bn-mint">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-white">禁止卡（Forbidden / 0 張）</div>
                  <div className="text-xs text-bn-muted mt-0.5">
                    {banlist?.forbidden?.length
                      ? `目前共 ${banlist.forbidden.length} 張禁止卡`
                      : '目前標準賽制（Standard）無任何禁止卡。'}
                  </div>
                </div>
              </div>
              <a
                href={banlist?.source_url || 'https://hololive-official-cardgame.com/rules/deck-building-rule/'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-bn-rail border border-bn-border text-xs text-sky-300 hover:border-sky-400"
              >
                官方原公告 <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Limited Cards Showcase */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <h2 className="text-lg font-extrabold text-white">
                  限制卡（Limited / 最多 1 張）
                </h2>
                <span className="text-xs font-mono text-rose-300 bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 rounded-full">
                  {banlist?.effective_date || '2026-06-19'} 起適用
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(banlist?.limited || []).map((item) => {
                  const card = cardMap[item.card_id];
                  return (
                    <div
                      key={item.card_id}
                      onClick={() => card && setSelectedCard(card)}
                      className="group prism-card border border-rose-500/35 hover:border-rose-400 rounded-2xl p-4 flex gap-4 cursor-pointer transition hover:-translate-y-0.5"
                    >
                      {card?.primary_image_url ? (
                        <img
                          src={card.primary_image_url}
                          alt={item.name_zh}
                          className="w-24 h-34 rounded-xl object-cover border border-bn-border shrink-0"
                        />
                      ) : (
                        <div className="w-24 h-32 rounded-xl bg-bn-rail shrink-0 flex items-center justify-center text-xs font-mono text-bn-muted">
                          {item.card_id}
                        </div>
                      )}
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-rose-500/25 border border-rose-400/50 text-rose-200 text-[11px] font-extrabold">
                            限 1 張
                          </span>
                          <span className="font-mono text-xs text-bn-muted">{item.card_id}</span>
                        </div>
                        <div className="text-lg font-extrabold text-white group-hover:text-bn-mint transition">
                          {showTranslation ? item.name_zh : item.name_jp}
                        </div>
                        <div className="text-xs text-bn-muted">{item.name_jp}</div>
                        <div className="text-xs text-slate-300 leading-relaxed">{item.reason_zh}</div>
                        {card && card.min_price_jpy > 0 && (
                          <div className="text-xs font-mono font-bold text-amber-300">
                            遊々亭最低價：{formatJpy(card.min_price_jpy)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* History Timeline */}
            <div className="prism-card border prism-border rounded-2xl p-5 space-y-4">
              <h3 className="text-base font-bold text-white">歷次限卡改訂時間軸</h3>
              <div className="space-y-4 border-l-2 border-slate-700/80 pl-5">
                {(banlist?.history || []).map((h) => (
                  <div key={h.date} className="relative space-y-1.5">
                    <span className="absolute -left-[27px] top-1 w-3 h-3 rounded-full bg-gradient-to-r from-sky-400 to-bn-mint ring-4 ring-bn-bg" />
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-sky-300">{h.date}</span>
                      <span className="text-sm font-bold text-white">{h.title}</span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {h.added_limited.map((a) => (
                        <span
                          key={a.card_id}
                          className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35"
                        >
                          ＋ {a.name_zh} ({a.card_id}) {a.note}
                        </span>
                      ))}
                      {h.removed.map((r) => (
                        <span
                          key={r.card_id}
                          className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35"
                        >
                          － {r.name_zh} ({r.card_id}) {r.note}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          /* Tab 2: Visual HOCG Rules Guide */
          <div className="space-y-6">
            {/* Win Conditions & Deck Rules */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="prism-card border border-bn-mint/35 rounded-2xl p-5 space-y-2.5">
                <div className="text-sm font-extrabold text-bn-mint flex items-center gap-2">
                  <BookOpen className="w-4 h-4" /> 勝利條件（達成任一即獲勝）
                </div>
                <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed list-disc list-inside">
                  <li>讓對手的 <strong>生命值（LIFE）歸 0</strong></li>
                  <li>讓對手的 <strong>舞台上沒有任何成員</strong>（中央與後台皆空）</li>
                  <li>對手在抽牌階段 <strong>主牌組耗盡無法抽牌</strong></li>
                </ul>
              </div>

              <div className="prism-card border border-sky-400/35 rounded-2xl p-5 space-y-2.5">
                <div className="text-sm font-extrabold text-sky-300">牌組構築規則</div>
                <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed list-disc list-inside">
                  <li><strong>主推成員</strong>：剛好 <strong>1 張</strong>（推しホロメン）</li>
                  <li><strong>主牌組</strong>：剛好 <strong>50 張</strong>（成員＋支援卡，同名卡號上限 4 張；標註「任意張數」之 Debut 除外）</li>
                  <li><strong>應援牌組</strong>：剛好 <strong>20 張</strong>（エール，顏色自由搭配）</li>
                </ul>
              </div>
            </div>

            {/* Interactive Stage Layout Diagram */}
            <div className="prism-card border prism-border rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-white">互動式舞台場地配置圖（點擊各區域查看說明）</h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-8 grid grid-cols-6 gap-2 text-[11px] font-bold">
                  <button
                    onClick={() => setActiveZone('collab')}
                    className={`col-span-3 h-20 rounded-xl border transition ${
                      activeZone === 'collab'
                        ? 'bg-sky-500/25 border-sky-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-sky-400/50'
                    }`}
                  >
                    聯動位置 (Collab)
                  </button>
                  <button
                    onClick={() => setActiveZone('center')}
                    className={`col-span-3 h-20 rounded-xl border transition ${
                      activeZone === 'center'
                        ? 'bg-bn-mint/25 border-bn-mint text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-bn-mint/50'
                    }`}
                  >
                    中央位置 (Center)
                  </button>

                  <button
                    onClick={() => setActiveZone('life')}
                    className={`col-span-1 h-24 rounded-xl border transition ${
                      activeZone === 'life'
                        ? 'bg-rose-500/25 border-rose-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-rose-400/50'
                    }`}
                  >
                    生命區
                  </button>
                  <button
                    onClick={() => setActiveZone('oshi')}
                    className={`col-span-4 h-24 rounded-xl border transition ${
                      activeZone === 'oshi'
                        ? 'bg-violet-500/25 border-violet-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-violet-400/50'
                    }`}
                  >
                    主推成員 (Oshi)
                  </button>
                  <button
                    onClick={() => setActiveZone('main')}
                    className={`col-span-1 h-24 rounded-xl border transition ${
                      activeZone === 'main'
                        ? 'bg-amber-500/25 border-amber-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-amber-400/50'
                    }`}
                  >
                    主牌組<br />(50)
                  </button>

                  <button
                    onClick={() => setActiveZone('holopower')}
                    className={`col-span-1 h-20 rounded-xl border transition ${
                      activeZone === 'holopower'
                        ? 'bg-amber-500/25 border-amber-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-amber-400/50'
                    }`}
                  >
                    Holo<br />Power
                  </button>
                  <button
                    onClick={() => setActiveZone('back')}
                    className={`col-span-4 h-20 rounded-xl border transition ${
                      activeZone === 'back'
                        ? 'bg-emerald-500/25 border-emerald-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-emerald-400/50'
                    }`}
                  >
                    後台位置（Back Stage ×5）
                  </button>
                  <button
                    onClick={() => setActiveZone('archive')}
                    className={`col-span-1 h-20 rounded-xl border transition ${
                      activeZone === 'archive'
                        ? 'bg-slate-500/35 border-slate-300 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-slate-400'
                    }`}
                  >
                    棄牌區
                  </button>

                  <div className="col-span-1" />
                  <button
                    onClick={() => setActiveZone('yell')}
                    className={`col-span-4 h-12 rounded-xl border transition ${
                      activeZone === 'yell'
                        ? 'bg-violet-500/25 border-violet-400 text-white'
                        : 'bg-bn-rail/80 border-slate-700 text-bn-muted hover:border-violet-400/50'
                    }`}
                  >
                    應援牌組 (Yell Deck / 20 張)
                  </button>
                </div>

                <div className="lg:col-span-4 rounded-xl bg-bn-rail/90 border border-sky-400/35 p-4 space-y-2">
                  <div className="text-sm font-extrabold text-sky-300">
                    {STAGE_ZONES[activeZone]?.title}
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {STAGE_ZONES[activeZone]?.desc}
                  </p>
                </div>
              </div>
            </div>

            {/* Turn Steps */}
            <div className="prism-card border prism-border rounded-2xl p-5 space-y-4">
              <h2 className="text-base font-extrabold text-white">回合 5 大步驟流程</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {TURN_STEPS.map((st) => (
                  <div
                    key={st.num}
                    className="rounded-xl bg-bn-rail/80 border border-bn-border p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold text-xs flex items-center justify-center">
                        {st.num}
                      </span>
                      <span className="font-bold text-sm text-white">{st.name}</span>
                    </div>
                    <p className="text-[11.5px] text-bn-muted leading-relaxed">{st.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Official Links */}
            <div className="prism-card border prism-border rounded-2xl p-5 flex flex-wrap gap-3">
              {[
                { label: '官方綜合規則書', url: 'https://hololive-official-cardgame.com/rules/' },
                { label: '官方限卡公告', url: 'https://hololive-official-cardgame.com/rules/deck-building-rule/' },
                { label: '官方 Q&A', url: 'https://hololive-official-cardgame.com/rules/question/' },
                { label: '官方勘誤表 (Errata)', url: 'https://hololive-official-cardgame.com/rules/errata/' },
              ].map((lk) => (
                <a
                  key={lk.url}
                  href={lk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-bn-rail border border-bn-border hover:border-sky-400 text-xs text-sky-300 font-medium transition"
                >
                  {lk.label}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      <CardDetailModal card={selectedCard} onClose={() => setSelectedCard(null)} />
    </div>
  );
};
