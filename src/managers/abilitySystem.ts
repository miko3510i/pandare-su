import type { PlayerController } from './playerController';
import type { RaceNpcManager } from './npcManager';
import type { RaceHud } from '../ui/hud';
import { playAbilityUse } from './audioManager';

export type AbilityType =
  | 'panda_bamboo'
  | 'pig_tail'
  | 'dolphin_wave'
  | 'axolotl_glow'
  | 'starfish_carry';

export type AbilityDefinition = {
  readonly type: AbilityType;
  readonly label: string;
};

export type AbilityEffects = Partial<Record<AbilityType, (entityId: string) => void>>;

const NPC_ABILITY_DELAY_MS = 1200;

type AbilitySlot = {
  readonly definition: AbilityDefinition;
};

type NpcAbility = {
  definition: AbilityDefinition;
  activateAt: number;
};

export type AbilitySystem = {
  readonly handlePickup: (entityId: string, now: number) => void;
  readonly handlePlayerActivation: () => void;
  readonly update: (now: number) => void;
  readonly getPlayerAbility: () => AbilityType | null;
};

export function createAbilitySystem(
  playerController: PlayerController,
  npcManager: RaceNpcManager,
  hud: RaceHud,
  abilityDefs: Record<string, AbilityDefinition>,
  effects: AbilityEffects,
): AbilitySystem {
  let playerAbility: AbilitySlot | null = null;
  const npcAbilities = new Map<string, NpcAbility>();

  function cloneDefinition(entityId: string): AbilityDefinition | null {
    const definition = abilityDefs[entityId];
    if (!definition) {
      return null;
    }
    return { ...definition };
  }

  function grantAbility(entityId: string, now: number): void {
    const definition = cloneDefinition(entityId);
    if (!definition) {
      return;
    }

    if (entityId === 'player') {
      if (playerAbility) {
        return;
      }
      playerAbility = { definition };
      hud.setAbilityLabel(definition.label);
      return;
    }

    npcAbilities.set(entityId, { definition, activateAt: now + NPC_ABILITY_DELAY_MS });
  }

  function consumePlayerAbility(): AbilityDefinition | null {
    if (!playerAbility) {
      return null;
    }
    const slot = playerAbility;
    playerAbility = null;
    hud.setAbilityLabel(null);
    return slot.definition;
  }

  function activateAbility(entityId: string, definition: AbilityDefinition): void {
    effects[definition.type]?.(entityId);

    switch (definition.type) {
      case 'panda_bamboo': {
        npcManager.getRacers().forEach((npc) => {
          npcManager.applySlowdown(npc.id, 0.55, 3.5);
        });
        playerController.applyBoost(1.8, 2.6);
        if (entityId === 'player') {
          playerController.triggerJump();
        }
        playAbilityUse();
        break;
      }
      case 'pig_tail': {
        npcManager.getRacers().forEach((npc) => {
          npcManager.applySlowdown(npc.id, 0.7, 2.0);
        });
        playerController.applyBoost(1.3, 1.6);
        if (entityId === 'player') {
          playerController.triggerJump();
        }
        playAbilityUse();
        break;
      }
      case 'dolphin_wave': {
        if (entityId === 'player') {
          playerController.applyBoost(2.3, 2.7);
          playerController.triggerJump();
        } else {
          npcManager.applyBoost(entityId, 2.0, 3.0);
          playerController.applySlowdown(0.9, 1.0);
        }
        playAbilityUse();
        break;
      }
      case 'axolotl_glow': {
        if (entityId === 'player') {
          playerController.applyBoost(2.0, 3.5);
          playerController.triggerJump();
        } else {
          npcManager.applyBoost(entityId, 1.9, 3.4);
        }
        playAbilityUse();
        break;
      }
      case 'starfish_carry': {
        if (entityId === 'player') {
          playerController.applyBoost(2.6, 3.4);
          playerController.triggerJump();
        } else {
          npcManager.applyBoost(entityId, 2.4, 3.6);
        }
        playAbilityUse();
        break;
      }
      default:
        break;
    }
  }

  return {
    handlePickup(entityId, now) {
      grantAbility(entityId, now);
    },
    handlePlayerActivation() {
      const definition = consumePlayerAbility();
      if (!definition) {
        return;
      }
      activateAbility('player', definition);
    },
    update(now) {
      npcAbilities.forEach((slot, id) => {
        if (now >= slot.activateAt) {
          activateAbility(id, slot.definition);
          npcAbilities.delete(id);
        }
      });
    },
    getPlayerAbility() {
      return playerAbility?.definition.type ?? null;
    },
  };
}
