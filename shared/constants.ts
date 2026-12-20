export const PROTOCOL_VERSION = 1;

export const STARTING_COINS = 100;
export const STARTING_PLOT_COUNT = 6;
export const STARTING_INVENTORY: Record<string, number> = { seed_carrot: 5 };

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
export const PASSWORD_MIN_LENGTH = 8;
// --- Świat i ruch (Etap 2) ---
export const FARM_WORLD = { width: 960, height: 540 } as const;
export const FARM_SPAWN = { x: 480, y: 450 } as const;
export const PLAYER_SPEED = 180; // jednostek świata na sekundę
export const MOVE_TICK_HZ = 15; // kroki symulacji i migawki na serwerze
export const INTERACT_RANGE = 100; // maks. odległość od środka pola do wykonania akcji
export const INTERACT_RANGE_TOLERANCE = 25; // zapas po stronie serwera (opóźnienia sieci)
export const WALK_STOP_DISTANCE = 70; // jak blisko pola zatrzymuje się postać po kliknięciu