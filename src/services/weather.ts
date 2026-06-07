import { fetchWithTimeout } from "./fetch-utils";

export async function getWeatherData(location: string) {
  try {
    const geoRes = await fetchWithTimeout(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=es`);
    const geoData = await geoRes.json();
    if (!geoData.results || geoData.results.length === 0) {
      return null;
    }
    const { latitude, longitude, name, country } = geoData.results[0];
    
    const weatherRes = await fetchWithTimeout(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,is_day,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m`);
    const weatherData = await weatherRes.json();
    
    const current = weatherData.current;
    
    let condition = 'Despejado';
    if (current.weather_code >= 1 && current.weather_code <= 3) condition = 'Nublado';
    if (current.weather_code === 45 || current.weather_code === 48) condition = 'Niebla';
    if (current.weather_code >= 51 && current.weather_code <= 67) condition = 'Lluvia';
    if (current.weather_code >= 71 && current.weather_code <= 77) condition = 'Nieve';
    if (current.weather_code >= 80 && current.weather_code <= 82) condition = 'Lluvia Fuerte';
    if (current.weather_code >= 95) condition = 'Tormenta';
    
    return {
      location: `${name}, ${country}`,
      temperature: current.temperature_2m,
      humidity: current.relative_humidity_2m,
      wind: current.wind_speed_10m,
      condition
    };
  } catch (error) {
    console.error('Error fetching weather:', error);
    return null;
  }
}
