
import React, { useState, useMemo, useEffect } from 'react';
import { Modal } from './Modal';
import { addMovementsAndSync, getBreweryData } from '../services/dataService';
import type { Movement, WarehouseItem, RawWarehouseItem } from '../types';
import { TIPOLOGIE_PRODOTTI } from '../constants';
import { useToast } from '../hooks/useToast';

interface DischargeGoodsModalProps {
    selectedYear: string;
    onClose: () => void;
}

export const DischargeGoodsModal: React.FC<DischargeGoodsModalProps> = ({ selectedYear, onClose }) => {
    const [tipologia, setTipologia] = useState('');
    const [nome, setNome] = useState('');
    const [lottoFornitore, setLottoFornitore] = useState('');
    const [qta, setQta] = useState('');
    const [causale, setCausale] = useState('');
    const { showToast } = useToast();

    const [allMovements, setAllMovements] = useState<Movement[]>([]);
    const [warehouseStock, setWarehouseStock] = useState<WarehouseItem[]>([]);

     useEffect(() => {
        const loadData = async () => {
            const data = await getBreweryData(selectedYear);
            if (!data) return;
            setAllMovements(data.MOVIMENTAZIONE);
            const stockMap = new Map<string, WarehouseItem>();
            (data.MAGAZZINO as RawWarehouseItem[]).forEach(item => {
                const key = `${item.TIPOLOGIA}|${item.NOME}`;
                const existing = stockMap.get(key) || { TIPOLOGIA: item.TIPOLOGIA, NOME: item.NOME, GIACENZA: 0 };
                existing.GIACENZA += item.GIACENZA;
                stockMap.set(key, existing);
            });
            setWarehouseStock(Array.from(stockMap.values()));
        };
        loadData();
    }, [selectedYear]);

     const ingredientLotsStock = useMemo(() => {
        const stock: Record<string, { key: string; lotto: string; giacenza: number; marca: string; fornitore: string }[]> = {};
        const lotStockMap: Record<string, number> = {};
        const lotDetailsMap: Record<string, { tip: string; nome: string; marca: string; fornitore: string; lotto: string }> = {};

        allMovements.forEach(m => {
            if (m.NOME) {
                const tipNorm = (m.TIPOLOGIA || '').toUpperCase().trim();
                const nomeNorm = m.NOME.toUpperCase().trim();
                const marcaNorm = (m.MARCA || '').toUpperCase().trim();
                const fornNorm = (m.FORNITORE || '').toUpperCase().trim();
                const lottoNorm = (m.LOTTO_FORNITORE || '').toUpperCase().trim() || 'SENZA_LOTTO';
                const key = `${tipNorm}|${nomeNorm}|${marcaNorm}|${fornNorm}|${lottoNorm}`;
                lotStockMap[key] = (lotStockMap[key] || 0) + m.KG_LITRI_PZ;
                if (m.KG_LITRI_PZ > 0 && !lotDetailsMap[key]) {
                    lotDetailsMap[key] = { tip: tipNorm, nome: nomeNorm, marca: marcaNorm, fornitore: fornNorm, lotto: lottoNorm };
                }
            }
        });
        
        Object.entries(lotStockMap).forEach(([key, giacenza]) => {
            if (giacenza >= 0.01) {
                const [tip, nome, marca, fornitore, lotto] = key.split('|');
                const details = lotDetailsMap[key] || { tip, nome, marca, fornitore, lotto };
                const bucketKey = `${details.tip}|${details.nome}`;
                if (!stock[bucketKey]) stock[bucketKey] = [];
                stock[bucketKey].push({ key, lotto: details.lotto, giacenza, marca: details.marca, fornitore: details.fornitore });
            }
        });
        return stock;
    }, [allMovements]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const quantity = parseFloat(qta.replace(',', '.'));
        if (!tipologia || !nome || !lottoFornitore || isNaN(quantity) || quantity <= 0) {
            showToast("Tutti i campi sono obbligatori e la quantità deve essere valida.", 'error');
            return;
        }

        const bucketKey = `${tipologia.toUpperCase().trim()}|${nome.toUpperCase().trim()}`;
        const availableLots = ingredientLotsStock[bucketKey] || [];
        const selectedLot = availableLots.find(l => l.key === lottoFornitore);

        if (!selectedLot) {
            showToast(`Lotto selezionato non trovato per il prodotto "${nome}".`, 'error');
            return;
        }

        if (quantity > selectedLot.giacenza + 0.001) {
            const lotLabel = selectedLot.lotto === 'SENZA_LOTTO' ? 'Senza Lotto (Riporto)' : selectedLot.lotto;
            showToast(`Quantità insufficiente in magazzino per il lotto ${lotLabel}. Disponibili: ${selectedLot.giacenza.toFixed(2)}, Richiesti: ${quantity}`, 'error');
            return;
        }

        const newMovement: Movement = {
            DATA: new Date().toLocaleDateString('it-IT'),
            TIPOLOGIA: tipologia,
            NOME: nome,
            MARCA: selectedLot.marca,
            FORNITORE: selectedLot.fornitore,
            KG_LITRI_PZ: tipologia === 'ETICHETTE' ? -Math.round(quantity) : -parseFloat(quantity.toFixed(2)),
            N_FATTURA: `SCARICO_GENERICO_${Date.now()}`,
            LOTTO_FORNITORE: selectedLot.lotto === 'SENZA_LOTTO' ? '' : selectedLot.lotto,
            LOTTO_PRODUZIONE: causale || 'SCARICO GENERICO',
        };

        await addMovementsAndSync(selectedYear, [newMovement]);
        showToast("Scarico registrato con successo!", 'success');
        onClose();
    };

    const isLabelType = tipologia === 'ETICHETTE';
    const currentLots = tipologia && nome ? (ingredientLotsStock[`${tipologia.toUpperCase().trim()}|${nome.toUpperCase().trim()}`] || []) : [];

    return (
        <Modal title={`Scarico Merce Generico - ${selectedYear}`} isOpen={true} onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-3">
                <Field label="Tipologia">
                     <select value={tipologia} onChange={(e) => {setTipologia(e.target.value); setNome(''); setLottoFornitore('');}} className="w-full bg-brew-dark p-2 rounded-md border border-slate-600" required>
                        <option value="">Seleziona...</option>
                        {TIPOLOGIE_PRODOTTI.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                </Field>
                 <Field label={isLabelType ? "Nome Birra" : "Nome Prodotto"}>
                     <select value={nome} onChange={(e) => {setNome(e.target.value); setLottoFornitore('');}} className="w-full bg-brew-dark p-2 rounded-md border border-slate-600" required disabled={!tipologia}>
                        <option value="">Seleziona...</option>
                        {warehouseStock.filter(s => s.TIPOLOGIA === tipologia).map(s => <option key={s.NOME} value={s.NOME}>{s.NOME}</option>)}
                    </select>
                </Field>
                <Field label={isLabelType ? "Formato / Fornitore / Lotto" : "Lotto Fornitore"}>
                     <select value={lottoFornitore} onChange={(e) => setLottoFornitore(e.target.value)} className="w-full bg-brew-dark p-2 rounded-md border border-slate-600" required disabled={!nome}>
                        <option value="">Seleziona...</option>
                        {currentLots.map(l => (
                            <option key={l.key} value={l.key}>
                                {isLabelType
                                    ? `${l.marca || 'FORMATO N/D'} - ${l.fornitore || 'FORN. N/D'}${l.lotto !== 'SENZA_LOTTO' ? ` - Lotto ${l.lotto}` : ''} (Giac: ${Math.round(l.giacenza)} pz)`
                                    : `${l.lotto === 'SENZA_LOTTO' ? 'SENZA LOTTO (RIPORTO)' : l.lotto}${l.marca ? ` - ${l.marca}` : ''} (Giac: ${l.giacenza.toFixed(2)})`}
                            </option>
                        ))}
                    </select>
                </Field>
                <Field label={isLabelType ? "Pezzi da Scaricare" : "Quantità da Scaricare"}><Input value={qta} onChange={setQta} required type="text" pattern="[0-9.,]*" /></Field>
                <Field label="Causale (opzionale)"><Input value={causale} onChange={setCausale} placeholder="Es. Rottura, Scarto bobina, Campionatura..." /></Field>

                <div className="pt-5 flex justify-end">
                    <button type="submit" className="bg-brew-red text-white font-bold py-2 px-6 rounded-md hover:bg-opacity-80 transition-all">
                        Registra Scarico
                    </button>
                </div>
            </form>
        </Modal>
    );
};

const Field: React.FC<{label: string, children: React.ReactNode}> = ({ label, children }) => (
    <div>
        <label className="block text-sm font-medium text-gray-300 mb-1">{label}</label>
        {children}
    </div>
);

const Input = (props: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { value: string; onChange: (val: string) => void}) => {
    const { value, onChange, ...rest } = props;
    return <input {...rest} value={value} onChange={(e) => onChange(e.target.value)} className="w-full bg-brew-dark p-2 rounded-md border border-slate-600" />;
};