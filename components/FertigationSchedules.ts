import type { GrowthStageKey } from '../types';

export type { GrowthStageKey };

export const GROWTH_STAGE_KEYS: GrowthStageKey[] = [
    'vegetative',
    'flowering_fruiting',
    'head_formation',
    'bulb_formation',
    'root_formation',
    'tuber_formation',
    'rosette_formation',
    'ripening',
];

export function isValidGrowthStage(val: unknown): val is GrowthStageKey {
    return typeof val === 'string' && GROWTH_STAGE_KEYS.includes(val as GrowthStageKey);
}

export function inferDefaultGrowthStage(weekIndex: number, totalWeeks: number): GrowthStageKey {
    if (totalWeeks <= 1) return 'vegetative';
    const ratio = weekIndex / totalWeeks;
    if (ratio < 0.36) return 'vegetative';
    if (ratio < 0.78) return 'flowering_fruiting';
    return 'ripening';
}

export function getGrowthStageLabel(
    stage: GrowthStageKey | undefined,
    lang: string
): string {
    const resolved: GrowthStageKey = stage || 'vegetative';
    if (lang === 'uk') {
        if (resolved === 'vegetative') return 'Вегетативний ріст';
        if (resolved === 'flowering_fruiting') return 'Цвітіння-плодоношення';
        if (resolved === 'head_formation') return 'Формування качана';
        if (resolved === 'bulb_formation') return 'Формування цибулини';
        if (resolved === 'root_formation') return 'Формування коренеплоду';
        if (resolved === 'tuber_formation') return 'Формування бульб';
        if (resolved === 'rosette_formation') return 'Формування розетки';
        return 'Дозрівання';
    }
    if (lang === 'es') {
        if (resolved === 'vegetative') return 'Crecimiento vegetativo';
        if (resolved === 'flowering_fruiting') return 'Floración-fructificación';
        if (resolved === 'head_formation') return 'Formación de cabeza';
        if (resolved === 'bulb_formation') return 'Formación de bulbo';
        if (resolved === 'root_formation') return 'Formación de raíz';
        if (resolved === 'tuber_formation') return 'Formación de tubérculos';
        if (resolved === 'rosette_formation') return 'Formación de roseta';
        return 'Maduración';
    }
    if (resolved === 'vegetative') return 'Vegetative growth';
    if (resolved === 'flowering_fruiting') return 'Flowering & fruiting';
    if (resolved === 'head_formation') return 'Head formation';
    if (resolved === 'bulb_formation') return 'Bulb formation';
    if (resolved === 'root_formation') return 'Root formation';
    if (resolved === 'tuber_formation') return 'Tuber formation';
    if (resolved === 'rosette_formation') return 'Rosette formation';
    return 'Ripening';
}

export function getGrowthStageBadgeClass(stage: GrowthStageKey | undefined): string {
    const resolved: GrowthStageKey = stage || 'vegetative';
    if (resolved === 'vegetative') {
        return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70';
    }
    if (resolved === 'ripening') {
        return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70';
    }
    return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70';
}

type ScheduleDistributionRow = {
    N: number;
    P: number;
    K: number;
    Ca: number;
    Mg: number;
    phase: GrowthStageKey;
};

type Schedule = {
    weeks: number[];
    distribution: ScheduleDistributionRow[];
};

function repeatRow(
    count: number,
    row: Omit<ScheduleDistributionRow, 'phase'>,
    phases: GrowthStageKey[]
): ScheduleDistributionRow[] {
    return Array.from({ length: count }, (_, idx) => ({
        ...row,
        phase: phases[idx] ?? phases[phases.length - 1] ?? 'flowering_fruiting',
    }));
}

