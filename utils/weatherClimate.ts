import type { Language } from '../i18n';

export interface WeatherLocationOption {
    id: string;
    name: string;
    admin1?: string;
    country?: string;
    latitude: number;
    longitude: number;
    label: string;
}

export interface ClimatologyDataset {
    cacheKey: string;
    latitude: number;
    longitude: number;
    startYear: number;
    endYear: number;
    yearsSpan: string;
    /** Map of "MM-DD" -> multi-year average daily mean temperature (°C) */
    dailyAvgByMonthDay: Record<string, number>;
    fetchedAt: string;
}

export interface VegetationTemperatureSummary {
    /** Sum of multi-year average daily temperatures over the vegetation period (°C·days) */
    tSum: number;
    /** Average daily temperature over the vegetation period (°C) */
    avgDailyTemp: number;
    startDate: string;
    endDate: string;
    daysCount: number;
    yearsSpan: string;
    monthlyBreakdown: {
        month: number;
        days: number;
        avgTemp: number;
        tempSum: number;
    }[];
}

export const UKRAINE_WEATHER_PRESETS: WeatherLocationOption[] = [
    { id: 'ua-rivne', name: 'Рівне', admin1: 'Рівненська обл.', country: 'Україна', latitude: 50.6204, longitude: 26.237, label: 'Рівне, Рівненська обл.' },
    { id: 'ua-lutsk', name: 'Луцьк', admin1: 'Волинська обл.', country: 'Україна', latitude: 50.7472, longitude: 25.3254, label: 'Луцьк, Волинська обл.' },
    { id: 'ua-zhytomyr', name: 'Житомир', admin1: 'Житомирська обл.', country: 'Україна', latitude: 50.2547, longitude: 28.6587, label: 'Житомир, Житомирська обл.' },
    { id: 'ua-chernihiv', name: 'Чернігів', admin1: 'Чернігівська обл.', country: 'Україна', latitude: 51.4982, longitude: 31.2893, label: 'Чернігів, Чернігівська обл.' },
    { id: 'ua-lviv', name: 'Львів', admin1: 'Львівська обл.', country: 'Україна', latitude: 49.8397, longitude: 24.0297, label: 'Львів, Львівська обл.' },
    { id: 'ua-kyiv', name: 'Київ', admin1: 'Київська обл.', country: 'Україна', latitude: 50.4501, longitude: 30.5234, label: 'Київ, Київська обл.' },
    { id: 'ua-vinnytsia', name: 'Вінниця', admin1: 'Вінницька обл.', country: 'Україна', latitude: 49.2331, longitude: 28.4682, label: 'Вінниця, Вінницька обл.' },
    { id: 'ua-cherkasy', name: 'Черкаси', admin1: 'Черкаська обл.', country: 'Україна', latitude: 49.4444, longitude: 32.0598, label: 'Черкаси, Черкаська обл.' },
    { id: 'ua-poltava', name: 'Полтава', admin1: 'Полтавська обл.', country: 'Україна', latitude: 49.5883, longitude: 34.5514, label: 'Полтава, Полтавська обл.' },
    { id: 'ua-odesa', name: 'Одеса', admin1: 'Одеська обл.', country: 'Україна', latitude: 46.4825, longitude: 30.7233, label: 'Одеса, Одеська обл.' },
];

const CLIMATE_CACHE_STORAGE_KEY = 'agro-open-meteo-climate-cache-v1';
const CLIMATE_START_YEAR = 2021;
const CLIMATE_END_YEAR = 2025;
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days (multi-year historical archive is static)

const memoryCache = new Map<string, ClimatologyDataset>();

function makeCoordKey(lat: number, lon: number): string {
    return `${lat.toFixed(2)}_${lon.toFixed(2)}_${CLIMATE_START_YEAR}_${CLIMATE_END_YEAR}`;
}

