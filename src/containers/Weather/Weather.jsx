import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import Loader from '@/components/Loader/Loader';
import { weatherCodeHeadlines } from './weatherCodeDescriptions';
import { API, INTERVALS } from '@/config';
import { getCachedLocation, setCachedLocation } from '@/utils/locationCache';
import Sunrise from '@/assets/wi-sunrise.svg?react';
import Sunset from '@/assets/wi-sunset.svg?react';
import High from '@/assets/wi-thermometer.svg?react';
import Low from '@/assets/wi-thermometer-exterior.svg?react';
import './Weather.scss';

// 360 degrees divided by 16 directions (last value repeats N for wrap-around)
const WIND_DIRECTIONS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW', 'N'];

// Without a timeout the browser waits forever if the OS location service stalls.
// Weather doesn't need a precise fix, so a position up to an hour old is reused
// instead of waking the GPS on every load.
const GEO_OPTIONS = { timeout: 15000, maximumAge: 60 * 60 * 1000 };
const GEO_MAX_RETRIES = 3;

// A fresh fix closer than this to the saved location doesn't trigger a refetch
const MOVE_THRESHOLD_KM = 5;

// Keyed by GeolocationPositionError.code
const GEO_ERRORS = {
  1: 'Location access is blocked for this site. Allow location in your browser settings, then reload.',
  2: 'Your location is unavailable. Check that Location Services is on for your browser. If it is, try resetting this site\'s location permission.',
  3: 'Finding your location timed out. Check your browser\'s location settings, then reload.',
};
const GEO_UNSUPPORTED = 'This browser doesn\'t support location, so weather can\'t load.';


//////////////////////////////////////
// CONVERSIONS
const toFahrenheit = (celsius) => ((celsius * 9) / 5 + 32).toFixed(1);
const toMPH = (kmh) => (kmh * 0.621371).toFixed(1);
const toCardinal = (degrees) => WIND_DIRECTIONS[Math.round((degrees % 360) / 22.5)];
const formatTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const toInHg = (hPa) => hPa / 33.8639;

const pressureTrend = (deltaInHg) => {
  if (deltaInHg > 0.02) return 'rising';
  if (deltaInHg < -0.02) return 'falling';
  return 'steady';
};

const humidityCategory = (humidity) => {
  if (humidity < 30) return 'low';
  if (humidity < 60) return 'comfortable';
  if (humidity < 70) return 'moderate';
  return 'high';
};

// Great-circle distance (haversine)
const distanceKm = (a, b) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

