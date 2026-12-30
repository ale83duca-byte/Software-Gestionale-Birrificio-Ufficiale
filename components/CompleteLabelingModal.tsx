import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from './Modal';
import { getBreweryData, completeUnlabeledPackaging } from '../services/dataService';
import type { Movement } from '../types';
import { getLabelFormatFromPackagingFormat } from '../constants';
import { useToast } from '../hooks/useToast';

interface CompleteLabelingModalProps {
    isOpen: boolean;
    selectedYear: string;
    lotto: string;
    nomeBirra: string;
    formato: string;
    unlabeledQty: number;
    idOperazione?: string;
    onClose: () => void;
    onCompleted: () => Promise<void> | void;
}

interface LabelLotOption {
    key: string;
    marca: string;
    fornitore: string;
    lotto: string;
    giacenza: number;
}

export const CompleteLabelingModal: React.FC<CompleteLabelingModalProps> = ({
    isOpen,
    selectedYear,
    lotto,
    nomeBirra,
    formato,
    unlabeledQty,
    idOperazione,
    onClose,
    onCompleted,
}) => {
    const { showToast } = useToast();
    const [allMovements, setAllMovements] = useState<Movement[]>([]);
    const [mode, setMode] = useState<'DISCHARGE' | 'MARK_DONE_ONLY'>('DISCHARGE');
    const [selectedLotKey, setSelectedLotKey] = useState('');
    const [qtyToDischarge, setQtyToDischarge] = useState(String(unlabeledQty));
    const [isSaving, setIsSaving] = useState(false);

    const preferredLabelFmt = useMemo(() => getLabelFormatFromPackagingFormat(formato), [formato]);

    useEffect(() => {
        if (!isOpen) return;
        setQtyToDischarge(String(unlabeledQty));
        setSelectedLotKey('');
        setMode('DISCHARGE');

        const loadMovements = async () => {
            const data = await getBreweryData(selectedYear);
            if (data) {
                setAllMovements(data.MOVIMENTAZIONE || []);
            }
        };
        loadMovements();
    }, [isOpen, selectedYear, unlabeledQty]);

    const availableLabelLots = useMemo<LabelLotOption[]>(() => {
        const targetBeer = nomeBirra.trim().replace(/\s+/g, ' ').toUpperCase();
        const stockMap = new Map<string, { marca: string; fornitore: string; lotto: string; giacenza: number }>();

        allMovements.forEach(m => {
            const tip = (m.TIPOLOGIA || '').toUpperCase().trim();
            if (tip !== 'ETICHETTE' && tip !== 'ETICHETTA') return;
            if ((m.NOME || '').trim().replace(/\s+/g, ' ').toUpperCase() !== targetBeer) return;
            const marca = (m.MARCA || '').toUpperCase().trim();
            const fornitore = (m.FORNITORE || '').toUpperCase().trim();
            const lottoForn = (m.LOTTO_FORNITORE || '').toUpperCase().trim() || 'NESSUN_LOTTO';
            const key = `${marca}|${fornitore}|${lottoForn}`;
            const existing = stockMap.get(key) || { marca, fornitore, lotto: lottoForn, giacenza: 0 };
            existing.giacenza += m.KG_LITRI_PZ;
            stockMap.set(key, existing);
        });

        return Array.from(stockMap.entries())
            .filter(([, val]) => val.giacenza >= 1)
            .map(([key, val]) => ({ key, ...val }))
            .sort((a, b) => {
                const aMatch = preferredLabelFmt && a.marca === preferredLabelFmt ? 0 : 1;
                const bMatch = preferredLabelFmt && b.marca === preferredLabelFmt ? 0 : 1;
                if (aMatch !== bMatch) return aMatch - bMatch;
                return a.marca.localeCompare(b.marca) || a.fornitore.localeCompare(b.fornitore);
            });
    }, [allMovements, nomeBirra, preferredLabelFmt]);

    useEffect(() => {
        if (!isOpen) return;
        if (availableLabelLots.length === 0) {
            setMode('MARK_DONE_ONLY');
            setSelectedLotKey('');
        } else {
            const preferred = availableLabelLots.find(l => preferredLabelFmt && l.marca === preferredLabelFmt) || availableLabelLots[0];
            setSelectedLotKey(preferred.key);
        }
    }, [isOpen, availableLabelLots, preferredLabelFmt]);

    const handleConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSaving) return;

        let dischargePayload: {
            nome: string;
            formatoEtichetta: string;
            fornitore: string;
            lottoFornitore: string;
            qty: number;
        } | undefined;

        if (mode === 'DISCHARGE') {
            const parsedQty = parseInt(qtyToDischarge, 10);
            if (!selectedLotKey) {
                showToast('Seleziona il lotto/fornitore etichette oppure scegli "Segna solo come eseguito".', 'error');
                return;
            }
            if (isNaN(parsedQty) || parsedQty <= 0) {
                showToast('Inserisci un numero valido di etichette da scaricare (> 0).', 'error');
                return;
            }
            const chosenLot = availableLabelLots.find(l => l.key === selectedLotKey);
            if (!chosenLot) {
                showToast('Lotto etichette non trovato.', 'error');
                return;
            }
            if (parsedQty > chosenLot.giacenza + 0.001) {
                showToast(`Giacenza insufficiente: disponibili ${Math.round(chosenLot.giacenza)} pz, richiesti ${parsedQty} pz.`, 'error');
                return;
            }
            dischargePayload = {
                nome: nomeBirra,
                formatoEtichetta: chosenLot.marca,
                fornitore: chosenLot.fornitore,
                lottoFornitore: chosenLot.lotto === 'NESSUN_LOTTO' ? '' : chosenLot.lotto,
                qty: parsedQty,
            };
        }

        setIsSaving(true);
        try {
            await completeUnlabeledPackaging(selectedYear, {
                lotto,
                formato,
                idOperazione,
                dischargeLabel: dischargePayload,
            });
            showToast(
                mode === 'DISCHARGE'
                    ? `Etichettatura completata! Scaricate ${dischargePayload?.qty} etichette e rimossa segnalazione "Birra senza etichetta".`
                    : 'Etichettatura segnata come eseguita! Segnalazione "Birra senza etichetta" rimossa.',
                'success'
            );
            await onCompleted();
            onClose();
        } catch (err) {
            showToast(`Errore: ${err instanceof Error ? err.message : String(err)}`, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Modal title="Completa Etichettatura (Rilavorazione)" isOpen={isOpen} onClose={onClose} size="lg">
            <form onSubmit={handleConfirm} className="space-y-4">
                <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/60 text-amber-200 text-sm">
                    <div className="font-bold text-amber-300">
                        {nomeBirra} · Lotto {lotto} · {formato}
                    </div>
                    <div className="mt-0.5 text-xs">
                        Bottiglie attualmente segnalate come <strong>BIRRA SENZA ETICHETTA</strong>:{' '}
                        <strong className="text-white text-sm">{Math.round(unlabeledQty)} pz</strong>
                    </div>
                </div>

                <div className="space-y-2">
                    <label className="flex items-start gap-2 p-2.5 rounded-md border border-slate-600 bg-brew-dark cursor-pointer">
                        <input
                            type="radio"
                            name="labelingMode"
                            checked={mode === 'DISCHARGE'}
                            onChange={() => setMode('DISCHARGE')}
                            disabled={availableLabelLots.length === 0}
                            className="mt-1"
                        />
                        <div>
                            <div className="text-sm font-semibold text-white">
                                Scarica ora le etichette dal magazzino e segna come eseguito
                            </div>
                            <div className="text-xs text-slate-400">
                                {availableLabelLots.length > 0
                                    ? 'Aggiorna automaticamente la giacenza etichette e il costo reale del lotto.'
                                    : 'Nessuna etichetta disponibile in magazzino per questa birra. Caricale prima da "Carico Merce" o usa l\'opzione sotto.'}
                            </div>
                        </div>
                    </label>

                    <label className="flex items-start gap-2 p-2.5 rounded-md border border-slate-600 bg-brew-dark cursor-pointer">
                        <input
                            type="radio"
                            name="labelingMode"
                            checked={mode === 'MARK_DONE_ONLY'}
                            onChange={() => setMode('MARK_DONE_ONLY')}
                            className="mt-1"
                        />
                        <div>
                            <div className="text-sm font-semibold text-white">
                                Segna solo come eseguito (nessuno scarico ulteriore)
                            </div>
                            <div className="text-xs text-slate-400">
                                Usalo se le etichette sono già state scalate manualmente da Scarico Merce o fornite esternamente.
                            </div>
                        </div>
                    </label>
                </div>

                {mode === 'DISCHARGE' && availableLabelLots.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-800/60 border border-slate-700">
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-medium text-slate-300 mb-1">
                                Formato / Fornitore / Lotto Etichetta
                            </label>
                            <select
                                value={selectedLotKey}
                                onChange={e => setSelectedLotKey(e.target.value)}
                                className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 text-sm"
                                required
                            >
                                <option value="">Seleziona...</option>
                                {availableLabelLots.map(l => (
                                    <option key={l.key} value={l.key}>
                                        {`${l.marca || 'FORMATO N/D'} - ${l.fornitore || 'FORN. N/D'}${l.lotto !== 'NESSUN_LOTTO' ? ` - Lotto ${l.lotto}` : ''} (Giac: ${Math.round(l.giacenza)} pz)`}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-300 mb-1">
                                Etichette usate (pz)
                            </label>
                            <input
                                type="number"
                                min={1}
                                value={qtyToDischarge}
                                onChange={e => setQtyToDischarge(e.target.value)}
                                className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 text-sm font-mono text-right"
                                required
                            />
                        </div>
                    </div>
                )}

                <div className="flex justify-end gap-3 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-md bg-slate-700 hover:bg-slate-600 text-sm font-semibold text-white"
                    >
                        Annulla
                    </button>
                    <button
                        type="submit"
                        disabled={isSaving}
                        className="px-5 py-2 rounded-md bg-brew-green hover:bg-opacity-90 disabled:opacity-50 text-sm font-bold text-white"
                    >
                        {isSaving ? 'Salvataggio...' : 'Conferma Eseguito'}
                    </button>
                </div>
            </form>
        </Modal>
    );
};