function readLocalCache(cacheKey: string): ClimatologyDataset | null {
    const inMem = memoryCache.get(cacheKey);
    if (inMem) return inMem;
    if (typeof localStorage === 'undefined') return null;
    try {
        const raw = localStorage.getItem(CLIMATE_CACHE_STORAGE_KEY);
        if (!raw) return null;
        const map = JSON.parse(raw) as Record<string, ClimatologyDataset>;
        const entry = map?.[cacheKey];
        if (!entry || !entry.dailyAvgByMonthDay) return null;
        const age = Date.now() - new Date(entry.fetchedAt || 0).getTime();
        if (Number.isFinite(age) && age > CACHE_TTL_MS) return null;
        memoryCache.set(cacheKey, entry);
        return entry;
    } catch {
        return null;
    }
}

function writeLocalCache(dataset: ClimatologyDataset): void {
    memoryCache.set(dataset.cacheKey, dataset);
    if (typeof localStorage === 'undefined') return;
    try {
        const raw = localStorage.getItem(CLIMATE_CACHE_STORAGE_KEY);
        const map: Record<string, ClimatologyDataset> = raw ? JSON.parse(raw) : {};
        // Keep at most 15 cached locations so localStorage stays compact
        const keys = Object.keys(map);
        if (keys.length >= 15 && !map[dataset.cacheKey]) {
            keys.sort((a, b) =>
                String(map[a]?.fetchedAt || '').localeCompare(String(map[b]?.fetchedAt || ''))
            );
            delete map[keys[0]];
        }
        map[dataset.cacheKey] = dataset;
        localStorage.setItem(CLIMATE_CACHE_STORAGE_KEY, JSON.stringify(map));
    } catch {
        // Ignore storage quota errors
    }
}

/**
 * Searches settlements/cities using the free Open-Meteo Geocoding API (no API key required).
 */
export async function searchWeatherLocations(
    query: string,
    lang: Language = 'uk',
    signal?: AbortSignal
): Promise<WeatherLocationOption[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];

    const apiLang = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        trimmed
    )}&count=7&language=${apiLang}&format=json`;

    const res = await fetch(url, { signal });
    if (!res.ok) {
        throw new Error(`Open-Meteo Geocoding HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
        results?: Array<{
            id: number;
            name: string;
            admin1?: string;
            country?: string;
            latitude: number;
            longitude: number;
        }>;
    };

    const items = Array.isArray(json.results) ? json.results : [];
    return items.map((item) => {
        const parts = [item.name, item.admin1, item.country].filter(Boolean);
        return {
            id: String(item.id),
            name: item.name,
            admin1: item.admin1,
            country: item.country,
            latitude: item.latitude,
            longitude: item.longitude,
            label: parts.join(', '),
        };
    });
}

/**
 * Fetches 5-year historical daily mean temperatures (2021–2025) from the free
 * Open-Meteo Historical Weather Archive API and computes multi-year average
 * temperature for every calendar day ("MM-DD").
 */
