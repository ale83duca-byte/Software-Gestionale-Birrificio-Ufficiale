import type {
    BreweryData,
    KegFleetConfigItem,
    KegFleetFormat,
    KegMovementLog,
} from '../types';

export const STEEL_KEG_FORMATS: KegFleetFormat[] = [
    'FUSTO ACCIAIO 20L',
    'FUSTO ACCIAIO 24L',
    'FUSTO ACCIAIO 30L',
];

export const DEFAULT_KEG_FLEET_CONFIG_LIST: KegFleetConfigItem[] = [
    { formato: 'FUSTO ACCIAIO 20L', dotazioneTotale: 0, vuotiLavatiIniziali: 0, cauzioneUnitaria: 50 },
    { formato: 'FUSTO ACCIAIO 24L', dotazioneTotale: 0, vuotiLavatiIniziali: 0, cauzioneUnitaria: 50 },
    { formato: 'FUSTO ACCIAIO 30L', dotazioneTotale: 0, vuotiLavatiIniziali: 0, cauzioneUnitaria: 50 },
];

export const parseSteelKegFormatSafe = (format: string): KegFleetFormat | null => {
    const upper = (format || '').toUpperCase().trim();
    if (!upper.includes('ACCIAIO')) return null;
    if (upper.includes('20')) return 'FUSTO ACCIAIO 20L';
    if (upper.includes('24')) return 'FUSTO ACCIAIO 24L';
    if (upper.includes('30')) return 'FUSTO ACCIAIO 30L';
    return null;
};

export const parseKegDateToMs = (dateStr: string): number | null => {
    if (!dateStr) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        const ms = new Date(dateStr).getTime();
        return isNaN(ms) ? null : ms;
    }
    const parts = dateStr.split('/');
    if (parts.length === 3) {
        const [d, m, y] = parts.map(Number);
        if (!isNaN(d) && !isNaN(m) && !isNaN(y)) {
            return new Date(y, m - 1, d).getTime();
        }
    }
    return null;
};

export interface KegQueueBatch {
    date: string;
    ms: number;
    qty: number;
}

export interface SteelKegFleetState {
    fullInCellar: Record<KegFleetFormat, number>;
    outAtClients: Record<KegFleetFormat, number>;
    sporchiCount: Record<KegFleetFormat, number>;
    washedTotal: Record<KegFleetFormat, number>;
    fleetAdjTotal: Record<KegFleetFormat, number>;
    effectiveFleet: Record<KegFleetFormat, number>;
    clientQueues: Map<string, KegQueueBatch[]>;
    displayClientByKey: Map<string, string>;
    openClientBalances: Array<{
        normClient: string;
        cliente: string;
        formato: KegFleetFormat;
        quantita: number;
        oldestOpenDate: string;
        oldestOpenMs: number;
    }>;
}

/**
 * Motore unico condiviso per il calcolo dello stato fisico del Parco Fusti Inox.
 * Garantisce perfetta coerenza tra la schermata Parco Fusti, l'export Excel
 * e la procedura di apertura Nuovo Anno (`createNewYear`).
 */