export const FERTIGATION_SCHEDULES: Record<string, Schedule> = {
    tomato: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // Week 1
            { N: 0.1, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // Week 2
            { N: 0.1, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // Week 3
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // Week 4
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'flowering_fruiting' }, // Week 5
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // Week 6
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // Week 7
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // Week 8
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // Week 9
            { N: 0, P: 0, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'ripening' }, // Week 10
            { N: 0, P: 0, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'ripening' }, // Week 11
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' }, // Week 12
        ],
    },
    pepper: {
        weeks: Array.from({ length: 16 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W1
            { N: 0.05, P: 0.05, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W2
            { N: 0.05, P: 0.1, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W3
            { N: 0.1, P: 0.15, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W4
            { N: 0.1, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W5
            { N: 0.1, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'flowering_fruiting' }, // W6
            { N: 0.2, P: 0.2, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W7
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W8
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W9
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W10
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W11
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W12
            ...repeatRow(4, { N: 0, P: 0, K: 0.05, Ca: 0.05, Mg: 0.05 }, ['ripening']), // W13-16
        ],
    },
    eggplant: {
        weeks: Array.from({ length: 16 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W1
            { N: 0.05, P: 0.1, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W2
            { N: 0.05, P: 0.1, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W3
            { N: 0.1, P: 0.15, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W4
            { N: 0.1, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W5
            { N: 0.1, P: 0.2, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'flowering_fruiting' }, // W6
            { N: 0.2, P: 0.2, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W7
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W8
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' }, // W9
            ...repeatRow(3, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['flowering_fruiting']), // W10-12
            ...repeatRow(4, { N: 0, P: 0, K: 0.05, Ca: 0.05, Mg: 0.05 }, ['ripening']), // W13-16
        ],
    },
    onion: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W1
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W2
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W3
            { N: 0.15, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' }, // W4
            ...repeatRow(4, { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['bulb_formation']), // W5-8
            { N: 0.1, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' }, // W9
            { N: 0.05, P: 0.05, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' }, // W10
            ...repeatRow(2, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']), // W11-12
        ],
    },
    cucumber: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W1
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W2
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W3
            ...repeatRow(7, { N: 0.1, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['flowering_fruiting']), // W4-10
            ...repeatRow(2, { N: 0.1, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']), // W11-12
        ],
    },
    squash: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' }, // W1
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W2
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' }, // W3
            ...repeatRow(7, { N: 0.1, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['flowering_fruiting']), // W4-10
            ...repeatRow(2, { N: 0.1, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']), // W11-12
        ],
    },
    watermelon: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    melon: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    pumpkin: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    cabbage60: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'head_formation' },
            { N: 0.2, P: 0.25, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    cabbage80: {
        weeks: Array.from({ length: 10 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'head_formation' },
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
        ],
    },
    cauliflower60: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'head_formation' },
            { N: 0.2, P: 0.25, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    broccoli60: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'head_formation' },
            { N: 0.2, P: 0.25, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    kohlrabi: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'head_formation' },
            { N: 0.2, P: 0.25, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    carrot: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.15, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            ...repeatRow(4, { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['root_formation']),
            { N: 0.1, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'root_formation' },
            { N: 0.05, P: 0.05, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            ...repeatRow(2, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']),
        ],
    },
    beets: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.15, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            ...repeatRow(4, { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['root_formation']),
            { N: 0.1, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'root_formation' },
            { N: 0.05, P: 0.05, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            ...repeatRow(2, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']),
        ],
    },
    potato: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'tuber_formation' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'tuber_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'tuber_formation' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    potato70: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'tuber_formation' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'tuber_formation' },
            { N: 0.2, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'tuber_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'ripening' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
        ],
    },
    iceberg: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.2, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.4, P: 0.4, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.4, P: 0.4, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.3, Ca: 0.3, Mg: 0.3, phase: 'ripening' },
            { N: 0, P: 0, K: 0.3, Ca: 0.3, Mg: 0.3, phase: 'ripening' },
        ],
    },
    romaine: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.2, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.4, P: 0.4, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.4, P: 0.4, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'rosette_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'rosette_formation' },
            { N: 0, P: 0, K: 0.3, Ca: 0.3, Mg: 0.3, phase: 'ripening' },
            { N: 0, P: 0, K: 0.3, Ca: 0.3, Mg: 0.3, phase: 'ripening' },
        ],
    },
    celery: {
        weeks: Array.from({ length: 16 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.1, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.1, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.1, P: 0.15, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.1, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.1, P: 0.2, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'root_formation' },
            { N: 0.2, P: 0.2, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'root_formation' },
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'root_formation' },
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'root_formation' },
            ...repeatRow(3, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['root_formation']),
            ...repeatRow(4, { N: 0, P: 0, K: 0.05, Ca: 0.05, Mg: 0.05 }, ['ripening']),
        ],
    },
    leek: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.15, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            ...repeatRow(4, { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['bulb_formation']),
            { N: 0.1, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' },
            { N: 0.05, P: 0.05, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            ...repeatRow(2, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']),
        ],
    },
    Brussels: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.15, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            ...repeatRow(4, { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['head_formation']),
            { N: 0.1, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'head_formation' },
            { N: 0.05, P: 0.05, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            ...repeatRow(2, { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1 }, ['ripening']),
        ],
    },
    kale: {
        weeks: Array.from({ length: 10 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'head_formation' },
            { N: 0.2, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'head_formation' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
        ],
    },
    sweetcorn: {
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.2, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.3, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0.2, P: 0.25, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'flowering_fruiting' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
            { N: 0, P: 0, K: 0.25, Ca: 0.25, Mg: 0.25, phase: 'ripening' },
        ],
    },
    tomatoGreenhouse: {
        weeks: Array.from({ length: 16 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.06, P: 0.12, K: 0.04, Ca: 0.04, Mg: 0.04, phase: 'vegetative' },
            { N: 0.06, P: 0.12, K: 0.04, Ca: 0.04, Mg: 0.04, phase: 'vegetative' },
            { N: 0.08, P: 0.12, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.08, P: 0.12, K: 0.06, Ca: 0.06, Mg: 0.06, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.08, K: 0.07, Ca: 0.07, Mg: 0.07, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.08, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.07, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.07, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.06, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'ripening' },
            { N: 0.05, P: 0, K: 0.06, Ca: 0.06, Mg: 0.06, phase: 'ripening' },
            { N: 0.04, P: 0, K: 0.06, Ca: 0.06, Mg: 0.06, phase: 'ripening' },
            { N: 0.03, P: 0, K: 0.06, Ca: 0.06, Mg: 0.06, phase: 'ripening' },
        ],
    },
    cucumberGreenhouse: {
        weeks: Array.from({ length: 14 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.1, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.05, P: 0.1, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.08, P: 0.08, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.08, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.08, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.08, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.08, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.09, P: 0.08, K: 0.09, Ca: 0.09, Mg: 0.09, phase: 'flowering_fruiting' },
            { N: 0.09, P: 0.08, K: 0.09, Ca: 0.09, Mg: 0.09, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'flowering_fruiting' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'ripening' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'ripening' },
            { N: 0.08, P: 0.06, K: 0.08, Ca: 0.08, Mg: 0.08, phase: 'ripening' },
        ],
    },
    greenOnion: {
        weeks: [1, 2, 3, 4, 5, 6, 7],
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.15, P: 0.2, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            { N: 0.2, P: 0.2, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'vegetative' },
            { N: 0.25, P: 0.2, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'bulb_formation' },
            { N: 0.2, P: 0.2, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'bulb_formation' },
            { N: 0.15, P: 0.15, K: 0.2, Ca: 0.2, Mg: 0.2, phase: 'ripening' },
            { N: 0.05, P: 0.05, K: 0.15, Ca: 0.15, Mg: 0.15, phase: 'ripening' },
        ],
    },
    garlic: {
        weeks: Array.from({ length: 12 }, (_, i) => i + 1),
        distribution: [
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.05, P: 0.05, K: 0.05, Ca: 0.05, Mg: 0.05, phase: 'vegetative' },
            { N: 0.15, P: 0.1, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'vegetative' },
            { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' },
            { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' },
            { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' },
            { N: 0.15, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' },
            { N: 0.1, P: 0.15, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'bulb_formation' },
            { N: 0.05, P: 0.05, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
            { N: 0, P: 0, K: 0.1, Ca: 0.1, Mg: 0.1, phase: 'ripening' },
        ],
    },
};
