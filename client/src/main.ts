import Phaser from 'phaser';
import { STARTING_COINS } from '@shared/constants';
import { SERVER_URL, USE_MOCK } from './env';
import { BootScene } from './scenes/BootScene';
import { FarmScene } from './scenes/FarmScene';
import { LoginScene } from './scenes/LoginScene';

console.log('[Farma w mieście] STARTING_COINS:', STARTING_COINS, {
  SERVER_URL,
  USE_MOCK,
});

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  width: 960,
  height: 540,
  backgroundColor: '#14331d',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, LoginScene, FarmScene],
};

new Phaser.Game(config);