export const computeSteelKegFleetState = (
    breweryData: BreweryData | null | undefined,
    fleetOverride?: KegFleetConfigItem[]
): SteelKegFleetState => {
    const savedCfg =
        fleetOverride && fleetOverride.length > 0
            ? fleetOverride
            : breweryData?.KEG_FLEET_CONFIG && breweryData.KEG_FLEET_CONFIG.length > 0
            ? breweryData.KEG_FLEET_CONFIG
            : DEFAULT_KEG_FLEET_CONFIG_LIST;

    const cfgByFormat = new Map<KegFleetFormat, KegFleetConfigItem>();
    STEEL_KEG_FORMATS.forEach(fmt => {
        const found = savedCfg.find(x => x.formato === fmt);
        cfgByFormat.set(
            fmt,
            found
                ? { ...found }
                : { formato: fmt, dotazioneTotale: 0, vuotiLavatiIniziali: 0, cauzioneUnitaria: 50 }
        );
    });

    // 1. Fusti pieni in cella (da giacenza iniziale + confezionamenti + movimenti)
    const lotFormatStock = new Map<string, { formato: KegFleetFormat; qty: number }>();
    if (breweryData) {
        (breweryData.BEER_WAREHOUSE_INITIAL || []).forEach(item => {
            const kf = parseSteelKegFormatSafe(item.formato);
            if (!kf) return;
            const key = `${item.lotto}|${kf}`;
            const cur = lotFormatStock.get(key) || { formato: kf, qty: 0 };
            cur.qty += item.quantita;
            lotFormatStock.set(key, cur);
        });
        (breweryData.CONFEZIONAMENTO || []).forEach(pkg => {
            const kf = parseSteelKegFormatSafe(pkg.FORMATO);
            if (!kf) return;
            const key = `${pkg.LOTTO_PROD}|${kf}`;
            const cur = lotFormatStock.get(key) || { formato: kf, qty: 0 };
            cur.qty += pkg.QTA_UNITA;
            lotFormatStock.set(key, cur);
        });
        (breweryData.BEER_MOVEMENTS || []).forEach(mov => {
            const kf = parseSteelKegFormatSafe(mov.formato);
            if (!kf) return;
            const key = `${mov.lotto}|${kf}`;
            const cur = lotFormatStock.get(key) || { formato: kf, qty: 0 };
            cur.qty += mov.quantita;
            lotFormatStock.set(key, cur);
        });
    }

    const fullInCellar: Record<KegFleetFormat, number> = {
        'FUSTO ACCIAIO 20L': 0,
        'FUSTO ACCIAIO 24L': 0,
        'FUSTO ACCIAIO 30L': 0,
    };
    lotFormatStock.forEach(({ formato, qty }) => {
        if (qty > 0) fullInCellar[formato] += qty;
    });

    // 2. Elaborazione cronologica dei movimenti KEG_LOGS (FIFO clienti + sporchi + lavaggi + rettifiche)
    const logs = [...(breweryData?.KEG_LOGS || [])];
    logs.sort((a, b) => (parseKegDateToMs(a.data) || 0) - (parseKegDateToMs(b.data) || 0));

    const clientQueues = new Map<string, KegQueueBatch[]>();
    const displayClientByKey = new Map<string, string>();
    const sporchiCount: Record<KegFleetFormat, number> = {
        'FUSTO ACCIAIO 20L': 0,
        'FUSTO ACCIAIO 24L': 0,
        'FUSTO ACCIAIO 30L': 0,
    };
    const washedTotal: Record<KegFleetFormat, number> = {
        'FUSTO ACCIAIO 20L': 0,
        'FUSTO ACCIAIO 24L': 0,
        'FUSTO ACCIAIO 30L': 0,
    };
    const fleetAdjTotal: Record<KegFleetFormat, number> = {
        'FUSTO ACCIAIO 20L': 0,
        'FUSTO ACCIAIO 24L': 0,
        'FUSTO ACCIAIO 30L': 0,
    };

    const deductFromQueue = (queueKey: string, amount: number): number => {
        if (amount <= 0) return 0;
        const q = clientQueues.get(queueKey);
        if (!q || q.length === 0) return amount;
        let rem = amount;
        while (rem > 0 && q.length > 0) {
            if (q[0].qty <= rem) {
                rem -= q[0].qty;
                q.shift();
            } else {
                q[0].qty -= rem;
                rem = 0;
            }
        }
        clientQueues.set(queueKey, q);
        return rem;
    };

    logs.forEach(log => {
        const fmt = log.formato;
        if (!STEEL_KEG_FORMATS.includes(fmt)) return;

        // Riporto iniziale dei fusti vuoti sporchi dal 31/12 dell'anno precedente:
        // incrementa SOLO sporchiCount senza scalare i saldi clienti già netti al 01/01.
        if (log.tipo === 'RIENTRO_VUOTO' && log.id && log.id.startsWith('KEG_CARRY_DIRTY_')) {
            if (log.quantita > 0) sporchiCount[fmt] += log.quantita;
            return;
        }

        if (log.tipo === 'CONSEGNA_CLIENTE' && log.cliente && log.quantita > 0) {
            const trimmed = log.cliente.trim();
            const normClient = trimmed.toUpperCase();
            const key = `${normClient}|${fmt}`;
            if (!displayClientByKey.has(key)) displayClientByKey.set(key, trimmed);
            const q = clientQueues.get(key) || [];
            q.push({
                date: log.data,
                ms: parseKegDateToMs(log.data) || Date.now(),
                qty: log.quantita,
            });
            clientQueues.set(key, q);
        } else if (log.tipo === 'RIENTRO_VUOTO' && log.quantita > 0) {
            sporchiCount[fmt] += log.quantita;
            let toDeduct = log.quantita;

            if (log.cliente && log.cliente.trim()) {
                const targetKey = `${log.cliente.trim().toUpperCase()}|${fmt}`;
                toDeduct = deductFromQueue(targetKey, toDeduct);
            }

            // Fallback 1: scala da "CLIENTI VARI / CONTO VENDITA" (fusti usciti da inventario)
            if (toDeduct > 0) {
                toDeduct = deductFromQueue(`CLIENTI VARI / CONTO VENDITA|${fmt}`, toDeduct);
            }

            // Fallback 2: scala FIFO dalle altre code clienti aperte per quel formato
            if (toDeduct > 0) {
                const openKeysForFmt = Array.from(clientQueues.entries())
                    .filter(([k, q]) => k.endsWith(`|${fmt}`) && q.length > 0)
                    .sort((a, b) => (a[1][0]?.ms || 0) - (b[1][0]?.ms || 0))
                    .map(([k]) => k);
                for (const k of openKeysForFmt) {
                    if (toDeduct <= 0) break;
                    toDeduct = deductFromQueue(k, toDeduct);
                }
            }
        } else if (log.tipo === 'LAVAGGIO_SANIFICAZIONE' && log.quantita > 0) {
            washedTotal[fmt] += log.quantita;
            sporchiCount[fmt] = Math.max(0, sporchiCount[fmt] - log.quantita);
        } else if (log.tipo === 'RETTIFICA_PARCO') {
            fleetAdjTotal[fmt] += log.quantita;
        }
    });

    const outAtClients: Record<KegFleetFormat, number> = {
        'FUSTO ACCIAIO 20L': 0,
        'FUSTO ACCIAIO 24L': 0,
        'FUSTO ACCIAIO 30L': 0,
    };
    const openClientBalances: SteelKegFleetState['openClientBalances'] = [];

    clientQueues.forEach((queue, key) => {
        const openQty = queue.reduce((s, item) => s + item.qty, 0);
        if (openQty <= 0) return;
        const sepIdx = key.lastIndexOf('|');
        const normClient = key.slice(0, sepIdx);
        const fmt = key.slice(sepIdx + 1) as KegFleetFormat;
        const displayClient = displayClientByKey.get(key) || normClient;
        outAtClients[fmt] += openQty;

        openClientBalances.push({
            normClient,
            cliente: displayClient,
            formato: fmt,
            quantita: openQty,
            oldestOpenDate: queue[0].date,
            oldestOpenMs: queue[0].ms,
        });
    });

    const effectiveFleet: Record<KegFleetFormat, number> = {
        'FUSTO ACCIAIO 20L': 0,
        'FUSTO ACCIAIO 24L': 0,
        'FUSTO ACCIAIO 30L': 0,
    };
    STEEL_KEG_FORMATS.forEach(fmt => {
        const cfg = cfgByFormat.get(fmt)!;
        effectiveFleet[fmt] = Math.max(0, cfg.dotazioneTotale + fleetAdjTotal[fmt]);
    });

    return {
        fullInCellar,
        outAtClients,
        sporchiCount,
        washedTotal,
        fleetAdjTotal,
        effectiveFleet,
        clientQueues,
        displayClientByKey,
        openClientBalances,
    };
};

