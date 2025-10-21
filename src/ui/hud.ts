import type { Scene } from '@babylonjs/core/scene';
import { AdvancedDynamicTexture } from '@babylonjs/gui/2D/advancedDynamicTexture';
import { TextBlock } from '@babylonjs/gui/2D/controls/textBlock';
import { Rectangle } from '@babylonjs/gui/2D/controls/rectangle';
import { Ellipse } from '@babylonjs/gui/2D/controls/ellipse';
import { Control } from '@babylonjs/gui/2D/controls/control';

export type RaceHud = {
  readonly setCountdown: (label: string) => void;
  readonly setGoalText: (visible: boolean) => void;
  readonly setLap: (currentLap: number, totalLaps: number) => void;
  readonly setPosition: (place: number, totalRacers: number) => void;
  readonly setSpeed: (metersPerSecond: number) => void;
  readonly setSlowdownActive: (isActive: boolean) => void;
  readonly setLapTimes: (currentLapMs: number, lastLapMs: number | null) => void;
  readonly setMinimapEntities: (entities: MinimapEntity[]) => void;
  readonly showRaceSummary: (summary: RaceSummary) => void;
  readonly hideRaceSummary: () => void;
  readonly setAbilityLabel: (label: string | null) => void;
  readonly setPaused: (isPaused: boolean) => void;
};

export type MinimapEntity = {
  readonly id: string;
  readonly normalizedX: number;
  readonly normalizedZ: number;
  readonly isPlayer: boolean;
};

export type RaceSummary = {
  readonly finalPosition: number;
  readonly totalRacers: number;
  readonly totalTimeMs: number;
  readonly bestLapMs: number | null;
};

/**
 * Creates a fullscreen Babylon GUI HUD with simple countdown + lap text blocks.
 */