const Weather = () => {
  const [weatherData, setWeatherData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  // true when the weather shown is for the saved location because a fresh fix failed
  const [usingSavedLocation, setUsingSavedLocation] = useState(false);
  const geoRetries = useRef(0);
  // coordinates the current weather was fetched for; null until the first fetch
  const coordsRef = useRef(null);

  //////////////////////////////////////
  // WEATHER FETCHING
  // weather icons here: https://erikflowers.github.io/weather-icons/
  const fetchWeather = async ({ latitude, longitude }) => {
    coordsRef.current = { latitude, longitude };
    // true once a newer fetch for a different spot has started
    const isStale = () => coordsRef.current.latitude !== latitude || coordsRef.current.longitude !== longitude;
    try {
      const response = await axios.get(
        `${API.WEATHER}?latitude=${latitude}&longitude=${longitude}&current_weather=true&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,wind_gusts_10m_max&hourly=surface_pressure,relative_humidity_2m&past_hours=3&forecast_hours=1&timezone=auto`,
        { timeout: API.WEATHER_TIMEOUT }
      );

      if (isStale()) return;

      const { temperature, windspeed, winddirection, weathercode, time: currentTime } = response.data.current_weather;
      const daily = response.data.daily;
      const hourly = response.data.hourly;

      // Find the hourly index closest to the current_weather timestamp
      const currentHourIdx = Math.max(0, hourly.time.findIndex((t) => t === currentTime));
      const pastHourIdx = Math.max(0, currentHourIdx - 3);
      const pressureHpaNow = hourly.surface_pressure[currentHourIdx];
      const pressureHpaPast = hourly.surface_pressure[pastHourIdx];
      const pressureInHgNow = toInHg(pressureHpaNow);
      const pressureDeltaInHg = toInHg(pressureHpaNow - pressureHpaPast);
      const humidity = hourly.relative_humidity_2m[currentHourIdx];

      setWeatherData({
        currentTempF: toFahrenheit(temperature),
        highTempF: toFahrenheit(daily.temperature_2m_max[0]),
        lowTempF: toFahrenheit(daily.temperature_2m_min[0]),
        weatherCode: weathercode,
        windSpeedMph: toMPH(windspeed),
        windDirection: toCardinal(winddirection),
        windGustsMph: daily.wind_gusts_10m_max[0] ? toMPH(daily.wind_gusts_10m_max[0]) : 'N/A',
        sunrise: formatTime(daily.sunrise[0]),
        sunset: formatTime(daily.sunset[0]),
        pressureInHg: pressureInHgNow.toFixed(2),
        pressureTrend: pressureTrend(pressureDeltaInHg),
        humidity: Math.round(humidity),
        humidityCategory: humidityCategory(humidity),
      });
      setError(null);
    } catch (err) {
      console.error('Error fetching weather data:', err);
      if (!isStale()) setError('Unable to fetch weather data.');
    } finally {
      if (!isStale()) setLoading(false);
    }
  };

  //////////////////////////////////////
  // LOCATION FETCHING
  const getLocation = () => {
    if (!('geolocation' in navigator)) {
      console.error('Geolocation is not supported by this browser.');
      setError(GEO_UNSUPPORTED);
      setLoading(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        geoRetries.current = 0;
        setUsingSavedLocation(false);
        const fresh = { latitude: coords.latitude, longitude: coords.longitude };
        setCachedLocation(fresh);

        // Weather already showing for roughly this spot: nothing to refetch
        if (coordsRef.current && distanceKm(coordsRef.current, fresh) < MOVE_THRESHOLD_KM) return;
        fetchWeather(fresh);
      },
      (err) => {
        // Weather is already showing from the saved location, so a failed
        // background fix gets a quiet note instead of an error
        if (coordsRef.current) {
          console.warn('Background location check failed:', err.code, err.message);
          setUsingSavedLocation(true);
          return;
        }

        const retryable = err.code === err.TIMEOUT || err.code === err.POSITION_UNAVAILABLE;
        if (retryable && geoRetries.current < GEO_MAX_RETRIES) {
          geoRetries.current += 1;
          console.warn(`Retrying to get location (${geoRetries.current}/${GEO_MAX_RETRIES})...`);
          setTimeout(getLocation, 5000);
          return;
        }

        // Out of retries or permission denied: surface it instead of spinning forever.
        // Reset so the next scheduled refresh gets a fresh set of retries.
        console.error('Error getting location:', err.code, err.message);
        geoRetries.current = 0;
        setError(GEO_ERRORS[err.code] || 'Unable to get your location.');
        setLoading(false);
      },
      GEO_OPTIONS
    );
  };

  // Show weather for the last known spot right away, then confirm the
  // location in the background
  const refresh = () => {
    const known = coordsRef.current || getCachedLocation();
    if (known) fetchWeather(known);
    getLocation();
  };


  //////////////////////////////////////
  // RUN-TIME
  useEffect(() => {
    refresh();
    // Update the weather every 30 minutes
    const interval = setInterval(refresh, INTERVALS.WEATHER_REFRESH);
    return () => clearInterval(interval);
  }, []);

  const headline = weatherData
    ? weatherCodeHeadlines[weatherData.weatherCode] || 'Look Outside'
    : '';


  //////////////////////////////////////
  // RENDER
  return (
    <section className="weather">
      {loading ? (
        <Loader />
      ) : (
        <div className="box">
          {error && <p className="error">{error}</p>}
          {weatherData && (
            <div className="text">
              <div className="currentTemp">{weatherData.currentTempF}°</div>
              <div className="headline">{headline}</div>
              <div className="wind">
                Wind <strong>{weatherData.windDirection}</strong> at <strong>{weatherData.windSpeedMph} mph</strong> gusting to <strong>{weatherData.windGustsMph} mph</strong>.
              </div>
              <div className="pressureHumidity">
                Pressure <strong>{weatherData.pressureInHg} inHg</strong> {weatherData.pressureTrend} · Humidity <strong>{weatherData.humidity}%</strong> ({weatherData.humidityCategory})
              </div>
              <div className="dataRow">
                <span>
                  <Sunrise className="icon" />
                  <h6>sunrise</h6>
                  <p>{weatherData.sunrise}</p>
                </span>
                <span>
                  <Sunset className="icon" />
                  <h6>sunset</h6>
                  <p>{weatherData.sunset}</p>
                </span>
                <span>
                  <High className="icon" />
                  <h6>High:</h6>
                  <p>{weatherData.highTempF}°F</p>
                </span>
                <span>
                  <Low className="icon" />
                  <h6>Low:</h6>
                  <p>{weatherData.lowTempF}°F</p>
                </span>
              </div>
            </div>
          )}
          {weatherData && usingSavedLocation && (
            <p className="note">Showing weather for your last known location.</p>
          )}
        </div>
      )}
    </section>
  );
};

export default Weather;