export async function fetchMultiYearClimatology(
    latitude: number,
    longitude: number,
    signal?: AbortSignal
): Promise<ClimatologyDataset> {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new Error('Invalid coordinates');
    }

    const cacheKey = makeCoordKey(latitude, longitude);
    const cached = readLocalCache(cacheKey);
    if (cached) return cached;

    const url =
        `https://archive-api.open-meteo.com/v1/archive` +
        `?latitude=${encodeURIComponent(latitude.toFixed(4))}` +
        `&longitude=${encodeURIComponent(longitude.toFixed(4))}` +
        `&start_date=${CLIMATE_START_YEAR}-01-01` +
        `&end_date=${CLIMATE_END_YEAR}-12-31` +
        `&daily=temperature_2m_mean` +
        `&timezone=auto`;

    const res = await fetch(url, { signal });
    if (!res.ok) {
        throw new Error(`Open-Meteo Archive HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
        daily?: {
            time?: string[];
            temperature_2m_mean?: Array<number | null>;
        };
    };

    const times = json.daily?.time;
    const temps = json.daily?.temperature_2m_mean;
    if (!Array.isArray(times) || !Array.isArray(temps) || times.length === 0) {
        throw new Error('Open-Meteo returned no daily temperature records');
    }

    const accum: Record<string, { sum: number; count: number }> = {};
    for (let i = 0; i < times.length; i++) {
        const t = temps[i];
        const dateStr = times[i];
        if (typeof t !== 'number' || !Number.isFinite(t) || typeof dateStr !== 'string' || dateStr.length < 10) {
            continue;
        }
        const mmdd = dateStr.slice(5, 10); // "MM-DD"
        if (!accum[mmdd]) accum[mmdd] = { sum: 0, count: 0 };
        accum[mmdd].sum += t;
        accum[mmdd].count += 1;
    }

    const dailyAvgByMonthDay: Record<string, number> = {};
    for (const [mmdd, stat] of Object.entries(accum)) {
        if (stat.count > 0) {
            dailyAvgByMonthDay[mmdd] = Math.round((stat.sum / stat.count) * 100) / 100;
        }
    }

    const dataset: ClimatologyDataset = {
        cacheKey,
        latitude,
        longitude,
        startYear: CLIMATE_START_YEAR,
        endYear: CLIMATE_END_YEAR,
        yearsSpan: `${CLIMATE_START_YEAR}–${CLIMATE_END_YEAR}`,
        dailyAvgByMonthDay,
        fetchedAt: new Date().toISOString(),
    };

    writeLocalCache(dataset);
    return dataset;
}

function pad2(n: number): string {
    return n < 10 ? `0${n}` : String(n);
}

/**
 * Calculates T_sum (°C·days) over the crop vegetation window [sowingDate, sowingDate + vegetationDays - 1]
 * using the multi-year average daily mean temperatures from Open-Meteo.
 */
export function computeVegetationTemperatureSum(
    dataset: ClimatologyDataset,
    sowingDateStr: string,
    vegetationDays: number
): VegetationTemperatureSummary | null {
    const days = Math.round(vegetationDays);
    if (!sowingDateStr || !Number.isFinite(days) || days < 1 || days > 366) return null;

    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(sowingDateStr.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const startUtc = new Date(Date.UTC(year, month - 1, day));
    if (Number.isNaN(startUtc.getTime())) return null;

    let tSumRaw = 0;
    let totalRawTemp = 0;
    const monthBuckets = new Map<number, { days: number; sumTemp: number }>();

    let endUtc = startUtc;
    for (let i = 0; i < days; i++) {
        const cur = new Date(startUtc.getTime() + i * 86400000);
        endUtc = cur;
        const m = cur.getUTCMonth() + 1;
        const d = cur.getUTCDate();
        const key = `${pad2(m)}-${pad2(d)}`;
        // Fallback Feb 29 -> Feb 28 if missing
        const avgT =
            dataset.dailyAvgByMonthDay[key] ??
            (key === '02-29' ? dataset.dailyAvgByMonthDay['02-28'] : undefined) ??
            0;

        // Clamp negative winter days at 0 so frost days do not produce negative thermal sums
        const effectiveT = Math.max(0, avgT);
        tSumRaw += effectiveT;
        totalRawTemp += avgT;

        const bucket = monthBuckets.get(m) || { days: 0, sumTemp: 0 };
        bucket.days += 1;
        bucket.sumTemp += avgT;
        monthBuckets.set(m, bucket);
    }

    const endDate = `${endUtc.getUTCFullYear()}-${pad2(endUtc.getUTCMonth() + 1)}-${pad2(
        endUtc.getUTCDate()
    )}`;

    const monthlyBreakdown = Array.from(monthBuckets.entries()).map(([m, stat]) => ({
        month: m,
        days: stat.days,
        avgTemp: Math.round((stat.sumTemp / stat.days) * 10) / 10,
        tempSum: Math.round(Math.max(0, stat.sumTemp)),
    }));

    return {
        tSum: Math.round(tSumRaw),
        avgDailyTemp: Math.round((totalRawTemp / days) * 10) / 10,
        startDate: sowingDateStr.slice(0, 10),
        endDate,
        daysCount: days,
        yearsSpan: dataset.yearsSpan,
        monthlyBreakdown,
    };
}
