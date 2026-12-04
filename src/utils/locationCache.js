// localStorage service for the last known weather location
// Lets weather load immediately from the saved spot while a fresh
// location fix happens in the background

import { CACHE } from '@/config';

const CACHE_KEY = CACHE.KEYS.WEATHER_LOCATION;


//////////////////////////////////////
// GET CACHED LOCATION
export const getCachedLocation = () => {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (!cached) return null;

    const { latitude, longitude } = JSON.parse(cached);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

    return { latitude, longitude };
  } catch (error) {
    console.error('Error reading weather location from cache:', error);
    return null;
  }
};


//////////////////////////////////////
// SAVE LOCATION TO CACHE
export const setCachedLocation = ({ latitude, longitude }) => {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ latitude, longitude }));
    return true;
  } catch (error) {
    console.error('Error saving weather location to cache:', error);
    return false;
  }
};
