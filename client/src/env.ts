const rawServerUrl = import.meta.env.VITE_SERVER_URL;

export const SERVER_URL: string =
  typeof rawServerUrl === 'string' && rawServerUrl.length > 0
    ? rawServerUrl
    : 'http://localhost:3000';

export const USE_MOCK: boolean = import.meta.env.VITE_USE_MOCK === 'true';