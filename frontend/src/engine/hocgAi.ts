import {
  type DuelState,
  activateOshiSkill,
  allStageUnits,
  attachCheer,
  batonPass,
  bloomUnit,
  canActivateOshiSkill,
  canAddToBack,
  canPlaySupport,
  canUnitBloomWith,
  canUnitUseArt,
  collabUnit,
  computeUnitArtDamage,
  endTurn,
  enterPerformancePhase,
  getEffectiveMaxHp,
  isFirstPlayerTurn1,
  performAttack,
  playDebutOrSpotToBack,
  playSupportCard,
} from './hocgEngine';
import {
  parseArts,
  parseBatonPassCost,
  parseOshiSkills,
  parseSupportEffect,
} from './hocgParser';

export function decideAndRunNextAiStep(state: DuelState): DuelState {
  if (state.phase === 'gameover' || state.phase === 'setup') return state;
  if (state.activeSide !== 'ai') return state;

  const ai = state.players.ai;
  const opp = state.players.player;
  const smart = state.difficulty === 'smart';

  // 1. Cheer step: attach flipped Yell to best unit
  if (state.phase === 'cheer' && state.pendingCheerCard) {
    const units = allStageUnits(ai);
    if (!units.length) return endTurn(state);
    let target = ai.center || units[0];
    if (smart) {
      const scored = units.map((u) => {
        const arts = parseArts(u.card);
        const maxCost = Math.max(...arts.map((a) => a.cost.length), 1);
        const stageBonus =
          u.card.bloom_stage === '2nd' ? 4 : u.card.bloom_stage === '1st' ? 2 : 1;
        const centerBonus = u === ai.center ? 3 : 0;
        const needsYell = u.attachedYells.length < maxCost ? 3 : -2;
        return { u, score: stageBonus + centerBonus + needsYell };
      });
      scored.sort((a, b) => b.score - a.score);
      target = scored[0].u;
    }
    return attachCheer(state, target.instanceId);
  }

  // 2. Main phase actions (one step per call for smooth animation)
  if (state.phase === 'main') {
    const turn1First = isFirstPlayerTurn1(state);

    // 2a. Fill back slots with Debut/Spot first (respects 6-member stage limit!)
    if (canAddToBack(ai) && ai.back.length < 4) {
      const debutIdx = ai.hand.findIndex(
        (c) => c.bloom_stage === 'Debut' || c.bloom_stage === 'Spot'
      );
      if (debutIdx >= 0) {
        return playDebutOrSpotToBack(state, debutIdx);
      }
    }

    // 2b. Play legal Support cards (automatically skips LIMITED on First Player Turn 1!)
    for (let i = 0; i < ai.hand.length; i++) {
      const c = ai.hand[i];
      if (c.card_type !== 'サポート') continue;
      if (!canPlaySupport(state, 'ai', c).ok) continue;
      const eff = parseSupportEffect(c);

      if (
        eff.kind === 'draw' ||
        eff.kind === 'draw_then_top_pick' ||
        eff.kind === 'top_pick' ||
        eff.kind === 'place_debut_to_back' ||
        eff.kind === 'search_tag_holomen' ||
        eff.kind === 'search_holomen' ||
        eff.kind === 'dice_mikkorone' ||
        eff.kind === 'bloom_stage' ||
        eff.kind === 'archive_recover' ||
        eff.kind === 'holo_power' ||
        eff.kind === 'center_shield' ||
        eff.kind === 'ririka_cost_minus_1' ||
        eff.kind === 'noel_gyudon_recover' ||
        eff.kind === 'archive_cheer_support' ||
        eff.kind === 'archive_yell_to_deck' ||
        eff.kind === 'cheer_and_recover_tag'
      ) {
        return playSupportCard(state, i);
      }
      if (eff.kind === 'mulligan_draw' && ai.hand.length <= 5) {
        return playSupportCard(state, i);
      }
      if (eff.kind === 'swap_opp_center' && smart && !turn1First && opp.back.length > 0) {
        return playSupportCard(state, i);
      }
      if (eff.kind === 'force_opp_collab' && smart && !turn1First) {
        return playSupportCard(state, i);
      }
      if (eff.kind === 'special_damage' && !turn1First) {
        return playSupportCard(state, i);
      }
      if (eff.isEquipment && ai.center && ai.center.attachedTools.length < 2) {
        return playSupportCard(state, i, ai.center.instanceId);
      }
      if (eff.kind === 'damage_boost' && !turn1First) {
        return playSupportCard(state, i);
      }
      if (eff.kind === 'heal' && ai.center && ai.center.damage >= 30) {
        return playSupportCard(state, i, ai.center.instanceId);
      }
    }

    // 2c. Bloom upgrades (respects both players' Turn 1 Bloom ban!)
    if (ai.turnsTaken >= 2) {
      for (const stageTarget of ['2nd', '1st']) {
        const handIdx = ai.hand.findIndex((c) => c.bloom_stage === stageTarget);
        if (handIdx < 0) continue;
        const nextCard = ai.hand[handIdx];
        const match = allStageUnits(ai).find((u) => canUnitBloomWith(state, 'ai', u, nextCard));
        if (match) {
          return bloomUnit(state, handIdx, match.instanceId);
        }
      }
    }

    // 2d. Collab with a non-resting (active) back member!
    if (!ai.collab && !ai.collabUsedThisTurn) {
      const activeBack = ai.back
        .filter((u) => !u.rested)
        .sort(
          (a, b) =>
            b.attachedYells.length - a.attachedYells.length ||
            getEffectiveMaxHp(b) - getEffectiveMaxHp(a)
        );
      if (activeBack.length >= (smart ? 1 : 1) && ai.back.length >= (smart ? 2 : 1)) {
        return collabUnit(state, activeBack[0].instanceId);
      }
    }

    // 2e. Smart Baton Pass if center is low HP & active (not resting)
    if (smart && !ai.batonUsedThisTurn && ai.center && !ai.center.rested && ai.back.length > 0) {
      const centerRem = getEffectiveMaxHp(ai.center) - ai.center.damage;
      const cost = parseBatonPassCost(ai.center.card);
      if (centerRem <= 50 && ai.center.attachedYells.length >= cost) {
        const healthier = ai.back.find(
          (u) => getEffectiveMaxHp(u) - u.damage >= 90 && u.card.bloom_stage !== 'Spot'
        );
        if (healthier) {
          return batonPass(state, healthier.instanceId);
        }
      }
    }

    // 2f. Use Oshi skill if smart and strictly legal (prevents infinite loop!)
    if (smart && !turn1First) {
      const skills = parseOshiSkills(ai.oshi).filter((s) => !s.isPassive);
      for (const sk of skills) {
        if (!canActivateOshiSkill(state, 'ai', sk).ok) continue;
        if (
          sk.autoKind === 'draw' ||
          sk.autoKind === 'look_top_pick' ||
          sk.autoKind === 'search_event' ||
          sk.autoKind === 'search_deck' ||
          sk.autoKind === 'archive_recover' ||
          sk.autoKind === 'archive_cheer' ||
          sk.autoKind === 'summon_from_deck' ||
          sk.autoKind === 'unrest' ||
          sk.autoKind === 'cheer' ||
          sk.autoKind === 'damage_boost' ||
          sk.autoKind === 'special_damage' ||
          sk.autoKind === 'set_opp_hp_50' ||
          sk.autoKind === 'swap_opp_front' ||
          sk.autoKind === 'extra_bloom' ||
          sk.autoKind === 'extra_turn' ||
          sk.autoKind === 'raden_pick_paid' ||
          sk.autoKind === 'reactive_guard' ||
          sk.autoKind === 'heal_all' ||
          sk.autoKind === 'signature'
        ) {
          const next = activateOshiSkill(state, sk.id);
          if (next !== state) return next;
        }
      }
    }

    return enterPerformancePhase(state);
  }

  // 3. Performance step: attack with Center then Collab (supports Towa repeat, Subaru -1, AZKi +20, etc.)
  if (state.phase === 'performance') {
    const slots: ('center' | 'collab')[] = ['center', 'collab'];
    const targetSlots: ('center' | 'collab')[] = [];
    if (opp.center) targetSlots.push('center');
    if (opp.collab) targetSlots.push('collab');

    if (targetSlots.length === 0) return endTurn(state);

    for (const slot of slots) {
      const unit = ai[slot];
      if (!unit) continue;
      const arts = parseArts(unit.card);
      let bestMove: { artIdx: number; target: 'center' | 'collab'; score: number } | null = null;

      for (let i = 0; i < arts.length; i++) {
        if (!canUnitUseArt(state, 'ai', unit, arts[i]).ok) continue;
        for (const tSlot of targetSlots) {
          const tUnit = opp[tSlot];
          if (!tUnit) continue;
          const { total } = computeUnitArtDamage(state, 'ai', unit, arts[i], tUnit);
          const remHp = getEffectiveMaxHp(tUnit) - tUnit.damage;
          const kills = total >= remHp;
          const score = total + (smart && kills ? 200 : 0) + (tSlot === 'center' ? 10 : 0);
          if (!bestMove || score > bestMove.score) {
            bestMove = { artIdx: i, target: tSlot, score };
          }
        }
      }

      if (bestMove) {
        return performAttack(state, slot, bestMove.artIdx, bestMove.target);
      }
    }

    return endTurn(state);
  }

  return endTurn(state);
}