export function createRaceHud(scene: Scene): RaceHud {
  const gui = AdvancedDynamicTexture.CreateFullscreenUI('race-hud', true, scene);
  gui.rootContainer.isPointerBlocker = false;

  const countdownText = new TextBlock('countdown-text', '');
  countdownText.color = '#f8f9ff';
  countdownText.fontSize = 120;
  countdownText.fontWeight = '700';
  countdownText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  countdownText.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
  countdownText.shadowColor = '#1c1f3d';
  countdownText.shadowOffsetX = 6;
  countdownText.shadowOffsetY = 6;
  gui.addControl(countdownText);

  const goalText = new TextBlock('goal-text', 'ゴール！');
  goalText.color = '#FFD700';
  goalText.fontSize = 140;
  goalText.fontWeight = '900';
  goalText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  goalText.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
  goalText.shadowColor = '#1c1f3d';
  goalText.shadowOffsetX = 8;
  goalText.shadowOffsetY = 8;
  goalText.isVisible = false;
  gui.addControl(goalText);

  const lapText = new TextBlock('lap-text', 'Lap 1 / 3');
  lapText.color = '#ebeefb';
  lapText.fontSize = 32;
  lapText.fontWeight = '600';
  lapText.paddingTop = 24;
  lapText.paddingLeft = 32;
  lapText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  lapText.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  gui.addControl(lapText);

  const positionText = new TextBlock('position-text', '1st');
  positionText.color = '#ffffff';
  positionText.fontSize = 36;
  positionText.fontWeight = '700';
  positionText.paddingTop = 24;
  positionText.paddingRight = 32;
  positionText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
  positionText.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  positionText.shadowColor = '#18203a';
  positionText.shadowOffsetX = 4;
  positionText.shadowOffsetY = 4;
  gui.addControl(positionText);

  const speedContainer = new Rectangle('speed-container');
  speedContainer.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
  speedContainer.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
  speedContainer.width = '180px';
  speedContainer.height = '70px';
  speedContainer.cornerRadius = 12;
  speedContainer.thickness = 0;
  speedContainer.background = 'rgba(20, 28, 46, 0.55)';
  speedContainer.paddingRight = '32px';
  speedContainer.paddingBottom = '36px';
  gui.addControl(speedContainer);

  const speedLabel = new TextBlock('speed-label', 'Speed');
  speedLabel.color = '#aab4e6';
  speedLabel.fontSize = 20;
  speedLabel.fontWeight = '500';
  speedLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  speedLabel.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  speedLabel.paddingTop = '8px';
  speedLabel.paddingLeft = '12px';
  speedContainer.addControl(speedLabel);

  const speedValue = new TextBlock('speed-value', '0.0 m/s');
  speedValue.color = '#ffffff';
  speedValue.fontSize = 32;
  speedValue.fontWeight = '700';
  speedValue.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  speedValue.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
  speedValue.paddingBottom = '10px';
  speedValue.paddingLeft = '12px';
  speedContainer.addControl(speedValue);

  const slowdownBanner = new Rectangle('slowdown-banner');
  slowdownBanner.height = '60px';
  slowdownBanner.width = '240px';
  slowdownBanner.cornerRadius = 12;
  slowdownBanner.thickness = 0;
  slowdownBanner.background = '#ff4350';
  slowdownBanner.alpha = 0;
  slowdownBanner.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  slowdownBanner.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
  slowdownBanner.paddingBottom = '80px';
  gui.addControl(slowdownBanner);

  const slowdownText = new TextBlock('slowdown-text', 'SLOWDOWN');
  slowdownText.color = '#ffffff';
  slowdownText.fontSize = 30;
  slowdownText.fontWeight = '700';
  slowdownText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  slowdownText.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
  slowdownBanner.addControl(slowdownText);

  const lapTimeContainer = new Rectangle('lap-time-container');
  lapTimeContainer.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  lapTimeContainer.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
  lapTimeContainer.width = '220px';
  lapTimeContainer.height = '90px';
  lapTimeContainer.cornerRadius = 12;
  lapTimeContainer.thickness = 0;
  lapTimeContainer.background = 'rgba(20, 28, 46, 0.55)';
  lapTimeContainer.paddingLeft = '32px';
  lapTimeContainer.paddingBottom = '32px';
  gui.addControl(lapTimeContainer);

  const currentLapLabel = new TextBlock('current-lap-label', 'Current Lap');
  currentLapLabel.color = '#aab4e6';
  currentLapLabel.fontSize = 18;
  currentLapLabel.fontWeight = '500';
  currentLapLabel.paddingTop = '8px';
  currentLapLabel.paddingLeft = '12px';
  currentLapLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  currentLapLabel.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  lapTimeContainer.addControl(currentLapLabel);

  const currentLapValue = new TextBlock('current-lap-value', '0:00.0');
  currentLapValue.color = '#ffffff';
  currentLapValue.fontSize = 30;
  currentLapValue.fontWeight = '700';
  currentLapValue.paddingLeft = '12px';
  currentLapValue.paddingTop = '34px';
  currentLapValue.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  currentLapValue.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  lapTimeContainer.addControl(currentLapValue);

  const lastLapValue = new TextBlock('last-lap-value', 'Last: —');
  lastLapValue.color = '#d0d5f7';
  lastLapValue.fontSize = 20;
  lastLapValue.fontWeight = '500';
  lastLapValue.paddingLeft = '12px';
  lastLapValue.paddingTop = '64px';
  lastLapValue.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  lastLapValue.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  lapTimeContainer.addControl(lastLapValue);

  const minimapContainer = new Rectangle('minimap-container');
  minimapContainer.width = '140px';
  minimapContainer.height = '140px';
  minimapContainer.cornerRadius = 12;
  minimapContainer.thickness = 0;
  minimapContainer.background = 'rgba(20, 28, 46, 0.55)';
  minimapContainer.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
  minimapContainer.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  minimapContainer.paddingTop = '100px';
  minimapContainer.paddingRight = '32px';
  minimapContainer.clipChildren = true;
  gui.addControl(minimapContainer);

  const trackOutline = new Rectangle('minimap-outline');
  trackOutline.width = '100%';
  trackOutline.height = '100%';
  trackOutline.thickness = 1;
  trackOutline.color = '#4d5d9b';
  trackOutline.background = 'transparent';
  trackOutline.cornerRadius = 12;
  minimapContainer.addControl(trackOutline);

  const minimapMarkers = new Map<string, Ellipse>();

  const summaryOverlay = new Rectangle('summary-overlay');
  summaryOverlay.width = '320px';
  summaryOverlay.height = '220px';
  summaryOverlay.cornerRadius = 16;
  summaryOverlay.thickness = 0;
  summaryOverlay.background = 'rgba(10, 14, 28, 0.88)';
  summaryOverlay.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  summaryOverlay.verticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
  summaryOverlay.isVisible = false;
  gui.addControl(summaryOverlay);

  const summaryTitle = new TextBlock('summary-title', 'RACE COMPLETE');
  summaryTitle.color = '#ffffff';
  summaryTitle.fontSize = 30;
  summaryTitle.fontWeight = '700';
  summaryTitle.paddingTop = '24px';
  summaryTitle.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  summaryTitle.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(summaryTitle);

  const positionLabel = new TextBlock('summary-position-label', 'Position');
  positionLabel.color = '#9ea9d9';
  positionLabel.fontSize = 18;
  positionLabel.fontWeight = '500';
  positionLabel.paddingTop = '80px';
  positionLabel.paddingLeft = '24px';
  positionLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  positionLabel.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(positionLabel);

  const positionValue = new TextBlock('summary-position-value', '1 / 4');
  positionValue.color = '#ffffff';
  positionValue.fontSize = 28;
  positionValue.fontWeight = '700';
  positionValue.paddingTop = '110px';
  positionValue.paddingLeft = '24px';
  positionValue.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  positionValue.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(positionValue);

  const totalTimeLabel = new TextBlock('summary-time-label', 'Total Time');
  totalTimeLabel.color = '#9ea9d9';
  totalTimeLabel.fontSize = 18;
  totalTimeLabel.fontWeight = '500';
  totalTimeLabel.paddingTop = '80px';
  totalTimeLabel.paddingRight = '24px';
  totalTimeLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
  totalTimeLabel.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(totalTimeLabel);

  const totalTimeValue = new TextBlock('summary-time-value', '0:00.0');
  totalTimeValue.color = '#ffffff';
  totalTimeValue.fontSize = 28;
  totalTimeValue.fontWeight = '700';
  totalTimeValue.paddingTop = '110px';
  totalTimeValue.paddingRight = '24px';
  totalTimeValue.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
  totalTimeValue.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(totalTimeValue);

  const bestLapLabel = new TextBlock('summary-best-lap-label', 'Best Lap');
  bestLapLabel.color = '#9ea9d9';
  bestLapLabel.fontSize = 18;
  bestLapLabel.fontWeight = '500';
  bestLapLabel.paddingTop = '160px';
  bestLapLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  bestLapLabel.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(bestLapLabel);

  const bestLapValue = new TextBlock('summary-best-lap-value', '—');
  bestLapValue.color = '#ffd166';
  bestLapValue.fontSize = 26;
  bestLapValue.fontWeight = '700';
  bestLapValue.paddingTop = '188px';
  bestLapValue.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  bestLapValue.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  summaryOverlay.addControl(bestLapValue);

  const abilityText = new TextBlock('ability-indicator', 'Ability: —');
  abilityText.color = '#ffffff';
  abilityText.fontSize = 20;
  abilityText.fontWeight = '600';
  abilityText.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  abilityText.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
  abilityText.paddingBottom = '24px';
  gui.addControl(abilityText);

  const pauseOverlay = new Rectangle('pause-overlay');
  pauseOverlay.width = '260px';
  pauseOverlay.height = '140px';
  pauseOverlay.cornerRadius = 16;
  pauseOverlay.thickness = 0;
  pauseOverlay.background = 'rgba(8, 12, 24, 0.82)';
  pauseOverlay.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  pauseOverlay.verticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
  pauseOverlay.isVisible = false;
  gui.addControl(pauseOverlay);

  const pauseText = new TextBlock('pause-text', 'PAUSED');
  pauseText.color = '#ffffff';
  pauseText.fontSize = 36;
  pauseText.fontWeight = '700';
  pauseText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
  pauseText.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
  pauseOverlay.addControl(pauseText);

  return {
    setCountdown(label: string) {
      countdownText.text = label;
      countdownText.isVisible = label.length > 0;
    },
    setGoalText(visible: boolean) {
      goalText.isVisible = visible;
    },
    setLap(currentLap: number, totalLaps: number) {
      lapText.text = `Lap ${currentLap} / ${totalLaps}`;
    },
    setPosition(place: number, totalRacers: number) {
      positionText.text = `${formatOrdinal(place)} / ${totalRacers}`;
    },
    setSpeed(metersPerSecond: number) {
      speedValue.text = `${metersPerSecond.toFixed(1)} m/s`;
    },
    setSlowdownActive(isActive: boolean) {
      slowdownBanner.alpha = isActive ? 0.9 : 0;
    },
    setLapTimes(currentLapMs: number, lastLapMs: number | null) {
      currentLapValue.text = formatMillis(currentLapMs);
      lastLapValue.text = lastLapMs !== null ? `Last: ${formatMillis(lastLapMs)}` : 'Last: —';
    },
    setMinimapEntities(entities: MinimapEntity[]) {
      const activeIds = new Set<string>();

      entities.forEach((entity) => {
        activeIds.add(entity.id);
        let marker = minimapMarkers.get(entity.id);
        if (!marker) {
          marker = new Ellipse(`minimap-marker-${entity.id}`);
          marker.width = entity.isPlayer ? '14px' : '10px';
          marker.height = entity.isPlayer ? '14px' : '10px';
          marker.color = 'transparent';
          marker.thickness = 0;
          marker.background = entity.isPlayer ? '#ffd166' : '#6ca0ff';
          minimapContainer.addControl(marker);
          minimapMarkers.set(entity.id, marker);
        }

        const clampedX = Math.max(-1, Math.min(1, entity.normalizedX));
        const clampedZ = Math.max(-1, Math.min(1, entity.normalizedZ));
        marker.left = `${clampedX * 60}px`;
        marker.top = `${-clampedZ * 60}px`;
      });

      minimapMarkers.forEach((marker, id) => {
        if (!activeIds.has(id)) {
          minimapContainer.removeControl(marker);
          minimapMarkers.delete(id);
        }
      });
    },
    showRaceSummary(summary: RaceSummary) {
      summaryOverlay.isVisible = true;
      positionValue.text = `${summary.finalPosition} / ${summary.totalRacers}`;
      totalTimeValue.text = formatMillis(summary.totalTimeMs);
      bestLapValue.text = summary.bestLapMs !== null ? formatMillis(summary.bestLapMs) : '—';
    },
    hideRaceSummary() {
      summaryOverlay.isVisible = false;
    },
    setAbilityLabel(label: string | null) {
      abilityText.text = label ? `Ability: ${label}` : 'Ability: —';
    },
    setPaused(isPaused: boolean) {
      pauseOverlay.isVisible = isPaused;
    },
  };
}

function formatOrdinal(value: number): string {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${value}th`;
  }

  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

function formatMillis(ms: number): string {
  const totalSeconds = Math.max(0, ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const tenths = Math.floor((totalSeconds - Math.floor(totalSeconds)) * 10);
  return `${minutes}:${seconds.toString().padStart(2, '0')}.${tenths}`;
}
