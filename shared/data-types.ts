export interface ItemDef {
  id: string;
  name: string;
  buyPrice: number | null;   // cena w sklepie NPC, null = nie do kupienia
  sellPrice: number | null;  // cena skupu NPC, null = nie do sprzedania
}

export interface CropDef {
  id: string;
  name: string;
  seedItemId: string;
  yieldItemId: string;
  yieldQty: number;
  stages: number;               // liczba etapów wzrostu
  stageDurationsMs: number[];   // długość każdego etapu, length === stages
}