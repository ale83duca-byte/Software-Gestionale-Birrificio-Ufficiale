import type {
    BeerMovement,
    BeerStockItem,
    BreweryData,
    BrewHeader,
    Movement,
    PackagingData,
    TechGasCode,
} from '../types';
import { TIPOLOGIE_PRODOTTI } from '../constants';
import {
    computeBrewGasMcForYearTank,
    getEffectiveBreweryProfile,
    getEffectiveGasTankConfig,
    getEffectiveTechGasConfig,
    isInternalOwner,
} from '../services/dataService';
import {
    computeCleanSalesAndWaste,
    computeDualLocationBeerStock,
    getUnitLiters,
} from './beerStockEngine';
import { triggerA4PrintHtml } from './erpPrintAndXml';
import {
    loadIngredientMergePreferences,
    normalizeIngredientCategory,
    type ConfirmedIngredientMergeGroup,
} from './ingredientGroupingEngine';

const MONTH_SHORT = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

const escapeHtml = (val: string | number | undefined | null): string => {
    if (val === undefined || val === null) return '';
    return String(val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

const parseNum = (val: string | number | undefined | null): number => {
    if (typeof val === 'number') return isFinite(val) ? val : 0;
    if (!val) return 0;
    const n = parseFloat(String(val).replace(',', '.'));
    return isFinite(n) ? n : 0;
};

const round1 = (n: number): number => Math.round(((n || 0) + Number.EPSILON) * 10) / 10;
const round2 = (n: number): number => Math.round(((n || 0) + Number.EPSILON) * 100) / 100;

const fmtNum = (n: number, decimals = 1): string => {
    const val = isFinite(n) ? n : 0;
    return val.toLocaleString('it-IT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
};

const fmtInt = (n: number): string => Math.round(isFinite(n) ? n : 0).toLocaleString('it-IT');

const fmtHl = (liters: number): string => fmtNum(liters / 100, 2);

const parseItDate = (dateStr: string | undefined): Date => {
    if (!dateStr) return new Date(1970, 0, 1);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        const d = new Date(dateStr);
        return isNaN(d.getTime()) ? new Date(1970, 0, 1) : d;
    }
    const parts = dateStr.split('/');
    if (parts.length === 3) {
        const [d, m, y] = parts.map(Number);
        if (!isNaN(d) && !isNaN(m) && !isNaN(y)) {
            return new Date(y, m - 1, d);
        }
    }
    return new Date(1970, 0, 1);
};

const getEffectiveSalesMovementDate = (mov: BeerMovement): Date => {
    let d = parseItDate(mov.data);
    if (mov.relatedDocId && mov.relatedDocId.startsWith('INVENTORY_INV_')) {
        if (
            !mov.relatedDocId.includes('CHIUSURA') &&
            !mov.relatedDocId.includes('END') &&
            !mov.relatedDocId.startsWith('INVENTORY_INV_KEGS_')
        ) {
            const parts = mov.relatedDocId.replace('INVENTORY_INV_', '').split('_');
            if (parts.length >= 2) {
                const invYear = parseInt(parts[0], 10);
                const invMonth = parseInt(parts[1], 10);
                if (d.getFullYear() === invYear && d.getMonth() === invMonth - 1) {
                    d = new Date(invYear, invMonth - 1, 0);
                }
            }
        }
    }
    return d;
};

const getCategoryUnit = (cat: string): { label: string; decimals: number } => {
    const upper = (cat || '').toUpperCase().trim();
    if (upper === 'MALTI') return { label: 'kg', decimals: 2 };
    if (upper === 'LUPPOLI') return { label: 'kg', decimals: 2 };
    if (upper === 'LIEVITI') return { label: 'kg / pz', decimals: 2 };
    if (upper === 'ADDITIVI') return { label: 'kg / L', decimals: 2 };
    if (upper === 'SANIFICANTI') return { label: 'L / kg', decimals: 2 };
    if (upper === 'BOTTIGLIE' || upper === 'TAPPI' || upper === 'CARTONI' || upper === 'FUSTI' || upper === 'ETICHETTE') {
        return { label: 'pz', decimals: 0 };
    }
    return { label: 'unità', decimals: 2 };
};

const classifyFormatMacro = (format: string): string => {
    const u = (format || '').toUpperCase();
    if (u.includes('ACCIAIO')) return 'Fusto Inox';
    if (u.includes('KEYKEG') || u.includes('POLYKEG') || u.includes('FUST') || u.includes('KEG')) return 'Fusto a Perdere';
    if (u.includes('LATT')) return 'Lattina';
    if (u.includes('BOTT')) return 'Bottiglia';
    return 'Altro';
};

const renderDeltaBadge = (
    curr: number,
    prev: number,
    hasPrevYear: boolean,
    unit = 'L'
): string => {
    if (!hasPrevYear) return '<span class="badge badge-neutral">N/D</span>';
    if (prev <= 0 && curr > 0) return '<span class="badge badge-new">● Nuova</span>';
    if (prev <= 0 && curr <= 0) return '<span class="badge badge-neutral">—</span>';
    const delta = round1(curr - prev);
    const pct = round1(((curr - prev) / prev) * 100);
    if (Math.abs(pct) < 0.1 && Math.abs(delta) < 0.5) {
        return '<span class="badge badge-neutral">— Stabile</span>';
    }
    const sign = delta > 0 ? '+' : '';
    const arrow = delta > 0 ? '▲' : '▼';
    const cls = delta > 0 ? 'badge-up' : 'badge-down';
    return `<span class="badge ${cls}">${arrow} ${sign}${fmtNum(pct, 1)}% (${sign}${fmtNum(delta, 1)} ${unit})</span>`;
};

const renderPctOnly = (curr: number, prev: number, hasPrevYear: boolean): string => {
    if (!hasPrevYear) return '<span class="muted">—</span>';
    if (prev <= 0 && curr > 0) return '<span class="badge badge-new">Nuova</span>';
    if (prev <= 0 && curr <= 0) return '<span class="muted">—</span>';
    const pct = round1(((curr - prev) / prev) * 100);
    if (Math.abs(pct) < 0.1) return '<span class="muted">0,0%</span>';
    const sign = pct > 0 ? '+' : '';
    const cls = pct > 0 ? 'txt-up' : 'txt-down';
    return `<span class="${cls}">${pct > 0 ? '▲' : '▼'} ${sign}${fmtNum(pct, 1)}%</span>`;
};

const formatStockDateSort = (d: string | undefined): number => {
    if (!d || d === 'N/A') return Number.MAX_SAFE_INTEGER;
    return parseItDate(d).getTime();
};

const getEffectiveBatchLiters = (c: BrewHeader, packagingList: PackagingData[]): number => {
    const pkgL = packagingList
        .filter(p => p.LOTTO_PROD === c.LOTTO)
        .reduce((s, p) => s + (p.LITRI_TOT || 0), 0);
    const eff = pkgL > 0 ? pkgL : parseNum(c.LITRI_FINALI);
    return round1(eff);
};

interface ProductionSnapshot {
    totalBatches: number;
    totalLiters: number;
    internalBatches: number;
    internalLiters: number;
    beerfirmBatches: number;
    beerfirmLiters: number;
    monthly: Array<{
        month: string;
        batches: number;
        internalLiters: number;
        beerfirmLiters: number;
        totalLiters: number;
    }>;
    byClient: Map<
        string,
        {
            cliente: string;
            isInternal: boolean;
            batches: number;
            liters: number;
            beers: Map<string, { beerName: string; style: string; batches: number; liters: number }>;
        }
    >;
    byStyle: Map<string, { style: string; batches: number; liters: number }>;
    byFormat: Map<string, { format: string; units: number; liters: number }>;
}

const buildProductionSnapshot = (yData: BreweryData | null | undefined): ProductionSnapshot => {
    const snap: ProductionSnapshot = {
        totalBatches: 0,
        totalLiters: 0,
        internalBatches: 0,
        internalLiters: 0,
        beerfirmBatches: 0,
        beerfirmLiters: 0,
        monthly: MONTH_SHORT.map(month => ({
            month,
            batches: 0,
            internalLiters: 0,
            beerfirmLiters: 0,
            totalLiters: 0,
        })),
        byClient: new Map(),
        byStyle: new Map(),
        byFormat: new Map(),
    };
    if (!yData) return snap;

    const beerStyleLookup = new Map<string, string>();
    (yData.BIRRE || []).forEach(b => {
        if (b.nomeBirra && b.tipologia) {
            beerStyleLookup.set(b.nomeBirra.trim().toUpperCase(), b.tipologia.trim());
        }
    });

    const cotte = (yData.COTTE_HEAD || []).filter(c => !c.isCarriedOver);
    const pkgs = yData.CONFEZIONAMENTO || [];

    cotte.forEach(c => {
        const liters = getEffectiveBatchLiters(c, pkgs);
        const isInt = isInternalOwner(yData, c.CLIENTE);
        const clientName = (c.CLIENTE || 'Non Specificato').trim();
        const beerName = (c.NOME_BIRRA || 'Sconosciuta').trim();
        const style =
            (c.TIPO_BIRRA && c.TIPO_BIRRA.trim()) ||
            beerStyleLookup.get(beerName.toUpperCase()) ||
            'Non specificata';

        snap.totalBatches += 1;
        snap.totalLiters += liters;
        if (isInt) {
            snap.internalBatches += 1;
            snap.internalLiters += liters;
        } else {
            snap.beerfirmBatches += 1;
            snap.beerfirmLiters += liters;
        }

        const mIdx = parseItDate(c.DATA_PROD).getMonth();
        if (mIdx >= 0 && mIdx < 12) {
            snap.monthly[mIdx].batches += 1;
            snap.monthly[mIdx].totalLiters += liters;
            if (isInt) snap.monthly[mIdx].internalLiters += liters;
            else snap.monthly[mIdx].beerfirmLiters += liters;
        }

        const cKey = clientName.toUpperCase();
        let cEntry = snap.byClient.get(cKey);
        if (!cEntry) {
            cEntry = {
                cliente: clientName,
                isInternal: isInt,
                batches: 0,
                liters: 0,
                beers: new Map(),
            };
            snap.byClient.set(cKey, cEntry);
        }
        cEntry.batches += 1;
        cEntry.liters += liters;

        const bKey = beerName.toUpperCase();
        let bEntry = cEntry.beers.get(bKey);
        if (!bEntry) {
            bEntry = { beerName, style, batches: 0, liters: 0 };
            cEntry.beers.set(bKey, bEntry);
        }
        bEntry.batches += 1;
        bEntry.liters += liters;
        if ((!bEntry.style || bEntry.style === 'Non specificata') && style !== 'Non specificata') {
            bEntry.style = style;
        }

        const sKey = style.toUpperCase();
        let sEntry = snap.byStyle.get(sKey);
        if (!sEntry) {
            sEntry = { style, batches: 0, liters: 0 };
            snap.byStyle.set(sKey, sEntry);
        }
        sEntry.batches += 1;
        sEntry.liters += liters;
    });

    pkgs.forEach(p => {
        const fmt = (p.FORMATO || 'ALTRO').trim();
        const prev = snap.byFormat.get(fmt) || { format: fmt, units: 0, liters: 0 };
        prev.units += Math.round(p.QTA_UNITA || 0);
        prev.liters += p.LITRI_TOT || 0;
        snap.byFormat.set(fmt, prev);
    });

    snap.totalLiters = round1(snap.totalLiters);
    snap.internalLiters = round1(snap.internalLiters);
    snap.beerfirmLiters = round1(snap.beerfirmLiters);
    snap.monthly.forEach(m => {
        m.internalLiters = round1(m.internalLiters);
        m.beerfirmLiters = round1(m.beerfirmLiters);
        m.totalLiters = round1(m.totalLiters);
    });

    return snap;
};

interface SalesSnapshot {
    grossLiters: number;
    returnedLiters: number;
    netLiters: number;
    wastedLiters: number;
    internalNetLiters: number;
    beerfirmNetLiters: number;
    kegLiters: number;
    smallPackLiters: number;
    monthly: Array<{
        month: string;
        internalLiters: number;
        beerfirmLiters: number;
        returnedLiters: number;
        netLiters: number;
    }>;
    byBeer: Map<
        string,
        {
            beerName: string;
            style: string;
            liters: number;
            units: number;
            formatLiters: Map<string, number>;
        }
    >;
    byFormat: Map<string, { format: string; macro: string; liters: number; units: number }>;
}

const buildSalesSnapshot = (yData: BreweryData | null | undefined): SalesSnapshot => {
    const snap: SalesSnapshot = {
        grossLiters: 0,
        returnedLiters: 0,
        netLiters: 0,
        wastedLiters: 0,
        internalNetLiters: 0,
        beerfirmNetLiters: 0,
        kegLiters: 0,
        smallPackLiters: 0,
        monthly: MONTH_SHORT.map(month => ({
            month,
            internalLiters: 0,
            beerfirmLiters: 0,
            returnedLiters: 0,
            netLiters: 0,
        })),
        byBeer: new Map(),
        byFormat: new Map(),
    };
    if (!yData) return snap;

    const styleLookup = new Map<string, string>();
    (yData.BIRRE || []).forEach(b => {
        if (b.nomeBirra && b.tipologia) {
            styleLookup.set(b.nomeBirra.trim().toUpperCase(), b.tipologia.trim());
        }
    });
    (yData.COTTE_HEAD || []).forEach(c => {
        if (c.NOME_BIRRA && c.TIPO_BIRRA && !styleLookup.has(c.NOME_BIRRA.trim().toUpperCase())) {
            styleLookup.set(c.NOME_BIRRA.trim().toUpperCase(), c.TIPO_BIRRA.trim());
        }
    });

    const clean = computeCleanSalesAndWaste(yData);
    snap.grossLiters = round1(clean.grossSoldLiters);
    snap.returnedLiters = round1(clean.returnedConsignmentLiters);
    snap.netLiters = round1(clean.netSoldLiters);
    snap.wastedLiters = round1(clean.totalWastedLiters);

    clean.netSalesMovements.forEach(mov => {
        const units = Math.abs(mov.quantita) || 0;
        const liters = units * getUnitLiters(mov.formato);
        const isInt = isInternalOwner(yData, mov.cliente);
        const d = getEffectiveSalesMovementDate(mov);
        const mIdx = d.getMonth();

        if (isInt) snap.internalNetLiters += liters;
        else snap.beerfirmNetLiters += liters;

        if (mIdx >= 0 && mIdx < 12) {
            if (isInt) snap.monthly[mIdx].internalLiters += liters;
            else snap.monthly[mIdx].beerfirmLiters += liters;
            snap.monthly[mIdx].netLiters += liters;
        }

        const beerName = (mov.nomeBirra || 'Sconosciuta').trim();
        const bKey = beerName.toUpperCase();
        let bEntry = snap.byBeer.get(bKey);
        if (!bEntry) {
            bEntry = {
                beerName,
                style: styleLookup.get(bKey) || 'Non specificata',
                liters: 0,
                units: 0,
                formatLiters: new Map(),
            };
            snap.byBeer.set(bKey, bEntry);
        }
        bEntry.liters += liters;
        bEntry.units += units;
        bEntry.formatLiters.set(mov.formato, (bEntry.formatLiters.get(mov.formato) || 0) + liters);

        const fmt = (mov.formato || 'ALTRO').trim();
        const fEntry = snap.byFormat.get(fmt) || {
            format: fmt,
            macro: classifyFormatMacro(fmt),
            liters: 0,
            units: 0,
        };
        fEntry.liters += liters;
        fEntry.units += units;
        snap.byFormat.set(fmt, fEntry);
    });

    clean.consignmentReturnMovements.forEach(ret => {
        const units = Math.abs(ret.quantita) || 0;
        const liters = units * getUnitLiters(ret.formato);
        const isInt = isInternalOwner(yData, ret.cliente);
        const mIdx = getEffectiveSalesMovementDate(ret).getMonth();

        if (isInt) snap.internalNetLiters = Math.max(0, snap.internalNetLiters - liters);
        else snap.beerfirmNetLiters = Math.max(0, snap.beerfirmNetLiters - liters);

        if (mIdx >= 0 && mIdx < 12) {
            snap.monthly[mIdx].returnedLiters += liters;
            snap.monthly[mIdx].netLiters = Math.max(0, snap.monthly[mIdx].netLiters - liters);
            if (isInt) {
                snap.monthly[mIdx].internalLiters = Math.max(0, snap.monthly[mIdx].internalLiters - liters);
            } else {
                snap.monthly[mIdx].beerfirmLiters = Math.max(0, snap.monthly[mIdx].beerfirmLiters - liters);
            }
        }

        const bKey = (ret.nomeBirra || '').trim().toUpperCase();
        const bEntry = snap.byBeer.get(bKey);
        if (bEntry) {
            bEntry.liters = Math.max(0, bEntry.liters - liters);
            bEntry.units = Math.max(0, bEntry.units - units);
            const curFL = bEntry.formatLiters.get(ret.formato) || 0;
            bEntry.formatLiters.set(ret.formato, Math.max(0, curFL - liters));
        }

        const fmt = (ret.formato || 'ALTRO').trim();
        const fEntry = snap.byFormat.get(fmt);
        if (fEntry) {
            fEntry.liters = Math.max(0, fEntry.liters - liters);
            fEntry.units = Math.max(0, fEntry.units - units);
        }
    });

    snap.byFormat.forEach(f => {
        if (f.macro === 'Fusto Inox' || f.macro === 'Fusto a Perdere') {
            snap.kegLiters += f.liters;
        } else {
            snap.smallPackLiters += f.liters;
        }
    });

    snap.internalNetLiters = round1(snap.internalNetLiters);
    snap.beerfirmNetLiters = round1(snap.beerfirmNetLiters);
    snap.kegLiters = round1(snap.kegLiters);
    snap.smallPackLiters = round1(snap.smallPackLiters);
    snap.monthly.forEach(m => {
        m.internalLiters = round1(m.internalLiters);
        m.beerfirmLiters = round1(m.beerfirmLiters);
        m.returnedLiters = round1(m.returnedLiters);
        m.netLiters = round1(m.netLiters);
    });

    return snap;
};

interface RawMaterialItemSummary {
    displayName: string;
    mergedMembers: string[];
    stockOnHand: number;
    ordersCount: number;
    orderKeys: Set<string>;
    loadedQty: number;
    usedQty: number;
    usedBrewQty: number;
    usedOtherQty: number;
}

interface RawMaterialCategorySummary {
    category: string;
    unitLabel: string;
    decimals: number;
    totalStock: number;
    totalOrdersCount: number;
    catOrderKeys: Set<string>;
    totalLoaded: number;
    totalUsed: number;
    items: RawMaterialItemSummary[];
}

const isCarryoverMovement = (m: Movement): boolean => {
    const inv = (m.N_FATTURA || '').toUpperCase().trim();
    const sup = (m.FORNITORE || '').toUpperCase().trim();
    return inv === 'RIPORTO_ANNO_PREC' || sup === 'INVENTARIO INIZIALE';
};

const getOrderIdentityKey = (m: Movement): string => {
    const inv = (m.N_FATTURA || '').toUpperCase().trim();
    const sup = (m.FORNITORE || '').toUpperCase().trim();
    if (inv) return `FATT|${inv}|${sup}`;
    return `CAR|${(m.DATA || '').trim()}|${sup}|${(m.LOTTO_FORNITORE || '').toUpperCase().trim()}`;
};

const buildRawMaterialsSummary = (data: BreweryData): RawMaterialCategorySummary[] => {
    const prefs = loadIngredientMergePreferences();
    const groupLookup = new Map<string, ConfirmedIngredientMergeGroup>();
    prefs.confirmedGroups.forEach(g => {
        g.members.forEach(member => {
            groupLookup.set(`${g.tipologia}|${member.toUpperCase().trim()}`, g);
        });
    });

    const resolveBucket = (
        rawCat: string,
        rawName: string,
        rawMarca?: string
    ): { cat: string; displayName: string; memberName: string } => {
        let cleanCat = (rawCat || 'ALTRO').toUpperCase().trim();
        const cleanName = (rawName || 'NON SPECIFICATO').toUpperCase().trim();
        const cleanMarca = (rawMarca || '').toUpperCase().trim();

        // Normalizza eventuali varianti singolari/spazi per le etichette
        if (cleanCat === 'ETICHETTA' || cleanCat === 'ETICHETTE') {
            cleanCat = 'ETICHETTE';
            const labelDisplay = cleanMarca ? `${cleanName} — ${cleanMarca}` : cleanName;
            return { cat: cleanCat, displayName: labelDisplay, memberName: labelDisplay };
        }

        const normIngCat = normalizeIngredientCategory(cleanCat);
        if (normIngCat) {
            const grp = groupLookup.get(`${normIngCat}|${cleanName}`);
            if (grp) {
                return { cat: normIngCat, displayName: grp.targetName.toUpperCase().trim(), memberName: cleanName };
            }
            return { cat: normIngCat, displayName: cleanName, memberName: cleanName };
        }
        return { cat: cleanCat, displayName: cleanName, memberName: cleanName };
    };

    const catMap = new Map<string, { itemsMap: Map<string, RawMaterialItemSummary>; catOrderKeys: Set<string> }>();
    const ensureCat = (cat: string) => {
        let c = catMap.get(cat);
        if (!c) {
            c = { itemsMap: new Map(), catOrderKeys: new Set() };
            catMap.set(cat, c);
        }
        return c;
    };
    const ensureItem = (cat: string, displayName: string, memberName: string): RawMaterialItemSummary => {
        const c = ensureCat(cat);
        let item = c.itemsMap.get(displayName);
        if (!item) {
            item = {
                displayName,
                mergedMembers: [],
                stockOnHand: 0,
                ordersCount: 0,
                orderKeys: new Set(),
                loadedQty: 0,
                usedQty: 0,
                usedBrewQty: 0,
                usedOtherQty: 0,
            };
            c.itemsMap.set(displayName, item);
        }
        if (memberName && !item.mergedMembers.includes(memberName)) {
            item.mergedMembers.push(memberName);
        }
        return item;
    };

    // Seed standard macro categories in preferred order
    TIPOLOGIE_PRODOTTI.forEach(cat => ensureCat(cat));

    // 1. Giacenza a terra attuale da MAGAZZINO
    (data.MAGAZZINO || []).forEach(w => {
        if (w.GIACENZA < 0.01) return;
        const { cat, displayName, memberName } = resolveBucket(w.TIPOLOGIA, w.NOME, w.MARCA);
        const item = ensureItem(cat, displayName, memberName);
        item.stockOnHand += w.GIACENZA;
    });

    // 2. Movimenti dell'anno: ordini/carichi (esclusi riporti) e utilizzi (scarichi)
    (data.MOVIMENTAZIONE || []).forEach(m => {
        const qty = m.KG_LITRI_PZ || 0;
        if (qty === 0) return;
        const { cat, displayName, memberName } = resolveBucket(m.TIPOLOGIA, m.NOME, m.MARCA);
        const cBucket = ensureCat(cat);
        const item = ensureItem(cat, displayName, memberName);

        if (qty > 0) {
            if (!isCarryoverMovement(m)) {
                const oKey = getOrderIdentityKey(m);
                item.orderKeys.add(oKey);
                cBucket.catOrderKeys.add(oKey);
                item.loadedQty += qty;
            }
        } else {
            const absQty = Math.abs(qty);
            item.usedQty += absQty;
            const isBrew = Boolean(m.LOTTO_PRODUZIONE) || (m.N_FATTURA || '').toUpperCase().startsWith('SCARICO_COTTA_');
            if (isBrew) item.usedBrewQty += absQty;
            else item.usedOtherQty += absQty;
        }
    });

    const orderedCats = [
        ...TIPOLOGIE_PRODOTTI,
        ...Array.from(catMap.keys()).filter(k => !TIPOLOGIE_PRODOTTI.includes(k)).sort(),
    ];

    const result: RawMaterialCategorySummary[] = [];
    orderedCats.forEach(cat => {
        const bucket = catMap.get(cat);
        if (!bucket) return;
        const unit = getCategoryUnit(cat);
        const items = Array.from(bucket.itemsMap.values())
            .map(it => ({
                ...it,
                stockOnHand: round2(it.stockOnHand),
                ordersCount: it.orderKeys.size,
                loadedQty: round2(it.loadedQty),
                usedQty: round2(it.usedQty),
                usedBrewQty: round2(it.usedBrewQty),
                usedOtherQty: round2(it.usedOtherQty),
            }))
            .filter(it => it.stockOnHand > 0.009 || it.usedQty > 0.009 || it.loadedQty > 0.009)
            .sort((a, b) => b.usedQty - a.usedQty || b.stockOnHand - a.stockOnHand || a.displayName.localeCompare(b.displayName));

        const totalStock = round2(items.reduce((s, i) => s + i.stockOnHand, 0));
        const totalLoaded = round2(items.reduce((s, i) => s + i.loadedQty, 0));
        const totalUsed = round2(items.reduce((s, i) => s + i.usedQty, 0));

        // Skip extra custom empty categories, keep standard categories even if 0 for completeness
        if (items.length === 0 && !TIPOLOGIE_PRODOTTI.includes(cat)) return;

        result.push({
            category: cat,
            unitLabel: unit.label,
            decimals: unit.decimals,
            totalStock,
            totalOrdersCount: bucket.catOrderKeys.size,
            catOrderKeys: bucket.catOrderKeys,
            totalLoaded,
            totalUsed,
            items,
        });
    });

    return result;
};

// -----------------------------------------------------------------------------
// SNAPSHOT: BIRRE SEMI-LAVORATE IN CANTINA (FERMENTATORI OCCUPATI)
// -----------------------------------------------------------------------------
interface SemiFinishedLotRow {
    fermentatore: string;
    fermenterCapacity: number | null;
    lotto: string;
    cliente: string;
    isInternal: boolean;
    nomeBirra: string;
    style: string;
    dataProd: string;
    litriTotaliLotto: number;
    litriGiaConfezionati: number;
    litriResidui: number;
    isCarriedOver: boolean;
    carriedOverFromYear?: string;
}

interface SemiFinishedSnapshot {
    rows: SemiFinishedLotRow[];
    totalRemainingLiters: number;
    internalRemainingLiters: number;
    beerfirmRemainingLiters: number;
    totalLotsCount: number;
    occupiedFermentersCount: number;
}

const buildSemiFinishedSnapshot = (data: BreweryData): SemiFinishedSnapshot => {
    const packagedByLot = new Map<string, number>();
    (data.CONFEZIONAMENTO || []).forEach(p => {
        if (!p.LOTTO_PROD) return;
        packagedByLot.set(p.LOTTO_PROD, (packagedByLot.get(p.LOTTO_PROD) || 0) + (p.LITRI_TOT || 0));
    });

    const capacityByFerm = new Map<string, number>();
    (data.CANTINA_CONFIG || []).forEach(f => {
        if (f.nome) capacityByFerm.set(f.nome.trim().toUpperCase(), f.capacita || 0);
    });

    const beerStyleLookup = new Map<string, string>();
    (data.BIRRE || []).forEach(b => {
        if (b.nomeBirra && b.tipologia) {
            beerStyleLookup.set(b.nomeBirra.trim().toUpperCase(), b.tipologia.trim());
        }
    });

    const rows: SemiFinishedLotRow[] = [];
    const occupiedSet = new Set<string>();
    let totalRemainingLiters = 0;
    let internalRemainingLiters = 0;
    let beerfirmRemainingLiters = 0;

    (data.COTTE_HEAD || []).forEach(cotta => {
        const fermName = (cotta.FERMENTATORE || '').trim();
        const litriFinali = parseNum(cotta.LITRI_FINALI);
        const packaged = round1(packagedByLot.get(cotta.LOTTO) || 0);

        // Stessa logica di chiusura cantina usata in services/dataService.ts (tolleranza 0.5 L)
        const isStillInCellar =
            !cotta.isCellarClosed &&
            fermName !== '' &&
            litriFinali > 0 &&
            packaged < litriFinali - 0.5;

        if (!isStillInCellar) return;

        const remaining = round1(Math.max(0, litriFinali - packaged));
        if (remaining <= 0.05) return;

        const isInt = isInternalOwner(data, cotta.CLIENTE);
        const beerName = (cotta.NOME_BIRRA || 'Sconosciuta').trim();
        const style =
            (cotta.TIPO_BIRRA && cotta.TIPO_BIRRA.trim()) ||
            beerStyleLookup.get(beerName.toUpperCase()) ||
            '';
        const cap = capacityByFerm.get(fermName.toUpperCase());

        rows.push({
            fermentatore: fermName,
            fermenterCapacity: cap && cap > 0 ? cap : null,
            lotto: cotta.LOTTO || '—',
            cliente: (cotta.CLIENTE || 'Non Specificato').trim(),
            isInternal: isInt,
            nomeBirra: beerName,
            style,
            dataProd: cotta.DATA_PROD || '—',
            litriTotaliLotto: round1(litriFinali),
            litriGiaConfezionati: packaged,
            litriResidui: remaining,
            isCarriedOver: Boolean(cotta.isCarriedOver),
            carriedOverFromYear: cotta.carriedOverFromYear,
        });

        occupiedSet.add(fermName.toUpperCase());
        totalRemainingLiters += remaining;
        if (isInt) internalRemainingLiters += remaining;
        else beerfirmRemainingLiters += remaining;
    });

    rows.sort(
        (a, b) =>
            a.fermentatore.localeCompare(b.fermentatore) ||
            parseItDate(a.dataProd).getTime() - parseItDate(b.dataProd).getTime() ||
            a.lotto.localeCompare(b.lotto)
    );

    return {
        rows,
        totalRemainingLiters: round1(totalRemainingLiters),
        internalRemainingLiters: round1(internalRemainingLiters),
        beerfirmRemainingLiters: round1(beerfirmRemainingLiters),
        totalLotsCount: rows.length,
        occupiedFermentersCount: occupiedSet.size,
    };
};

// -----------------------------------------------------------------------------
// SNAPSHOT: CONSUMO GAS (GPL / METANO) ANNUO & MEDIA A COTTA
// -----------------------------------------------------------------------------
interface GasSnapshot {
    gasType: 'gpl' | 'metano';
    gasLabel: string;
    factorLitersToMc: number;
    hasTankData: boolean;
    dataTaratura?: string;
    initialTankLiters: number;
    refillsCount: number;
    totalRefilledLiters: number;
    totalRefilledMc: number;
    estimatedRemainingLiters: number;
    estimatedRemainingMc: number;
    usableMaxLiters: number;
    fillPercentOfUsable: number;
    totalBrewMc: number;
    totalPkgMc: number;
    carriedOverPkgMc: number;
    totalConsumedMc: number;
    totalConsumedLitersEq: number;
    brewsTotalCount: number;
    brewsWithGasCount: number;
    brewsWithoutGasCount: number;
    avgMcPerBrew: number | null;
    avgLitersPerBrewEq: number | null;
    monthly: Array<{
        month: string;
        brewsWithGas: number;
        brewMc: number;
        pkgMc: number;
        totalMc: number;
        litersEq: number;
    }>;
}

const buildGasSnapshot = (yData: BreweryData | null | undefined): GasSnapshot => {
    const cfg = getEffectiveGasTankConfig(yData);
    const gasType = cfg.gasType === 'metano' ? 'metano' : 'gpl';
    const gasLabel = gasType === 'metano' ? 'Metano' : 'GPL';
    const factor = cfg.fattoreConversioneLitriAMc > 0 ? cfg.fattoreConversioneLitriAMc : 0.26;
    const usableMaxLiters = Math.max(1, cfg.capacitaTotaleLitri * (cfg.percentualeRiempimentoMax / 100));

    const empty: GasSnapshot = {
        gasType,
        gasLabel,
        factorLitersToMc: factor,
        hasTankData: false,
        dataTaratura: cfg.dataTaratura,
        initialTankLiters: cfg.litriInizialiAnno || 0,
        refillsCount: 0,
        totalRefilledLiters: 0,
        totalRefilledMc: 0,
        estimatedRemainingLiters: 0,
        estimatedRemainingMc: 0,
        usableMaxLiters,
        fillPercentOfUsable: 0,
        totalBrewMc: 0,
        totalPkgMc: 0,
        carriedOverPkgMc: 0,
        totalConsumedMc: 0,
        totalConsumedLitersEq: 0,
        brewsTotalCount: 0,
        brewsWithGasCount: 0,
        brewsWithoutGasCount: 0,
        avgMcPerBrew: null,
        avgLitersPerBrewEq: null,
        monthly: MONTH_SHORT.map(month => ({
            month,
            brewsWithGas: 0,
            brewMc: 0,
            pkgMc: 0,
            totalMc: 0,
            litersEq: 0,
        })),
    };
    if (!yData) return empty;

    const calibrationMs = cfg.dataTaratura ? parseItDate(cfg.dataTaratura).getTime() : 0;
    const refills = yData.GAS_REFILLS || [];
    let totalRefilledLitersAllYear = 0;
    let refilledSinceCalibrationLiters = 0;

    refills.forEach(r => {
        const l = r.litriScaricati || 0;
        totalRefilledLitersAllYear += l;
        if (calibrationMs > 0) {
            const rMs = parseItDate(r.data).getTime();
            if (rMs > 0 && rMs < calibrationMs) return;
        }
        refilledSinceCalibrationLiters += l;
    });

    let totalBrewMc = 0;
    let totalPkgMc = 0;
    let carriedOverPkgMc = 0;
    let consumedMcForCurrentBrews = 0;
    let consumedMcSinceCalibration = 0;
    let brewsTotalCount = 0;
    let brewsWithGasCount = 0;

    (yData.COTTE_HEAD || []).forEach(c => {
        const directPkg = parseNum(c.GAS_CONFEZIONAMENTO);
        const cntPkg = Math.max(0, parseNum(c.gasPackagingCounterCurrent) - parseNum(c.gasPackagingCounterPrevious));
        const rawPkgMc = directPkg > 0 ? directPkg : cntPkg;

        if (c.isCarriedOver) {
            const deltaPkg = Math.max(0, rawPkgMc - (c.carriedOverPkgGasMc || 0));
            if (deltaPkg > 0) {
                carriedOverPkgMc += deltaPkg;
                consumedMcSinceCalibration += deltaPkg;
            }
            return;
        }

        brewsTotalCount += 1;
        const directBrew = parseNum(c.GAS_COTTA);
        const cntBrew = Math.max(0, parseNum(c.gasBrewCounterCurrent) - parseNum(c.gasBrewCounterPrevious));
        const brewMc = directBrew > 0 ? directBrew : cntBrew;
        const totalMc = Math.max(0, computeBrewGasMcForYearTank(c));
        const d = parseItDate(c.DATA_PROD);
        const dMs = d.getTime();

        if (totalMc > 0) {
            brewsWithGasCount += 1;
            totalBrewMc += brewMc;
            totalPkgMc += rawPkgMc;
            consumedMcForCurrentBrews += totalMc;

            if (calibrationMs <= 0 || dMs === 0 || dMs >= calibrationMs) {
                consumedMcSinceCalibration += totalMc;
            }

            const mIdx = d.getMonth();
            if (mIdx >= 0 && mIdx < 12) {
                empty.monthly[mIdx].brewsWithGas += 1;
                empty.monthly[mIdx].brewMc += brewMc;
                empty.monthly[mIdx].pkgMc += rawPkgMc;
                empty.monthly[mIdx].totalMc += totalMc;
                empty.monthly[mIdx].litersEq += totalMc / factor;
            }
        }
    });

    const totalConsumedMc = round2(consumedMcForCurrentBrews + carriedOverPkgMc);
    const totalConsumedLitersEq = round1(totalConsumedMc / factor);
    const consumedLitersSinceCalibration = consumedMcSinceCalibration / factor;
    const rawRemainingLiters = (cfg.litriInizialiAnno || 0) + refilledSinceCalibrationLiters - consumedLitersSinceCalibration;
    const estimatedRemainingLiters = round1(Math.max(0, rawRemainingLiters));
    const estimatedRemainingMc = round1(estimatedRemainingLiters * factor);
    const fillPercentOfUsable = round1(Math.min(100, Math.max(0, (estimatedRemainingLiters / usableMaxLiters) * 100)));

    const avgMcPerBrew = brewsWithGasCount > 0 ? round2(consumedMcForCurrentBrews / brewsWithGasCount) : null;
    const avgLitersPerBrewEq = avgMcPerBrew !== null ? round1(avgMcPerBrew / factor) : null;

    empty.monthly.forEach(m => {
        m.brewMc = round2(m.brewMc);
        m.pkgMc = round2(m.pkgMc);
        m.totalMc = round2(m.totalMc);
        m.litersEq = round1(m.litersEq);
    });

    return {
        ...empty,
        hasTankData: (cfg.litriInizialiAnno || 0) > 0 || refills.length > 0,
        refillsCount: refills.length,
        totalRefilledLiters: round1(totalRefilledLitersAllYear),
        totalRefilledMc: round1(totalRefilledLitersAllYear * factor),
        estimatedRemainingLiters,
        estimatedRemainingMc,
        fillPercentOfUsable,
        totalBrewMc: round2(totalBrewMc),
        totalPkgMc: round2(totalPkgMc),
        carriedOverPkgMc: round2(carriedOverPkgMc),
        totalConsumedMc,
        totalConsumedLitersEq,
        brewsTotalCount,
        brewsWithGasCount,
        brewsWithoutGasCount: Math.max(0, brewsTotalCount - brewsWithGasCount),
        avgMcPerBrew,
        avgLitersPerBrewEq,
    };
};

// -----------------------------------------------------------------------------
// SNAPSHOT: BOMBOLE GAS TECNICI (CO2, AZOTO, ARGON)
// -----------------------------------------------------------------------------
interface TechGasSnapshotRow {
    codice: TechGasCode;
    nome: string;
    unitaCapacita: 'kg' | 'L';
    formatoCapacita: number;
    attivo: boolean;
    pieneScorta: number;
    inUsoImpianto: number;
    vuoteDaRendere: number;
    totaleATerra: number; // piene + vuote non collegate all'impianto
    totalePresenti: number; // piene + in uso + vuote
    consegnateAnno: number;
    vuotiResiAnno: number;
    utilizzateBombole: number;
    utilizzateMassaVol: number;
}

interface TechGasSnapshot {
    rows: TechGasSnapshotRow[];
    totPiene: number;
    totInUso: number;
    totVuote: number;
    totATerra: number;
    totPresenti: number;
    totUtilizzateBombole: number;
    co2KgUsed: number;
    co2GramsPerLiterPackaged: number | null;
}

const buildTechGasSnapshot = (data: BreweryData): TechGasSnapshot => {
    const cfgList = getEffectiveTechGasConfig(data);
    const logs = data.TECH_GAS_LOGS || [];
    const totalPackagedLiters = (data.CONFEZIONAMENTO || []).reduce((s, p) => s + (p.LITRI_TOT || 0), 0);

    const usedByCode: Record<TechGasCode, number> = { CO2: 0, AZOTO: 0, ARGON: 0 };
    const deliveredByCode: Record<TechGasCode, number> = { CO2: 0, AZOTO: 0, ARGON: 0 };
    const emptyRetByCode: Record<TechGasCode, number> = { CO2: 0, AZOTO: 0, ARGON: 0 };

    logs.forEach(log => {
        if (log.tipo === 'CAMBIO_BOMBOLA') {
            usedByCode[log.codice] = (usedByCode[log.codice] || 0) + (log.quantita || 1);
        } else if (log.tipo === 'CONSEGNA_FORNITORE') {
            deliveredByCode[log.codice] = (deliveredByCode[log.codice] || 0) + (log.quantita || 0);
            emptyRetByCode[log.codice] = (emptyRetByCode[log.codice] || 0) + (log.vuotiResi || 0);
        }
    });

    const rows: TechGasSnapshotRow[] = cfgList.map(item => {
        const piene = Math.max(0, Math.round(item.pieneScorta || 0));
        const inUso = Math.max(0, Math.round(item.inUsoImpianto || 0));
        const vuote = Math.max(0, Math.round(item.vuoteDaRendere || 0));
        const usedCyl = Math.max(0, Math.round(usedByCode[item.codice] || 0));
        return {
            codice: item.codice,
            nome: item.nome,
            unitaCapacita: item.unitaCapacita,
            formatoCapacita: item.formatoCapacita || 0,
            attivo: item.attivo !== false,
            pieneScorta: piene,
            inUsoImpianto: inUso,
            vuoteDaRendere: vuote,
            totaleATerra: piene + vuote,
            totalePresenti: piene + inUso + vuote,
            consegnateAnno: Math.max(0, Math.round(deliveredByCode[item.codice] || 0)),
            vuotiResiAnno: Math.max(0, Math.round(emptyRetByCode[item.codice] || 0)),
            utilizzateBombole: usedCyl,
            utilizzateMassaVol: round1(usedCyl * (item.formatoCapacita || 0)),
        };
    });

    const co2Row = rows.find(r => r.codice === 'CO2');
    const co2KgUsed = co2Row ? co2Row.utilizzateMassaVol : 0;
    const co2GramsPerLiterPackaged =
        totalPackagedLiters > 0 && co2KgUsed > 0
            ? round1((co2KgUsed * 1000) / totalPackagedLiters)
            : null;

    return {
        rows,
        totPiene: rows.reduce((s, r) => s + r.pieneScorta, 0),
        totInUso: rows.reduce((s, r) => s + r.inUsoImpianto, 0),
        totVuote: rows.reduce((s, r) => s + r.vuoteDaRendere, 0),
        totATerra: rows.reduce((s, r) => s + r.totaleATerra, 0),
        totPresenti: rows.reduce((s, r) => s + r.totalePresenti, 0),
        totUtilizzateBombole: rows.reduce((s, r) => s + r.utilizzateBombole, 0),
        co2KgUsed,
        co2GramsPerLiterPackaged,
    };
};

const renderStockLocationTable = (items: BeerStockItem[], emptyText: string): { html: string; units: number; liters: number } => {
    let totalUnits = 0;
    let totalLiters = 0;
    if (items.length === 0) {
        return {
            html: `<tr><td colspan="7" class="center muted" style="padding:12px;">${escapeHtml(emptyText)}</td></tr>`,
            units: 0,
            liters: 0,
        };
    }

    const sorted = [...items].sort(
        (a, b) =>
            a.cliente.localeCompare(b.cliente) ||
            a.nomeBirra.localeCompare(b.nomeBirra) ||
            a.formato.localeCompare(b.formato) ||
            formatStockDateSort(a.dataScadenza) - formatStockDateSort(b.dataScadenza)
    );

    const html = sorted
        .map(item => {
            const qty = Math.round(item.quantita);
            const lit = round1(qty * getUnitLiters(item.formato));
            totalUnits += qty;
            totalLiters += lit;
            return `
                <tr>
                    <td>${escapeHtml(item.cliente)}</td>
                    <td class="bold">${escapeHtml(item.nomeBirra)}</td>
                    <td class="mono center">${escapeHtml(item.lotto)}</td>
                    <td>${escapeHtml(item.formato)}</td>
                    <td class="center">${escapeHtml(item.dataScadenza || '—')}</td>
                    <td class="num bold">${fmtInt(qty)}</td>
                    <td class="num">${fmtNum(lit, 1)} L</td>
                </tr>
            `;
        })
        .join('');

    return { html, units: totalUnits, liters: round1(totalLiters) };
};

export const printYearEndReportPdf = (
    data: BreweryData,
    year: string,
    prevYearData?: BreweryData | null
) => {
    const profile = getEffectiveBreweryProfile(data);
    const prevYearLabel = String(parseInt(year, 10) - 1);
    const generatedAt = new Date().toLocaleDateString('it-IT');

    // -------------------------------------------------------------------------
    // 1. PRODUZIONE
    // -------------------------------------------------------------------------
    const currProd = buildProductionSnapshot(data);
    const prevProd = buildProductionSnapshot(prevYearData);
    const hasPrevProd = prevProd.totalBatches > 0 || prevProd.totalLiters > 0;

    const internalProdPct = currProd.totalLiters > 0 ? round1((currProd.internalLiters / currProd.totalLiters) * 100) : 0;
    const beerfirmProdPct = currProd.totalLiters > 0 ? round1(100 - internalProdPct) : 0;
    const maxMonthlyProd = Math.max(
        1,
        ...currProd.monthly.map(m => m.totalLiters),
        ...(hasPrevProd ? prevProd.monthly.map(m => m.totalLiters) : [0])
    );

    const monthlyProdRowsHtml = currProd.monthly
        .map((m, idx) => {
            const pL = prevProd.monthly[idx]?.totalLiters || 0;
            const intW = Math.round((m.internalLiters / maxMonthlyProd) * 100);
            const bfW = Math.round((m.beerfirmLiters / maxMonthlyProd) * 100);
            return `
                <tr>
                    <td class="bold">${m.month}</td>
                    <td class="center">${m.batches > 0 ? m.batches : '—'}</td>
                    <td class="num">${m.internalLiters > 0 ? `${fmtNum(m.internalLiters, 1)} L` : '—'}</td>
                    <td class="num">${m.beerfirmLiters > 0 ? `${fmtNum(m.beerfirmLiters, 1)} L` : '—'}</td>
                    <td class="num bold">${m.totalLiters > 0 ? `${fmtNum(m.totalLiters, 1)} L` : '—'}</td>
                    ${hasPrevProd ? `<td class="num muted">${pL > 0 ? `${fmtNum(pL, 1)} L` : '—'}</td><td class="center">${renderPctOnly(m.totalLiters, pL, hasPrevProd)}</td>` : ''}
                    <td style="width:120px;">
                        <div class="bar-track">
                            ${intW > 0 ? `<div class="bar-int" style="width:${intW}%;"></div>` : ''}
                            ${bfW > 0 ? `<div class="bar-bf" style="width:${bfW}%;"></div>` : ''}
                        </div>
                    </td>
                </tr>
            `;
        })
        .join('');

    // Client comparison table
    const allClientKeys = Array.from(
        new Set([...currProd.byClient.keys(), ...prevProd.byClient.keys()])
    );
    const clientCompRows = allClientKeys
        .map(key => {
            const curr = currProd.byClient.get(key);
            const prev = prevProd.byClient.get(key);
            return {
                key,
                cliente: curr?.cliente || prev?.cliente || key,
                isInternal: curr ? curr.isInternal : Boolean(prev?.isInternal),
                batches: curr?.batches || 0,
                currL: round1(curr?.liters || 0),
                prevL: round1(prev?.liters || 0),
            };
        })
        .sort((a, b) => {
            if (a.isInternal !== b.isInternal) return a.isInternal ? -1 : 1;
            return b.currL - a.currL || b.prevL - a.prevL;
        });

    const clientCompRowsHtml = clientCompRows.length === 0
        ? `<tr><td colspan="${hasPrevProd ? 7 : 4}" class="center muted" style="padding:10px;">Nessuna cotta registrata per l'anno ${escapeHtml(year)}.</td></tr>`
        : clientCompRows
            .map(row => {
                const quota = currProd.totalLiters > 0 ? round1((row.currL / currProd.totalLiters) * 100) : 0;
                return `
                    <tr>
                        <td class="bold">${escapeHtml(row.cliente)}</td>
                        <td class="center">
                            <span class="tag ${row.isInternal ? 'tag-int' : 'tag-bf'}">
                                ${row.isInternal ? 'Birrificio Centrale' : 'Conto Terzi'}
                            </span>
                        </td>
                        <td class="center">${row.batches}</td>
                        <td class="num bold">${fmtNum(row.currL, 1)} L <span class="muted">(${fmtNum(quota, 1)}%)</span></td>
                        ${
                            hasPrevProd
                                ? `<td class="num muted">${fmtNum(row.prevL, 1)} L</td>
                                   <td class="num">${row.currL - row.prevL > 0 ? '+' : ''}${fmtNum(round1(row.currL - row.prevL), 1)} L</td>
                                   <td class="center">${renderDeltaBadge(row.currL, row.prevL, hasPrevProd)}</td>`
                                : ''
                        }
                    </tr>
                `;
            })
            .join('');

    // Detailed beers by client (with growth/decline)
    const beersByClientSectionsHtml = clientCompRows.length === 0
        ? ''
        : clientCompRows
            .map(clientRow => {
                const currBeers = currProd.byClient.get(clientRow.key)?.beers || new Map();
                const prevBeers = prevProd.byClient.get(clientRow.key)?.beers || new Map();
                const beerKeys = Array.from(new Set([...currBeers.keys(), ...prevBeers.keys()]));
                const rows = beerKeys
                    .map(bk => {
                        const cb = currBeers.get(bk);
                        const pb = prevBeers.get(bk);
                        return {
                            beerName: cb?.beerName || pb?.beerName || bk,
                            style: cb?.style && cb.style !== 'Non specificata' ? cb.style : pb?.style || 'Non specificata',
                            batches: cb?.batches || 0,
                            currL: round1(cb?.liters || 0),
                            prevL: round1(pb?.liters || 0),
                        };
                    })
                    .sort((a, b) => b.currL - a.currL || b.prevL - a.prevL);

                const body = rows
                    .map(
                        b => `
                        <tr>
                            <td class="bold">${escapeHtml(b.beerName)}</td>
                            <td>${escapeHtml(b.style)}</td>
                            <td class="center">${b.batches}</td>
                            <td class="num bold">${fmtNum(b.currL, 1)} L</td>
                            ${
                                hasPrevProd
                                    ? `<td class="num muted">${fmtNum(b.prevL, 1)} L</td>
                                       <td class="center">${renderDeltaBadge(b.currL, b.prevL, hasPrevProd)}</td>`
                                    : ''
                            }
                        </tr>
                    `
                    )
                    .join('');

                return `
                    <div class="sub-block">
                        <div class="sub-header ${clientRow.isInternal ? 'sub-int' : 'sub-bf'}">
                            <span>${escapeHtml(clientRow.cliente)} <span class="muted-on-light">(${clientRow.isInternal ? 'Birrificio Centrale' : 'Conto Terzi / BeerFirm'})</span></span>
                            <span>${clientRow.batches} cotte &nbsp;•&nbsp; ${fmtNum(clientRow.currL, 1)} L (${fmtHl(clientRow.currL)} hL)</span>
                        </div>
                        <table>
                            <thead>
                                <tr>
                                    <th>Birra</th>
                                    <th style="width:155px;">Tipologia / Stile</th>
                                    <th style="width:55px;" class="center">Cotte</th>
                                    <th style="width:95px;" class="num">Litri ${escapeHtml(year)}</th>
                                    ${hasPrevProd ? `<th style="width:90px;" class="num">Litri ${escapeHtml(prevYearLabel)}</th><th style="width:150px;" class="center">Andamento YoY</th>` : ''}
                                </tr>
                            </thead>
                            <tbody>${body}</tbody>
                        </table>
                    </div>
                `;
            })
            .join('');

    // Production by style table
    const allStyleKeys = Array.from(new Set([...currProd.byStyle.keys(), ...prevProd.byStyle.keys()]));
    const styleRowsHtml = allStyleKeys
        .map(sk => {
            const cs = currProd.byStyle.get(sk);
            const ps = prevProd.byStyle.get(sk);
            return {
                style: cs?.style || ps?.style || sk,
                batches: cs?.batches || 0,
                currL: round1(cs?.liters || 0),
                prevL: round1(ps?.liters || 0),
            };
        })
        .sort((a, b) => b.currL - a.currL || b.prevL - a.prevL)
        .map(s => {
            const quota = currProd.totalLiters > 0 ? round1((s.currL / currProd.totalLiters) * 100) : 0;
            return `
                <tr>
                    <td class="bold">${escapeHtml(s.style)}</td>
                    <td class="center">${s.batches}</td>
                    <td class="num bold">${fmtNum(s.currL, 1)} L</td>
                    <td class="num">${fmtNum(quota, 1)}%</td>
                    ${hasPrevProd ? `<td class="num muted">${fmtNum(s.prevL, 1)} L</td><td class="center">${renderDeltaBadge(s.currL, s.prevL, hasPrevProd)}</td>` : ''}
                </tr>
            `;
        })
        .join('');

    // Packaged formats table
    const prodFormatsHtml = Array.from(currProd.byFormat.values())
        .sort((a, b) => b.liters - a.liters)
        .map(f => {
            const pf = prevProd.byFormat.get(f.format);
            return `
                <tr>
                    <td class="bold">${escapeHtml(f.format)}</td>
                    <td class="center">${escapeHtml(classifyFormatMacro(f.format))}</td>
                    <td class="num">${fmtInt(f.units)} pz</td>
                    <td class="num bold">${fmtNum(round1(f.liters), 1)} L</td>
                    ${hasPrevProd ? `<td class="num muted">${fmtNum(round1(pf?.liters || 0), 1)} L</td><td class="center">${renderPctOnly(f.liters, pf?.liters || 0, hasPrevProd)}</td>` : ''}
                </tr>
            `;
        })
        .join('');

    // -------------------------------------------------------------------------
    // 2. MAGAZZINO BIRRA FINITA (DOPPIO POLO — ZERO PREZZI)
    // -------------------------------------------------------------------------
    const dualStock = computeDualLocationBeerStock(data);
    const centralStockRendered = renderStockLocationTable(
        dualStock.centralSalesStock,
        'Nessuna birra in giacenza nel Magazzino Centrale.'
    );
    const cellarStockRendered = renderStockLocationTable(
        dualStock.breweryCellarStock,
        'Nessuna birra in giacenza nella Cella Birrificio.'
    );
    const totalStockUnits = centralStockRendered.units + cellarStockRendered.units;
    const totalStockLiters = round1(centralStockRendered.liters + cellarStockRendered.liters);

    const stockByFormatMap = new Map<string, { centralPcs: number; cellarPcs: number; centralL: number; cellarL: number }>();
    dualStock.centralSalesStock.forEach(item => {
        const cur = stockByFormatMap.get(item.formato) || { centralPcs: 0, cellarPcs: 0, centralL: 0, cellarL: 0 };
        const q = Math.round(item.quantita);
        cur.centralPcs += q;
        cur.centralL += q * getUnitLiters(item.formato);
        stockByFormatMap.set(item.formato, cur);
    });
    dualStock.breweryCellarStock.forEach(item => {
        const cur = stockByFormatMap.get(item.formato) || { centralPcs: 0, cellarPcs: 0, centralL: 0, cellarL: 0 };
        const q = Math.round(item.quantita);
        cur.cellarPcs += q;
        cur.cellarL += q * getUnitLiters(item.formato);
        stockByFormatMap.set(item.formato, cur);
    });
    const stockByFormatHtml = stockByFormatMap.size === 0
        ? `<tr><td colspan="6" class="center muted">Nessuna giacenza registrata.</td></tr>`
        : Array.from(stockByFormatMap.entries())
            .sort((a, b) => (b[1].centralL + b[1].cellarL) - (a[1].centralL + a[1].cellarL))
            .map(([fmt, v]) => `
                <tr>
                    <td class="bold">${escapeHtml(fmt)}</td>
                    <td class="num">${fmtInt(v.centralPcs)} pz</td>
                    <td class="num">${fmtNum(round1(v.centralL), 1)} L</td>
                    <td class="num">${fmtInt(v.cellarPcs)} pz</td>
                    <td class="num">${fmtNum(round1(v.cellarL), 1)} L</td>
                    <td class="num bold">${fmtInt(v.centralPcs + v.cellarPcs)} pz &nbsp;(${fmtNum(round1(v.centralL + v.cellarL), 1)} L)</td>
                </tr>
            `)
            .join('');

    // Birre Semi-Lavorate nei fermentatori (non ancora confezionate a chiusura anno)
    const semiFinished = buildSemiFinishedSnapshot(data);
    const semiFinishedRowsHtml =
        semiFinished.rows.length === 0
            ? `<tr><td colspan="6" class="center muted" style="padding:12px;">Nessuna birra semi-lavorata presente nei fermentatori a chiusura anno.</td></tr>`
            : semiFinished.rows
                  .map(row => {
                      const partialNote =
                          row.litriGiaConfezionati > 0
                              ? `<div class="tiny-muted">su ${fmtNum(row.litriTotaliLotto, 1)} L (${fmtNum(row.litriGiaConfezionati, 1)} L già conf.)</div>`
                              : '';
                      const carryNote = row.isCarriedOver
                          ? `<div class="tiny-muted">riportato da ${escapeHtml(row.carriedOverFromYear || prevYearLabel)}</div>`
                          : '';
                      const styleNote = row.style
                          ? `<div class="tiny-muted">${escapeHtml(row.style)}</div>`
                          : '';
                      const capNote = row.fermenterCapacity
                          ? `<div class="tiny-muted">cap. ${fmtNum(row.fermenterCapacity, 0)} L</div>`
                          : '';
                      return `
                        <tr>
                            <td class="bold">${escapeHtml(row.fermentatore)}${capNote}</td>
                            <td class="mono center">${escapeHtml(row.lotto)}${carryNote}</td>
                            <td>
                                <span class="bold">${escapeHtml(row.cliente)}</span>
                                <div class="tiny-muted">${row.isInternal ? 'Birrificio Centrale' : 'Conto Terzi'}</div>
                            </td>
                            <td class="bold">${escapeHtml(row.nomeBirra)}${styleNote}</td>
                            <td class="center">${escapeHtml(row.dataProd)}</td>
                            <td class="num bold">${fmtNum(row.litriResidui, 1)} L${partialNote}</td>
                        </tr>
                    `;
                  })
                  .join('');

    // -------------------------------------------------------------------------
    // 3. ANDAMENTO VENDITE (SOLO LITRI, BIRRE E FORMATI — ZERO PREZZI / ZERO €)
    // -------------------------------------------------------------------------
    const currSales = buildSalesSnapshot(data);
    const prevSales = buildSalesSnapshot(prevYearData);
    const hasPrevSales = prevSales.netLiters > 0 || prevSales.grossLiters > 0;

    const internalSalesPct = currSales.netLiters > 0 ? round1((currSales.internalNetLiters / currSales.netLiters) * 100) : 0;
    const beerfirmSalesPct = currSales.netLiters > 0 ? round1(100 - internalSalesPct) : 0;
    const kegSalesPct = currSales.netLiters > 0 ? round1((currSales.kegLiters / currSales.netLiters) * 100) : 0;
    const smallPackSalesPct = currSales.netLiters > 0 ? round1(100 - kegSalesPct) : 0;

    const maxMonthlySales = Math.max(
        1,
        ...currSales.monthly.map(m => m.netLiters),
        ...(hasPrevSales ? prevSales.monthly.map(m => m.netLiters) : [0])
    );

    const monthlySalesRowsHtml = currSales.monthly
        .map((m, idx) => {
            const pL = prevSales.monthly[idx]?.netLiters || 0;
            const intW = Math.round((m.internalLiters / maxMonthlySales) * 100);
            const bfW = Math.round((m.beerfirmLiters / maxMonthlySales) * 100);
            return `
                <tr>
                    <td class="bold">${m.month}</td>
                    <td class="num">${m.internalLiters > 0 ? `${fmtNum(m.internalLiters, 1)} L` : '—'}</td>
                    <td class="num">${m.beerfirmLiters > 0 ? `${fmtNum(m.beerfirmLiters, 1)} L` : '—'}</td>
                    <td class="num muted">${m.returnedLiters > 0 ? `-${fmtNum(m.returnedLiters, 1)} L` : '—'}</td>
                    <td class="num bold">${m.netLiters > 0 ? `${fmtNum(m.netLiters, 1)} L` : '—'}</td>
                    ${hasPrevSales ? `<td class="num muted">${pL > 0 ? `${fmtNum(pL, 1)} L` : '—'}</td><td class="center">${renderPctOnly(m.netLiters, pL, hasPrevSales)}</td>` : ''}
                    <td style="width:120px;">
                        <div class="bar-track">
                            ${intW > 0 ? `<div class="bar-int" style="width:${intW}%;"></div>` : ''}
                            ${bfW > 0 ? `<div class="bar-bf" style="width:${bfW}%;"></div>` : ''}
                        </div>
                    </td>
                </tr>
            `;
        })
        .join('');

    const allSalesBeerKeys = Array.from(new Set([...currSales.byBeer.keys(), ...prevSales.byBeer.keys()]));
    const salesByBeerHtml = allSalesBeerKeys.length === 0
        ? `<tr><td colspan="${hasPrevSales ? 7 : 5}" class="center muted" style="padding:10px;">Nessun movimento di vendita registrato per l'anno ${escapeHtml(year)}.</td></tr>`
        : allSalesBeerKeys
            .map(bk => {
                const cb = currSales.byBeer.get(bk);
                const pb = prevSales.byBeer.get(bk);
                let topFormat = '—';
                if (cb && cb.formatLiters.size > 0) {
                    const topEntry = Array.from(cb.formatLiters.entries()).sort((a, b) => b[1] - a[1])[0];
                    if (topEntry && topEntry[1] > 0) topFormat = topEntry[0];
                }
                return {
                    beerName: cb?.beerName || pb?.beerName || bk,
                    style: cb?.style && cb.style !== 'Non specificata' ? cb.style : pb?.style || 'Non specificata',
                    topFormat,
                    currL: round1(cb?.liters || 0),
                    prevL: round1(pb?.liters || 0),
                };
            })
            .filter(r => r.currL > 0 || r.prevL > 0)
            .sort((a, b) => b.currL - a.currL || b.prevL - a.prevL)
            .map(row => {
                const quota = currSales.netLiters > 0 ? round1((row.currL / currSales.netLiters) * 100) : 0;
                return `
                    <tr>
                        <td class="bold">${escapeHtml(row.beerName)}</td>
                        <td>${escapeHtml(row.style)}</td>
                        <td>${escapeHtml(row.topFormat)}</td>
                        <td class="num bold">${fmtNum(row.currL, 1)} L</td>
                        <td class="num">${fmtNum(quota, 1)}%</td>
                        ${hasPrevSales ? `<td class="num muted">${fmtNum(row.prevL, 1)} L</td><td class="center">${renderDeltaBadge(row.currL, row.prevL, hasPrevSales)}</td>` : ''}
                    </tr>
                `;
            })
            .join('');

    const allSalesFmtKeys = Array.from(new Set([...currSales.byFormat.keys(), ...prevSales.byFormat.keys()]));
    const salesByFormatHtml = allSalesFmtKeys.length === 0
        ? `<tr><td colspan="${hasPrevSales ? 7 : 5}" class="center muted" style="padding:10px;">Nessuna vendita per formato registrata.</td></tr>`
        : allSalesFmtKeys
            .map(fk => {
                const cf = currSales.byFormat.get(fk);
                const pf = prevSales.byFormat.get(fk);
                return {
                    format: cf?.format || pf?.format || fk,
                    macro: cf?.macro || pf?.macro || classifyFormatMacro(fk),
                    units: Math.round(cf?.units || 0),
                    currL: round1(cf?.liters || 0),
                    prevL: round1(pf?.liters || 0),
                };
            })
            .filter(r => r.currL > 0 || r.prevL > 0)
            .sort((a, b) => b.currL - a.currL || b.prevL - a.prevL)
            .map(row => {
                const quota = currSales.netLiters > 0 ? round1((row.currL / currSales.netLiters) * 100) : 0;
                return `
                    <tr>
                        <td class="bold">${escapeHtml(row.format)}</td>
                        <td class="center">${escapeHtml(row.macro)}</td>
                        <td class="num">${fmtInt(row.units)} pz</td>
                        <td class="num bold">${fmtNum(row.currL, 1)} L</td>
                        <td class="num">${fmtNum(quota, 1)}%</td>
                        ${hasPrevSales ? `<td class="num muted">${fmtNum(row.prevL, 1)} L</td><td class="center">${renderDeltaBadge(row.currL, row.prevL, hasPrevSales)}</td>` : ''}
                    </tr>
                `;
            })
            .join('');

    // -------------------------------------------------------------------------
    // 4. MAGAZZINO MATERIE PRIME & IMBALLAGGI (MACRO CATEGORIE — ZERO PREZZI)
    // -------------------------------------------------------------------------
    const rawCategories = buildRawMaterialsSummary(data);

    const macroCatSummaryRowsHtml = rawCategories
        .map(cat => `
            <tr>
                <td class="bold">${escapeHtml(cat.category)}</td>
                <td class="center muted">${escapeHtml(cat.unitLabel)}</td>
                <td class="center">${cat.items.length}</td>
                <td class="num bold">${fmtNum(cat.totalStock, cat.decimals)} ${escapeHtml(cat.unitLabel)}</td>
                <td class="center bold">${fmtInt(cat.totalOrdersCount)}</td>
                <td class="num">${fmtNum(cat.totalLoaded, cat.decimals)} ${escapeHtml(cat.unitLabel)}</td>
                <td class="num bold">${fmtNum(cat.totalUsed, cat.decimals)} ${escapeHtml(cat.unitLabel)}</td>
            </tr>
        `)
        .join('');

    const rawCategoryDetailHtml = rawCategories
        .filter(cat => cat.items.length > 0 || cat.category === 'ETICHETTE')
        .map(cat => {
            const rows =
                cat.items.length === 0
                    ? `<tr><td colspan="7" class="center muted" style="padding:10px;">Nessuna voce in giacenza o movimentata nell'anno per ${escapeHtml(cat.category)}.</td></tr>`
                    : cat.items
                          .map(it => {
                              const mergedNote = it.mergedMembers.length > 1
                                  ? `<div class="tiny-muted">Voci unite: ${escapeHtml(it.mergedMembers.join(', '))}</div>`
                                  : '';
                              return `
                        <tr>
                            <td>
                                <span class="bold">${escapeHtml(it.displayName)}</span>
                                ${mergedNote}
                            </td>
                            <td class="num bold">${fmtNum(it.stockOnHand, cat.decimals)}</td>
                            <td class="center">${fmtInt(it.ordersCount)}</td>
                            <td class="num">${fmtNum(it.loadedQty, cat.decimals)}</td>
                            <td class="num bold">${fmtNum(it.usedQty, cat.decimals)}</td>
                            <td class="num muted">${it.usedBrewQty > 0 ? fmtNum(it.usedBrewQty, cat.decimals) : '—'}</td>
                            <td class="num muted">${it.usedOtherQty > 0 ? fmtNum(it.usedOtherQty, cat.decimals) : '—'}</td>
                        </tr>
                    `;
                          })
                          .join('');

            return `
                <div class="sub-block">
                    <div class="sub-header sub-mat">
                        <span>${escapeHtml(cat.category)} <span class="muted-on-light">(${escapeHtml(cat.unitLabel)})</span></span>
                        <span>A terra: ${fmtNum(cat.totalStock, cat.decimals)} ${escapeHtml(cat.unitLabel)} &nbsp;•&nbsp; Ordini: ${fmtInt(cat.totalOrdersCount)} &nbsp;•&nbsp; Usato: ${fmtNum(cat.totalUsed, cat.decimals)} ${escapeHtml(cat.unitLabel)}</span>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>${cat.category === 'ETICHETTE' ? 'Birra — Formato Etichetta' : 'Tipologia / Prodotto'}</th>
                                <th style="width:92px;" class="num">A Terra (${escapeHtml(cat.unitLabel)})</th>
                                <th style="width:65px;" class="center">Ordini</th>
                                <th style="width:92px;" class="num">Caricato (${escapeHtml(cat.unitLabel)})</th>
                                <th style="width:92px;" class="num">Usato Tot. (${escapeHtml(cat.unitLabel)})</th>
                                <th style="width:82px;" class="num">Cotta / Lotto</th>
                                <th style="width:82px;" class="num">Generico</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rows}
                            ${
                                cat.items.length > 0
                                    ? `<tr class="total-row">
                                <td>TOTALE ${escapeHtml(cat.category)}</td>
                                <td class="num">${fmtNum(cat.totalStock, cat.decimals)}</td>
                                <td class="center">${fmtInt(cat.totalOrdersCount)}</td>
                                <td class="num">${fmtNum(cat.totalLoaded, cat.decimals)}</td>
                                <td class="num">${fmtNum(cat.totalUsed, cat.decimals)}</td>
                                <td class="num">${fmtNum(round2(cat.items.reduce((s, i) => s + i.usedBrewQty, 0)), cat.decimals)}</td>
                                <td class="num">${fmtNum(round2(cat.items.reduce((s, i) => s + i.usedOtherQty, 0)), cat.decimals)}</td>
                            </tr>`
                                    : ''
                            }
                        </tbody>
                    </table>
                </div>
            `;
        })
        .join('');

    // -------------------------------------------------------------------------
    // 5. CONSUMI GAS (GPL / METANO) & BOMBOLE GAS TECNICI (CO2, AZOTO, ARGON)
    // -------------------------------------------------------------------------
    const currGas = buildGasSnapshot(data);
    const prevGas = buildGasSnapshot(prevYearData);
    const hasPrevGas = prevGas.totalConsumedMc > 0;

    const maxMonthlyGasMc = Math.max(
        1,
        ...currGas.monthly.map(m => m.totalMc),
        ...(hasPrevGas ? prevGas.monthly.map(m => m.totalMc) : [0])
    );

    const monthlyGasRowsHtml = currGas.monthly
        .map((m, idx) => {
            const pMc = prevGas.monthly[idx]?.totalMc || 0;
            const brewW = Math.round((m.brewMc / maxMonthlyGasMc) * 100);
            const pkgW = Math.round((m.pkgMc / maxMonthlyGasMc) * 100);
            return `
                <tr>
                    <td class="bold">${m.month}</td>
                    <td class="center">${m.brewsWithGas > 0 ? m.brewsWithGas : '—'}</td>
                    <td class="num">${m.brewMc > 0 ? `${fmtNum(m.brewMc, 1)} m³` : '—'}</td>
                    <td class="num">${m.pkgMc > 0 ? `${fmtNum(m.pkgMc, 1)} m³` : '—'}</td>
                    <td class="num bold">${m.totalMc > 0 ? `${fmtNum(m.totalMc, 1)} m³` : '—'}</td>
                    ${currGas.gasType === 'gpl' ? `<td class="num muted">${m.litersEq > 0 ? `${fmtNum(m.litersEq, 1)} L` : '—'}</td>` : ''}
                    ${hasPrevGas ? `<td class="num muted">${pMc > 0 ? `${fmtNum(pMc, 1)} m³` : '—'}</td><td class="center">${renderPctOnly(m.totalMc, pMc, hasPrevGas)}</td>` : ''}
                    <td style="width:110px;">
                        <div class="bar-track">
                            ${brewW > 0 ? `<div class="bar-gas-brew" style="width:${brewW}%;"></div>` : ''}
                            ${pkgW > 0 ? `<div class="bar-gas-pkg" style="width:${pkgW}%;"></div>` : ''}
                        </div>
                    </td>
                </tr>
            `;
        })
        .join('');

    const techGas = buildTechGasSnapshot(data);
    const techGasRowsHtml = techGas.rows
        .map(row => {
            const inactiveNote =
                !row.attivo && row.totalePresenti === 0 && row.utilizzateBombole === 0 && row.consegnateAnno === 0
                    ? '<div class="tiny-muted">Non attivo in configurazione</div>'
                    : '';
            const usedDetail =
                row.utilizzateBombole > 0
                    ? `<strong>${fmtInt(row.utilizzateBombole)} bomb.</strong><div class="tiny-muted">≈ ${fmtNum(row.utilizzateMassaVol, 0)} ${escapeHtml(row.unitaCapacita)}</div>`
                    : '<span class="muted">0 bomb.</span>';
            const delivDetail =
                row.consegnateAnno > 0 || row.vuotiResiAnno > 0
                    ? `${fmtInt(row.consegnateAnno)} piene<div class="tiny-muted">vuoti resi: ${fmtInt(row.vuotiResiAnno)}</div>`
                    : '<span class="muted">—</span>';
            return `
                <tr>
                    <td>
                        <span class="bold">${escapeHtml(row.nome)}</span>
                        ${inactiveNote}
                    </td>
                    <td class="center mono">${fmtNum(row.formatoCapacita, 0)} ${escapeHtml(row.unitaCapacita)}</td>
                    <td class="num bold">${fmtInt(row.pieneScorta)}</td>
                    <td class="num">${fmtInt(row.inUsoImpianto)}</td>
                    <td class="num">${fmtInt(row.vuoteDaRendere)}</td>
                    <td class="num bold">${fmtInt(row.totaleATerra)}<div class="tiny-muted">tot. presenti: ${fmtInt(row.totalePresenti)}</div></td>
                    <td class="center">${delivDetail}</td>
                    <td class="center">${usedDetail}</td>
                </tr>
            `;
        })
        .join('');

    const issuerAddress = [profile.indirizzo, profile.capCittaProvincia].filter(Boolean).join(' — ');
    const issuerMeta = [
        profile.partitaIva ? `P.IVA: ${profile.partitaIva}` : '',
        profile.codiceAccisa ? `Cod. Accisa: ${profile.codiceAccisa}` : '',
    ].filter(Boolean).join(' • ');

    const html = `<!DOCTYPE html>
<html lang="it">
<head>
    <meta charset="UTF-8" />
    <title>Report di Chiusura Annuale ${escapeHtml(year)} — ${escapeHtml(profile.ragioneSociale)}</title>
    <style>
        @page { size: A4 portrait; margin: 11mm 10mm 13mm 10mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body {
            font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
            color: #0f172a;
            font-size: 9.5px;
            line-height: 1.35;
            margin: 0;
            background: #ffffff;
        }
        h1, h2, h3, h4, p { margin: 0; }
        .doc-header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 3px solid #0f172a;
            padding-bottom: 10px;
            margin-bottom: 12px;
        }
        .company-name { font-size: 16px; font-weight: 800; color: #0f172a; letter-spacing: 0.2px; }
        .company-meta { font-size: 9px; color: #475569; margin-top: 2px; }
        .report-title-box { text-align: right; }
        .report-kicker { font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: #b45309; }
        .report-title { font-size: 15px; font-weight: 900; color: #0f172a; margin-top: 1px; }
        .report-date { font-size: 8.5px; color: #64748b; margin-top: 2px; }

        .toc-strip {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 6px;
            margin-bottom: 14px;
            padding: 7px 8px;
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            font-size: 8px;
        }
        .toc-item strong { display: block; color: #0f172a; font-size: 8.6px; }
        .toc-item span { color: #64748b; }

        .section-banner {
            background: #1e293b;
            color: #ffffff;
            padding: 7px 11px;
            border-radius: 4px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
            border-left: 5px solid #f59e0b;
        }
        .section-banner h2 { font-size: 12px; font-weight: 800; letter-spacing: 0.35px; text-transform: uppercase; color: #ffffff; }
        .section-banner .sec-sub { font-size: 8.5px; color: #cbd5e1; }

        .page-break { page-break-before: always; break-before: page; }

        .kpi-grid { display: grid; gap: 7px; margin-bottom: 10px; }
        .kpi-4 { grid-template-columns: repeat(4, 1fr); }
        .kpi-3 { grid-template-columns: repeat(3, 1fr); }
        .kpi-card {
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            padding: 7px 9px;
            background: #f8fafc;
        }
        .kpi-card.kpi-accent { border-top: 3px solid #d97706; }
        .kpi-card.kpi-int { border-top: 3px solid #0f766e; }
        .kpi-card.kpi-bf { border-top: 3px solid #2563eb; }
        .kpi-card.kpi-slate { border-top: 3px solid #334155; }
        .kpi-label { font-size: 8px; font-weight: 700; text-transform: uppercase; color: #475569; letter-spacing: 0.35px; }
        .kpi-value { font-size: 13.5px; font-weight: 900; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
        .kpi-sub { font-size: 8px; color: #64748b; margin-top: 1px; font-variant-numeric: tabular-nums; }

        .sub-block { margin-top: 10px; margin-bottom: 10px; page-break-inside: avoid; break-inside: avoid; }
        .sub-title {
            font-size: 9.5px;
            font-weight: 800;
            text-transform: uppercase;
            color: #1e293b;
            border-bottom: 1.5px solid #cbd5e1;
            padding-bottom: 2px;
            margin: 10px 0 5px 0;
            letter-spacing: 0.3px;
        }
        .sub-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 4px 8px;
            font-size: 9px;
            font-weight: 800;
            border: 1px solid #94a3b8;
            border-bottom: none;
            border-radius: 3px 3px 0 0;
        }
        .sub-int { background: #ecfdf5; color: #065f46; border-left: 4px solid #0f766e; }
        .sub-bf { background: #eff6ff; color: #1e40af; border-left: 4px solid #2563eb; }
        .sub-mat { background: #f1f5f9; color: #0f172a; border-left: 4px solid #475569; }
        .muted-on-light { font-weight: 600; opacity: 0.78; font-size: 8px; }

        table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-variant-numeric: tabular-nums; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
        th {
            background: #e2e8f0;
            color: #0f172a;
            border: 1px solid #94a3b8;
            padding: 4px 5px;
            font-size: 8px;
            font-weight: 800;
            text-transform: uppercase;
            text-align: left;
            letter-spacing: 0.2px;
        }
        td { border: 1px solid #cbd5e1; padding: 3.5px 5px; font-size: 8.7px; vertical-align: top; }
        tbody tr:nth-child(even) td { background: #f8fafc; }
        tr.total-row td { background: #e2e8f0 !important; font-weight: 800; border-top: 1.5px solid #475569; color: #0f172a; }

        .num { text-align: right; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; white-space: nowrap; }
        .center { text-align: center; }
        .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-weight: 700; }
        .bold { font-weight: 700; }
        .muted { color: #64748b; }
        .tiny-muted { font-size: 7.5px; color: #64748b; margin-top: 1px; }

        .tag { display: inline-block; padding: 1px 5px; border-radius: 3px; font-size: 7.5px; font-weight: 800; text-transform: uppercase; }
        .tag-int { background: #d1fae5; color: #065f46; border: 1px solid #6ee7b7; }
        .tag-bf { background: #dbeafe; color: #1e40af; border: 1px solid #93c5fd; }

        .badge { display: inline-block; padding: 1px 4px; border-radius: 3px; font-size: 7.4px; font-weight: 700; white-space: nowrap; }
        .badge-up { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
        .badge-down { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
        .badge-new { background: #e0f2fe; color: #075985; border: 1px solid #7dd3fc; }
        .badge-neutral { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
        .txt-up { color: #15803d; font-weight: 700; font-size: 7.8px; }
        .txt-down { color: #b91c1c; font-weight: 700; font-size: 7.8px; }

        .bar-track { display: flex; width: 100%; height: 9px; background: #e2e8f0; border-radius: 2px; overflow: hidden; }
        .bar-int { background: #0f766e; height: 100%; }
        .bar-bf { background: #2563eb; height: 100%; }
        .bar-gas-brew { background: #d97706; height: 100%; }
        .bar-gas-pkg { background: #64748b; height: 100%; }
        .legend-row { display: flex; gap: 14px; font-size: 8px; color: #475569; margin: -2px 0 6px 0; align-items: center; }
        .legend-dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 4px; vertical-align: middle; }

        .info-note {
            font-size: 8px;
            color: #475569;
            background: #f8fafc;
            border: 1px dashed #94a3b8;
            border-radius: 3px;
            padding: 5px 8px;
            margin-bottom: 8px;
        }
        .sign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 16px; page-break-inside: avoid; }
        .sign-box { border: 1px solid #94a3b8; border-radius: 4px; padding: 8px 10px; height: 58px; display: flex; flex-direction: column; justify-content: space-between; }
        .sign-label { font-size: 8px; font-weight: 700; text-transform: uppercase; color: #475569; }
        .sign-line { border-top: 1px dotted #94a3b8; font-size: 7.5px; color: #64748b; padding-top: 2px; }
        .doc-footer { margin-top: 10px; padding-top: 5px; border-top: 1px solid #cbd5e1; text-align: center; font-size: 7.8px; color: #64748b; }
    </style>
</head>
<body>
    <!-- INTESTAZIONE DOCUMENTO -->
    <div class="doc-header">
        <div>
            <div class="company-name">${escapeHtml(profile.ragioneSociale || 'BIRRIFICIO CENTRALE')}</div>
            ${issuerAddress ? `<div class="company-meta">${escapeHtml(issuerAddress)}</div>` : ''}
            ${issuerMeta ? `<div class="company-meta bold">${escapeHtml(issuerMeta)}</div>` : ''}
        </div>
        <div class="report-title-box">
            <div class="report-kicker">Dossier Operativo di Chiusura Annuale (Solo Volumi e Giacenze)</div>
            <div class="report-title">REPORT ANNO ${escapeHtml(year)}</div>
            <div class="report-date">Generato il ${escapeHtml(generatedAt)}${hasPrevProd || hasPrevSales ? ` &nbsp;•&nbsp; Confronto con Anno ${escapeHtml(prevYearLabel)}` : ''}</div>
        </div>
    </div>

    <div class="toc-strip">
        <div class="toc-item"><strong>1. Produzione</strong><span>Birrificio vs Terzi, Birre e Trend</span></div>
        <div class="toc-item"><strong>2. Birra &amp; Semi-Lav.</strong><span>Celle &amp; Fermentatori Occupati</span></div>
        <div class="toc-item"><strong>3. Vendite (Volumi)</strong><span>Litri Netti, Birre e Formati (No €)</span></div>
        <div class="toc-item"><strong>4. Materie Prime</strong><span>A Terra, Ordini, Etichette e Uso</span></div>
        <div class="toc-item"><strong>5. Gas &amp; Bombole</strong><span>GPL/Metano, CO₂, Azoto e Argon</span></div>
    </div>

    <!-- =================================================================== -->
    <!-- SEZIONE 1: ANDAMENTO DI PRODUZIONE                                  -->
    <!-- =================================================================== -->
    <div class="section-banner">
        <h2>1. Andamento di Produzione</h2>
        <span class="sec-sub">Birrificio Centrale &amp; Conto Terzisti (BeerFirm) — Anno ${escapeHtml(year)}</span>
    </div>

    <div class="kpi-grid kpi-4">
        <div class="kpi-card kpi-accent">
            <div class="kpi-label">Produzione Totale</div>
            <div class="kpi-value">${fmtNum(currProd.totalLiters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(currProd.totalLiters)} hL • ${currProd.totalBatches} cotte</div>
        </div>
        <div class="kpi-card kpi-int">
            <div class="kpi-label">Birrificio Centrale</div>
            <div class="kpi-value">${fmtNum(currProd.internalLiters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(currProd.internalLiters)} hL • ${fmtNum(internalProdPct, 1)}% • ${currProd.internalBatches} cotte</div>
        </div>
        <div class="kpi-card kpi-bf">
            <div class="kpi-label">Conto Terzisti (BeerFirm)</div>
            <div class="kpi-value">${fmtNum(currProd.beerfirmLiters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(currProd.beerfirmLiters)} hL • ${fmtNum(beerfirmProdPct, 1)}% • ${currProd.beerfirmBatches} cotte</div>
        </div>
        <div class="kpi-card kpi-slate">
            <div class="kpi-label">Variazione vs ${escapeHtml(prevYearLabel)}</div>
            <div class="kpi-value">${hasPrevProd ? `${currProd.totalLiters - prevProd.totalLiters >= 0 ? '+' : ''}${fmtNum(round1(currProd.totalLiters - prevProd.totalLiters), 1)} L` : 'N/D'}</div>
            <div class="kpi-sub">${hasPrevProd ? `${renderPctOnly(currProd.totalLiters, prevProd.totalLiters, hasPrevProd)} (prec: ${fmtNum(prevProd.totalLiters, 1)} L)` : 'Archivio anno prec. assente'}</div>
        </div>
    </div>

    <div class="sub-title">1A. Andamento Mensile di Produzione (Gennaio – Dicembre)</div>
    <div class="legend-row">
        <span><i class="legend-dot" style="background:#0f766e;"></i>Birrificio Centrale</span>
        <span><i class="legend-dot" style="background:#2563eb;"></i>Conto Terzisti (BeerFirm)</span>
    </div>
    <table>
        <thead>
            <tr>
                <th style="width:45px;">Mese</th>
                <th style="width:45px;" class="center">Cotte</th>
                <th style="width:88px;" class="num">Birrificio Centr.</th>
                <th style="width:88px;" class="num">Conto Terzi</th>
                <th style="width:88px;" class="num">Totale Litri</th>
                ${hasPrevProd ? `<th style="width:82px;" class="num">Anno ${escapeHtml(prevYearLabel)}</th><th style="width:68px;" class="center">YoY %</th>` : ''}
                <th style="width:120px;" class="center">Distribuzione</th>
            </tr>
        </thead>
        <tbody>
            ${monthlyProdRowsHtml}
            <tr class="total-row">
                <td>TOTALE</td>
                <td class="center">${currProd.totalBatches}</td>
                <td class="num">${fmtNum(currProd.internalLiters, 1)} L</td>
                <td class="num">${fmtNum(currProd.beerfirmLiters, 1)} L</td>
                <td class="num">${fmtNum(currProd.totalLiters, 1)} L</td>
                ${hasPrevProd ? `<td class="num">${fmtNum(prevProd.totalLiters, 1)} L</td><td class="center">${renderPctOnly(currProd.totalLiters, prevProd.totalLiters, hasPrevProd)}</td>` : ''}
                <td class="center">${fmtHl(currProd.totalLiters)} hL</td>
            </tr>
        </tbody>
    </table>

    <div class="sub-title">1B. Produzione per Cliente — Quote, Crescite e Decrescite</div>
    <table>
        <thead>
            <tr>
                <th>Cliente / Proprietà</th>
                <th style="width:115px;" class="center">Classificazione</th>
                <th style="width:48px;" class="center">Cotte</th>
                <th style="width:120px;" class="num">Litri ${escapeHtml(year)} (% tot)</th>
                ${hasPrevProd ? `<th style="width:82px;" class="num">Litri ${escapeHtml(prevYearLabel)}</th><th style="width:76px;" class="num">Δ Litri</th><th style="width:142px;" class="center">Crescita / Decrescita</th>` : ''}
            </tr>
        </thead>
        <tbody>
            ${clientCompRowsHtml}
        </tbody>
    </table>

    <div class="sub-title">1C. Tipologie di Birre Prodotte in Base ai Clienti (Dettaglio e Trend)</div>
    ${beersByClientSectionsHtml || '<p class="muted">Nessun dato produttivo da mostrare.</p>'}

    <div class="sub-title">1D. Riepilogo Produzione per Tipologia / Stile di Birra</div>
    <table>
        <thead>
            <tr>
                <th>Tipologia / Stile</th>
                <th style="width:50px;" class="center">Cotte</th>
                <th style="width:92px;" class="num">Litri ${escapeHtml(year)}</th>
                <th style="width:58px;" class="num">Quota %</th>
                ${hasPrevProd ? `<th style="width:88px;" class="num">Litri ${escapeHtml(prevYearLabel)}</th><th style="width:148px;" class="center">Andamento YoY</th>` : ''}
            </tr>
        </thead>
        <tbody>
            ${styleRowsHtml || '<tr><td colspan="6" class="center muted">Nessuna tipologia registrata.</td></tr>'}
        </tbody>
    </table>

    ${
        currProd.byFormat.size > 0
            ? `
        <div class="sub-title">1E. Volumi Confezionati nell'Anno per Formato</div>
        <table>
            <thead>
                <tr>
                    <th>Formato Confezionato</th>
                    <th style="width:105px;" class="center">Categoria</th>
                    <th style="width:82px;" class="num">Pezzi</th>
                    <th style="width:92px;" class="num">Litri ${escapeHtml(year)}</th>
                    ${hasPrevProd ? `<th style="width:88px;" class="num">Litri ${escapeHtml(prevYearLabel)}</th><th style="width:72px;" class="center">YoY %</th>` : ''}
                </tr>
            </thead>
            <tbody>${prodFormatsHtml}</tbody>
        </table>
    `
            : ''
    }

    <!-- =================================================================== -->
    <!-- SEZIONE 2: MAGAZZINO BIRRA FINITA                                   -->
    <!-- =================================================================== -->
    <div class="page-break"></div>
    <div class="section-banner">
        <h2>2. Situazione Birra Finita &amp; Semi-Lavorati in Cantina</h2>
        <span class="sec-sub">Cella Centrale, Cella Birrificio &amp; Fermentatori Occupati — Chiusura Anno ${escapeHtml(year)}</span>
    </div>

    <div class="kpi-grid kpi-4">
        <div class="kpi-card kpi-int">
            <div class="kpi-label">Cella Frigo Centrale (Pronto Vendita)</div>
            <div class="kpi-value">${fmtNum(centralStockRendered.liters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(centralStockRendered.liters)} hL • ${fmtInt(centralStockRendered.units)} pz • ${dualStock.centralSalesStock.length} righe lotto</div>
        </div>
        <div class="kpi-card kpi-bf">
            <div class="kpi-label">Cella Birrificio (Rifermentazione / Sosta)</div>
            <div class="kpi-value">${fmtNum(cellarStockRendered.liters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(cellarStockRendered.liters)} hL • ${fmtInt(cellarStockRendered.units)} pz • ${dualStock.breweryCellarStock.length} righe lotto</div>
        </div>
        <div class="kpi-card kpi-accent">
            <div class="kpi-label">Totale Birra Finita in Giacenza</div>
            <div class="kpi-value">${fmtNum(totalStockLiters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(totalStockLiters)} hL • ${fmtInt(totalStockUnits)} pz complessivi</div>
        </div>
        <div class="kpi-card kpi-slate">
            <div class="kpi-label">Semi-Lavorati in Fermentatori</div>
            <div class="kpi-value">${fmtNum(semiFinished.totalRemainingLiters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(semiFinished.totalRemainingLiters)} hL • ${semiFinished.totalLotsCount} lotti • ${semiFinished.occupiedFermentersCount} ferm.</div>
        </div>
    </div>

    <div class="sub-title">2A. Riepilogo Giacenze per Formato (Entrambi i Poli)</div>
    <table>
        <thead>
            <tr>
                <th>Formato</th>
                <th style="width:82px;" class="num">Centrale (Pz)</th>
                <th style="width:82px;" class="num">Centrale (L)</th>
                <th style="width:82px;" class="num">Birrificio (Pz)</th>
                <th style="width:82px;" class="num">Birrificio (L)</th>
                <th style="width:128px;" class="num">Totale Complessivo</th>
            </tr>
        </thead>
        <tbody>
            ${stockByFormatHtml}
            <tr class="total-row">
                <td>TOTALE GENERALE</td>
                <td class="num">${fmtInt(centralStockRendered.units)} pz</td>
                <td class="num">${fmtNum(centralStockRendered.liters, 1)} L</td>
                <td class="num">${fmtInt(cellarStockRendered.units)} pz</td>
                <td class="num">${fmtNum(cellarStockRendered.liters, 1)} L</td>
                <td class="num">${fmtInt(totalStockUnits)} pz (${fmtNum(totalStockLiters, 1)} L)</td>
            </tr>
        </tbody>
    </table>

    <div class="sub-title">2B. Dettaglio Cella Frigo Centrale (Magazzino Pronto Vendita)</div>
    <table>
        <thead>
            <tr>
                <th>Proprietà / Cliente</th>
                <th>Birra</th>
                <th style="width:92px;" class="center">Lotto</th>
                <th style="width:125px;">Formato</th>
                <th style="width:74px;" class="center">TMC</th>
                <th style="width:62px;" class="num">Pezzi</th>
                <th style="width:74px;" class="num">Litri</th>
            </tr>
        </thead>
        <tbody>
            ${centralStockRendered.html}
            ${
                dualStock.centralSalesStock.length > 0
                    ? `<tr class="total-row">
                        <td colspan="5">TOTALE CELLA FRIGO CENTRALE</td>
                        <td class="num">${fmtInt(centralStockRendered.units)}</td>
                        <td class="num">${fmtNum(centralStockRendered.liters, 1)} L</td>
                    </tr>`
                    : ''
            }
        </tbody>
    </table>

    <div class="sub-title">2C. Dettaglio Cella Momentanea in Birrificio (Rifermentazione / Sosta)</div>
    <table>
        <thead>
            <tr>
                <th>Proprietà / Cliente</th>
                <th>Birra</th>
                <th style="width:92px;" class="center">Lotto</th>
                <th style="width:125px;">Formato</th>
                <th style="width:74px;" class="center">TMC</th>
                <th style="width:62px;" class="num">Pezzi</th>
                <th style="width:74px;" class="num">Litri</th>
            </tr>
        </thead>
        <tbody>
            ${cellarStockRendered.html}
            ${
                dualStock.breweryCellarStock.length > 0
                    ? `<tr class="total-row">
                        <td colspan="5">TOTALE CELLA BIRRIFICIO</td>
                        <td class="num">${fmtInt(cellarStockRendered.units)}</td>
                        <td class="num">${fmtNum(cellarStockRendered.liters, 1)} L</td>
                    </tr>`
                    : ''
            }
        </tbody>
    </table>

    <div class="sub-title">2D. Birre Semi-Lavorate in Cantina (Fermentatori Occupati Non Confezionati)</div>
    <div class="info-note">
        <strong>Nota contabile/operativa:</strong> i lotti elencati qui sotto sono fisicamente ancora presenti nei fermentatori alla chiusura dell'anno ${escapeHtml(year)} (non ancora interamente confezionati). I volumi dei lotti brassati nel ${escapeHtml(year)} risultano <strong>già inclusi nei litri prodotti annui di Sezione 1</strong> e sono riportati separatamente dal totale birra finita per evitare doppi conteggi.
    </div>
    <table>
        <thead>
            <tr>
                <th style="width:102px;">Fermentatore</th>
                <th style="width:96px;" class="center">Lotto</th>
                <th style="width:128px;">Cliente / Proprietà</th>
                <th>Nome Birra</th>
                <th style="width:74px;" class="center">Data Prod.</th>
                <th style="width:118px;" class="num">Litraggio Semi-Lav.</th>
            </tr>
        </thead>
        <tbody>
            ${semiFinishedRowsHtml}
            ${
                semiFinished.rows.length > 0
                    ? `<tr class="total-row">
                        <td colspan="5">TOTALE SEMI-LAVORATI IN CANTINA (${semiFinished.totalLotsCount} lotti • ${semiFinished.occupiedFermentersCount} fermentatori occupati)</td>
                        <td class="num">${fmtNum(semiFinished.totalRemainingLiters, 1)} L (${fmtHl(semiFinished.totalRemainingLiters)} hL)</td>
                    </tr>`
                    : ''
            }
        </tbody>
    </table>

    <!-- =================================================================== -->
    <!-- SEZIONE 3: ANDAMENTO VENDITE (SOLO LITRI, BIRRE & FORMATI — NO €)   -->
    <!-- =================================================================== -->
    <div class="page-break"></div>
    <div class="section-banner">
        <h2>3. Andamento delle Vendite (Solo Volumi)</h2>
        <span class="sec-sub">Litri Netti Venduti, Birre e Formati — Nessun riferimento economico</span>
    </div>

    <div class="info-note">
        I volumi riportati sono calcolati al netto dei <strong>resi da conto vendita / fiere</strong> e con gli <strong>scarti/deterioramenti</strong> separati. Sono incluse tutte le vendite da DDT e i disavanzi da inventari mensili e controlli inframensili fusti acciaio.
    </div>

    <div class="kpi-grid kpi-4">
        <div class="kpi-card kpi-accent">
            <div class="kpi-label">Litri Netti Venduti</div>
            <div class="kpi-value">${fmtNum(currSales.netLiters, 1)} L</div>
            <div class="kpi-sub">${fmtHl(currSales.netLiters)} hL${currSales.returnedLiters > 0 ? ` • Resi: -${fmtNum(currSales.returnedLiters, 1)} L` : ''}</div>
        </div>
        <div class="kpi-card kpi-int">
            <div class="kpi-label">Birrificio vs Conto Terzi</div>
            <div class="kpi-value">${fmtNum(internalSalesPct, 1)}% / ${fmtNum(beerfirmSalesPct, 1)}%</div>
            <div class="kpi-sub">Int: ${fmtNum(currSales.internalNetLiters, 1)} L • Terzi: ${fmtNum(currSales.beerfirmNetLiters, 1)} L</div>
        </div>
        <div class="kpi-card kpi-bf">
            <div class="kpi-label">Mix Fusti vs Bott./Latt.</div>
            <div class="kpi-value">${fmtNum(kegSalesPct, 1)}% / ${fmtNum(smallPackSalesPct, 1)}%</div>
            <div class="kpi-sub">Fusti: ${fmtNum(currSales.kegLiters, 1)} L • Bott.: ${fmtNum(currSales.smallPackLiters, 1)} L</div>
        </div>
        <div class="kpi-card kpi-slate">
            <div class="kpi-label">Variazione vs ${escapeHtml(prevYearLabel)}</div>
            <div class="kpi-value">${hasPrevSales ? `${currSales.netLiters - prevSales.netLiters >= 0 ? '+' : ''}${fmtNum(round1(currSales.netLiters - prevSales.netLiters), 1)} L` : 'N/D'}</div>
            <div class="kpi-sub">${hasPrevSales ? `${renderPctOnly(currSales.netLiters, prevSales.netLiters, hasPrevSales)} (prec: ${fmtNum(prevSales.netLiters, 1)} L)` : currSales.wastedLiters > 0 ? `Scarti separati: ${fmtNum(currSales.wastedLiters, 1)} L` : 'Archivio anno prec. assente'}</div>
        </div>
    </div>

    <div class="sub-title">3A. Vendite Mensili Netti (Gennaio – Dicembre)</div>
    <div class="legend-row">
        <span><i class="legend-dot" style="background:#0f766e;"></i>Birrificio Centrale</span>
        <span><i class="legend-dot" style="background:#2563eb;"></i>Conto Terzisti (BeerFirm)</span>
    </div>
    <table>
        <thead>
            <tr>
                <th style="width:45px;">Mese</th>
                <th style="width:88px;" class="num">Birrificio Centr.</th>
                <th style="width:88px;" class="num">Conto Terzi</th>
                <th style="width:76px;" class="num">Resi C.V.</th>
                <th style="width:88px;" class="num">Netti Totali</th>
                ${hasPrevSales ? `<th style="width:82px;" class="num">Anno ${escapeHtml(prevYearLabel)}</th><th style="width:68px;" class="center">YoY %</th>` : ''}
                <th style="width:120px;" class="center">Distribuzione</th>
            </tr>
        </thead>
        <tbody>
            ${monthlySalesRowsHtml}
            <tr class="total-row">
                <td>TOTALE</td>
                <td class="num">${fmtNum(currSales.internalNetLiters, 1)} L</td>
                <td class="num">${fmtNum(currSales.beerfirmNetLiters, 1)} L</td>
                <td class="num">${currSales.returnedLiters > 0 ? `-${fmtNum(currSales.returnedLiters, 1)} L` : '0,0 L'}</td>
                <td class="num">${fmtNum(currSales.netLiters, 1)} L</td>
                ${hasPrevSales ? `<td class="num">${fmtNum(prevSales.netLiters, 1)} L</td><td class="center">${renderPctOnly(currSales.netLiters, prevSales.netLiters, hasPrevSales)}</td>` : ''}
                <td class="center">${fmtHl(currSales.netLiters)} hL</td>
            </tr>
        </tbody>
    </table>

    <div class="sub-title">3B. Vendite per Birra &amp; Tipologia (Litri Netti)</div>
    <table>
        <thead>
            <tr>
                <th>Birra</th>
                <th style="width:125px;">Tipologia / Stile</th>
                <th style="width:118px;">Formato Prevalente</th>
                <th style="width:82px;" class="num">Litri ${escapeHtml(year)}</th>
                <th style="width:52px;" class="num">Quota %</th>
                ${hasPrevSales ? `<th style="width:82px;" class="num">Litri ${escapeHtml(prevYearLabel)}</th><th style="width:138px;" class="center">Andamento YoY</th>` : ''}
            </tr>
        </thead>
        <tbody>${salesByBeerHtml}</tbody>
    </table>

    <div class="sub-title">3C. Vendite per Formato (Fusti, Bottiglie e Lattine)</div>
    <table>
        <thead>
            <tr>
                <th>Formato</th>
                <th style="width:100px;" class="center">Macro Tipo</th>
                <th style="width:74px;" class="num">Unità (Pz)</th>
                <th style="width:82px;" class="num">Litri ${escapeHtml(year)}</th>
                <th style="width:52px;" class="num">Quota %</th>
                ${hasPrevSales ? `<th style="width:82px;" class="num">Litri ${escapeHtml(prevYearLabel)}</th><th style="width:138px;" class="center">Andamento YoY</th>` : ''}
            </tr>
        </thead>
        <tbody>${salesByFormatHtml}</tbody>
    </table>

    ${
        currSales.wastedLiters > 0
            ? `<div class="info-note"><strong>Nota Volumi Scartati:</strong> nell'anno ${escapeHtml(year)} risultano inoltre <strong>${fmtNum(currSales.wastedLiters, 1)} L</strong> (${fmtHl(currSales.wastedLiters)} hL) registrati come scarto/deterioramento, già esclusi dai litri venduti sopra indicati.</div>`
            : ''
    }

    <!-- =================================================================== -->
    <!-- SEZIONE 4: MAGAZZINO MATERIE PRIME & IMBALLAGGI (MACRO CATEGORIE)   -->
    <!-- =================================================================== -->
    <div class="page-break"></div>
    <div class="section-banner">
        <h2>4. Magazzino Materie Prime, Imballaggi &amp; Etichette</h2>
        <span class="sec-sub">Giacenze a terra, ordini effettuati e utilizzo annuo per macro categoria — Anno ${escapeHtml(year)}</span>
    </div>

    <div class="info-note">
        <strong>Criteri di calcolo:</strong> <em>A Terra</em> = giacenza residua attuale da magazzino (incluse <strong>Etichette</strong> suddivise per birra e formato 33CL/50CL/75CL). <em>Ordini Anno</em> = numero di carichi/fatture fornitore distinti registrati nel ${escapeHtml(year)} (esclusi i riporti di apertura anno precedente). <em>Usato Tot.</em> = somma degli scarichi reali dell'anno (separati tra impiego in cotte e altri scarichi/confezionamento). Le eventuali voci unificate per parola chiave nel resoconto magazzino sono mantenute accorpate.
    </div>

    <div class="sub-title">4A. Riepilogo Generale per Macro Categoria</div>
    <table>
        <thead>
            <tr>
                <th>Macro Categoria</th>
                <th style="width:62px;" class="center">Unità</th>
                <th style="width:52px;" class="center">Voci</th>
                <th style="width:115px;" class="num">Giacenza a Terra</th>
                <th style="width:82px;" class="center">N° Ordini Anno</th>
                <th style="width:115px;" class="num">Q.tà Caricata</th>
                <th style="width:115px;" class="num">Q.tà Utilizzata</th>
            </tr>
        </thead>
        <tbody>
            ${macroCatSummaryRowsHtml}
        </tbody>
    </table>

    <div class="sub-title">4B. Dettaglio per Macro Categoria e Tipologia Prodotto (Incluse Etichette)</div>
    ${rawCategoryDetailHtml || '<p class="muted">Nessun movimento o giacenza materie prime per questo anno.</p>'}

    <!-- =================================================================== -->
    <!-- SEZIONE 5: CONSUMI GAS (GPL / METANO) & BOMBOLE CO2 / AZOTO / ARGON -->
    <!-- =================================================================== -->
    <div class="page-break"></div>
    <div class="section-banner">
        <h2>5. Consumi Gas (${escapeHtml(currGas.gasLabel)}) &amp; Bombole Gas Tecnici</h2>
        <span class="sec-sub">Consumo annuo, media a cotta e giacenze bombole CO₂, Azoto e Argon — Anno ${escapeHtml(year)}</span>
    </div>

    <div class="kpi-grid kpi-4">
        <div class="kpi-card kpi-accent">
            <div class="kpi-label">Consumo ${escapeHtml(currGas.gasLabel)} Annuo</div>
            <div class="kpi-value">${fmtNum(currGas.totalConsumedMc, 1)} m³</div>
            <div class="kpi-sub">${currGas.gasType === 'gpl' ? `≈ ${fmtNum(currGas.totalConsumedLitersEq, 0)} L eq.` : 'Contatore metano'}${hasPrevGas ? ` • ${renderPctOnly(currGas.totalConsumedMc, prevGas.totalConsumedMc, hasPrevGas)}` : ''}</div>
        </div>
        <div class="kpi-card kpi-int">
            <div class="kpi-label">Media Consumo a Cotta</div>
            <div class="kpi-value">${currGas.avgMcPerBrew !== null ? `${fmtNum(currGas.avgMcPerBrew, 2)} m³` : 'N/D'}</div>
            <div class="kpi-sub">${currGas.avgLitersPerBrewEq !== null && currGas.gasType === 'gpl' ? `≈ ${fmtNum(currGas.avgLitersPerBrewEq, 1)} L eq. • ` : ''}su ${currGas.brewsWithGasCount} cotte rilevate</div>
        </div>
        <div class="kpi-card kpi-bf">
            <div class="kpi-label">Bombole CO₂ Utilizzate</div>
            <div class="kpi-value">${fmtInt(techGas.rows.find(r => r.codice === 'CO2')?.utilizzateBombole || 0)} bomb.</div>
            <div class="kpi-sub">≈ ${fmtNum(techGas.co2KgUsed, 0)} kg${techGas.co2GramsPerLiterPackaged !== null ? ` • ${fmtNum(techGas.co2GramsPerLiterPackaged, 1)} g/L conf.` : ''}</div>
        </div>
        <div class="kpi-card kpi-slate">
            <div class="kpi-label">Bombole a Terra (Chiusura)</div>
            <div class="kpi-value">${fmtInt(techGas.totATerra)} bomb.</div>
            <div class="kpi-sub">Piene: ${fmtInt(techGas.totPiene)} • Vuote: ${fmtInt(techGas.totVuote)} • In uso: ${fmtInt(techGas.totInUso)}</div>
        </div>
    </div>

    <div class="sub-title">5A. Consumo Gas ${escapeHtml(currGas.gasLabel)} Mensile (Sala Cotte &amp; Confezionamento)</div>
    <div class="legend-row">
        <span><i class="legend-dot" style="background:#d97706;"></i>Gas Fase Cotta</span>
        <span><i class="legend-dot" style="background:#64748b;"></i>Gas Confezionamento</span>
        ${currGas.gasType === 'gpl' ? `<span class="muted">Conversione attiva: 1 L liquido = ${fmtNum(currGas.factorLitersToMc, 3)} m³ gas</span>` : ''}
    </div>
    <table>
        <thead>
            <tr>
                <th style="width:45px;">Mese</th>
                <th style="width:62px;" class="center">Cotte Gas</th>
                <th style="width:84px;" class="num">Gas Cotta</th>
                <th style="width:84px;" class="num">Gas Conf.</th>
                <th style="width:86px;" class="num">Totale (m³)</th>
                ${currGas.gasType === 'gpl' ? '<th style="width:76px;" class="num">Litri Eq.</th>' : ''}
                ${hasPrevGas ? `<th style="width:76px;" class="num">Anno ${escapeHtml(prevYearLabel)}</th><th style="width:62px;" class="center">YoY %</th>` : ''}
                <th style="width:110px;" class="center">Distribuzione</th>
            </tr>
        </thead>
        <tbody>
            ${monthlyGasRowsHtml}
            <tr class="total-row">
                <td>TOTALE</td>
                <td class="center">${currGas.brewsWithGasCount}</td>
                <td class="num">${fmtNum(currGas.totalBrewMc, 1)} m³</td>
                <td class="num">${fmtNum(currGas.totalPkgMc, 1)} m³${currGas.carriedOverPkgMc > 0 ? `<div class="tiny-muted">+${fmtNum(currGas.carriedOverPkgMc, 1)} rip.</div>` : ''}</td>
                <td class="num">${fmtNum(currGas.totalConsumedMc, 1)} m³</td>
                ${currGas.gasType === 'gpl' ? `<td class="num">${fmtNum(currGas.totalConsumedLitersEq, 0)} L</td>` : ''}
                ${hasPrevGas ? `<td class="num">${fmtNum(prevGas.totalConsumedMc, 1)} m³</td><td class="center">${renderPctOnly(currGas.totalConsumedMc, prevGas.totalConsumedMc, hasPrevGas)}</td>` : ''}
                <td class="center">${currGas.avgMcPerBrew !== null ? `Ø ${fmtNum(currGas.avgMcPerBrew, 1)} m³` : '—'}</td>
            </tr>
        </tbody>
    </table>

    ${
        currGas.carriedOverPkgMc > 0 || currGas.brewsWithoutGasCount > 0
            ? `<div class="info-note">
                ${currGas.carriedOverPkgMc > 0 ? `<strong>Lotti riportati anno prec.:</strong> inclusi nel consumo totale annuo <strong>${fmtNum(currGas.carriedOverPkgMc, 1)} m³</strong> di gas confezionamento su lotti aperti nell'anno precedente (esclusi dal calcolo della media a cotta). ` : ''}
                ${currGas.brewsWithoutGasCount > 0 ? `<strong>Completezza letture:</strong> la media a cotta è calcolata sulle sole <strong>${currGas.brewsWithGasCount}</strong> cotte dell'anno con consumo registrato (${currGas.brewsWithoutGasCount} cotte risultano prive di lettura gas).` : ''}
            </div>`
            : ''
    }

    ${
        currGas.gasType === 'gpl' && currGas.hasTankData
            ? `
        <div class="sub-title">5B. Riepilogo Cisterna GPL a Chiusura Anno (Volumi)</div>
        <table>
            <thead>
                <tr>
                    <th>${currGas.dataTaratura ? `Livello da Taratura (${escapeHtml(currGas.dataTaratura)})` : 'Giacenza Iniziale Anno'}</th>
                    <th class="center">Rifornimenti Anno</th>
                    <th class="num">Totale Caricato</th>
                    <th class="num">Consumo Stimato Anno</th>
                    <th class="num">Residuo Stimato Chiusura</th>
                    <th class="center">% Riemp. Utile</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td class="num bold">${fmtNum(currGas.initialTankLiters, 0)} L</td>
                    <td class="center">${fmtInt(currGas.refillsCount)}</td>
                    <td class="num">${fmtNum(currGas.totalRefilledLiters, 0)} L (${fmtNum(currGas.totalRefilledMc, 1)} m³)</td>
                    <td class="num">${fmtNum(currGas.totalConsumedLitersEq, 0)} L (${fmtNum(currGas.totalConsumedMc, 1)} m³)</td>
                    <td class="num bold">${fmtNum(currGas.estimatedRemainingLiters, 0)} L (${fmtNum(currGas.estimatedRemainingMc, 1)} m³)</td>
                    <td class="center bold">${fmtNum(currGas.fillPercentOfUsable, 1)}%</td>
                </tr>
            </tbody>
        </table>
    `
            : ''
    }

    <div class="sub-title">${currGas.gasType === 'gpl' && currGas.hasTankData ? '5C.' : '5B.'} Giacenze e Utilizzo Bombole Gas Tecnici (CO₂, Azoto, Argon)</div>
    <div class="info-note">
        <strong>Criteri di conteggio bombole:</strong> <em>Totale a Terra</em> = somma fisica delle bombole non collegate (Piene di scorta + Vuote da rendere). Tra parentesi/sotto-riga è indicato anche il totale complessivo presente in birrificio includendo le bombole <em>In Uso su Impianto</em>. <em>Utilizzate Anno</em> = numero di cambi bombola registrati nell'esercizio ${escapeHtml(year)} con equivalente in kg/L.
    </div>
    <table>
        <thead>
            <tr>
                <th>Gas Tecnico</th>
                <th style="width:62px;" class="center">Formato</th>
                <th style="width:68px;" class="num">Piene a Terra</th>
                <th style="width:64px;" class="num">In Uso Imp.</th>
                <th style="width:68px;" class="num">Vuote a Terra</th>
                <th style="width:86px;" class="num">Tot. a Terra</th>
                <th style="width:88px;" class="center">Consegne Anno</th>
                <th style="width:98px;" class="center">Utilizzate Anno</th>
            </tr>
        </thead>
        <tbody>
            ${techGasRowsHtml}
            <tr class="total-row">
                <td colspan="2">TOTALE BOMBOLE</td>
                <td class="num">${fmtInt(techGas.totPiene)}</td>
                <td class="num">${fmtInt(techGas.totInUso)}</td>
                <td class="num">${fmtInt(techGas.totVuote)}</td>
                <td class="num">${fmtInt(techGas.totATerra)} (pres: ${fmtInt(techGas.totPresenti)})</td>
                <td class="center">${fmtInt(techGas.rows.reduce((s, r) => s + r.consegnateAnno, 0))} piene</td>
                <td class="center">${fmtInt(techGas.totUtilizzateBombole)} bomb.</td>
            </tr>
        </tbody>
    </table>

    <div class="sign-grid">
        <div class="sign-box">
            <div class="sign-label">Note di Chiusura Annuale ${escapeHtml(year)}</div>
            <div class="sign-line">Annotazioni operative e verifiche inventariali</div>
        </div>
        <div class="sign-box">
            <div class="sign-label">Data Verifica e Firma Responsabile Birrificio</div>
            <div class="sign-line">Luogo, data e firma</div>
        </div>
    </div>

    <div class="doc-footer">
        ${escapeHtml(profile.ragioneSociale || 'Birrificio Centrale')} — Report di Chiusura Operativa Anno ${escapeHtml(year)} • Generato il ${escapeHtml(generatedAt)} • Documento privo di riferimenti economici/prezzi.
    </div>
</body>
</html>`;

    triggerA4PrintHtml(html);
};
