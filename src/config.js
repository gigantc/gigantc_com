/**
 * Centralized Configuration
 * All API endpoints, intervals, cache settings, and display constants
 */

//////////////////////////////////////
// API ENDPOINTS
export const API = {
  WEATHER: 'https://api.open-meteo.com/v1/forecast',
  WEATHER_TIMEOUT: 8000, // 8 seconds
  TODAY: 'https://today.zenquotes.io/api',
  // slow feeds are dropped after this instead of holding up the page
  FEED_TIMEOUT: 5000, // 5 seconds
  // the proxy trims feeds to this many items before sending them (some podcast feeds are 15MB+)
  FEED_ITEM_LIMIT: 50,
};

//////////////////////////////////////
// UPDATE INTERVALS (in milliseconds)
export const INTERVALS = {
  WEATHER_REFRESH: 30 * 60 * 1000, // 30 minutes
  MOON_REFRESH: 60 * 60 * 1000, // 1 hour
  TODAY_ROTATION: 19500, // 19.5 seconds
  FADE_DURATION: 500, // 0.5 seconds
};

//////////////////////////////////////
// DISPLAY SETTINGS
export const DISPLAY = {
  FEED_ITEMS_PER_PAGE: 6,
  DOOMSCROLL_MAX_ITEMS_PER_SOURCE: 6,
  // newest stories kept per feed; keeps the story cache under the localStorage quota
  DOOMSCROLL_MAX_STORIES_PER_FEED: 50,
};

//////////////////////////////////////
// CACHE SETTINGS
export const CACHE = {
  // Cache duration
  FEEDS_DURATION: 24 * 60 * 60 * 1000, // 24 hours

  // Cache keys for localStorage
  KEYS: {
    FEEDS_CACHE: 'hello-again-feeds-cache',
    FEEDS_TIMESTAMP: 'hello-again-feeds-timestamp',
    FEEDS_NEEDS_REFRESH: 'hello-again-feeds-needs-refresh',
    DOOMSCROLL_CACHE: 'hello-again-doomscroll-cache',
    DOOMSCROLL_TIMESTAMP: 'hello-again-doomscroll-timestamp',
    DOOMSCROLL_VERSION: 'hello-again-doomscroll-version',
    TODAY_CACHE: 'hello-again-today-cache',
    TODAY_EVENTS: 'hello-again-today-cache',
    TODAY_DATE: 'hello-again-today-date',
    WEATHER_LOCATION: 'hello-again-weather-location',
  },
};

//////////////////////////////////////
// RSS FEED PROXY
// Cloudflare Worker that handles CORS for RSS feeds
const PROXY_URL = 'https://gigantccom.dan-91d.workers.dev/';

/**
 * Generate proxy URL for RSS feed
 * @param {string} feedUrl - The RSS feed URL to proxy
 * @param {number} [limit] - Optional max items; the proxy trims RSS/Atom feeds to this
 * @returns {string} - The proxied URL
 */
export const getProxyUrl = (feedUrl, limit) => {
  const base = `${PROXY_URL}?url=${encodeURIComponent(feedUrl)}`;
  return limit ? `${base}&limit=${limit}` : base;
};