/**
 * Costruisce la configurazione fusti e i log di apertura al 01/01 del nuovo anno
 * partendo dallo stato netto effettivo al 31/12 dell'anno precedente.
 */
export const buildCarryoverKegLogsAndConfig = (
    prevYearData: BreweryData,
    newYear: string,
    importFromYear: string
): { carriedFleetConfig: KegFleetConfigItem[]; carriedKegLogs: KegMovementLog[] } => {
    const prevState = computeSteelKegFleetState(prevYearData);
    const baseCfg =
        prevYearData.KEG_FLEET_CONFIG && prevYearData.KEG_FLEET_CONFIG.length > 0
            ? prevYearData.KEG_FLEET_CONFIG
            : DEFAULT_KEG_FLEET_CONFIG_LIST;

    const carriedFleetConfig: KegFleetConfigItem[] = STEEL_KEG_FORMATS.map(fmt => {
        const found = baseCfg.find(k => k.formato === fmt);
        const dotazioneBase = found?.dotazioneTotale ?? 0;
        const cauzione = found?.cauzioneUnitaria ?? 50;
        const effectiveDotazione = Math.max(0, dotazioneBase + prevState.fleetAdjTotal[fmt]);
        const vuotiLavati =
            effectiveDotazione > 0
                ? Math.max(
                      0,
                      effectiveDotazione -
                          prevState.fullInCellar[fmt] -
                          prevState.outAtClients[fmt] -
                          prevState.sporchiCount[fmt]
                  )
                : Math.max(0, (found?.vuotiLavatiIniziali ?? 0) + prevState.washedTotal[fmt]);

        return {
            formato: fmt,
            dotazioneTotale: effectiveDotazione,
            vuotiLavatiIniziali: vuotiLavati,
            cauzioneUnitaria: cauzione,
        };
    });

    const carriedKegLogs: KegMovementLog[] = [];

    // 1. Riporto saldi fusti presso clienti (identici a quelli mostrati al 31/12)
    prevState.openClientBalances.forEach((bal, idx) => {
        const cfg = carriedFleetConfig.find(c => c.formato === bal.formato);
        carriedKegLogs.push({
            id: `KEG_CARRY_OUT_${newYear}_${idx}`,
            data: `01/01/${newYear}`,
            tipo: 'CONSEGNA_CLIENTE',
            formato: bal.formato,
            quantita: bal.quantita,
            cliente: bal.cliente,
            cauzioneTotale: bal.quantita * (cfg?.cauzioneUnitaria || 0),
            note: `Saldo fusti a rendere riportato da anno ${importFromYear} (dal ${bal.oldestOpenDate})`,
        });
    });

    // 2. Riporto fusti vuoti sporchi in attesa di lavaggio (senza scalare i saldi clienti già netti!)
    STEEL_KEG_FORMATS.forEach((fmt, idx) => {
        const dirtyQty = prevState.sporchiCount[fmt];
        if (dirtyQty > 0) {
            carriedKegLogs.push({
                id: `KEG_CARRY_DIRTY_${newYear}_${idx}`,
                data: `01/01/${newYear}`,
                tipo: 'RIENTRO_VUOTO',
                formato: fmt,
                quantita: dirtyQty,
                note: `Fusti vuoti sporchi da lavare riportati da anno ${importFromYear}`,
            });
        }
    });

    return { carriedFleetConfig, carriedKegLogs };
};
