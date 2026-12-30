
import React, { useState, useMemo, useEffect } from 'react';
import { Modal } from './Modal';
import { addMovementsAndSync, getBreweryData, isInternalOwner } from '../services/dataService';
import type { Movement } from '../types';
import { TIPOLOGIE_PRODOTTI, STD_NOMI_MAGAZZINO, LABEL_FORMATS } from '../constants';
import { useToast } from '../hooks/useToast';
import { useTranslation } from '../i18n';

interface LoadGoodsModalProps {
    selectedYear: string;
    onClose: () => void;
}

const expirationTypes = ["MALTI", "LUPPOLI", "LIEVITI", "ADDITIVI"];
const CUSTOM_FORMAT_OPTION = '__ALTRO__';

export const LoadGoodsModal: React.FC<LoadGoodsModalProps> = ({ selectedYear, onClose }) => {
    const [tipologia, setTipologia] = useState('');
    const [nome, setNome] = useState('');
    const [marca, setMarca] = useState('');
    const [labelFormatChoice, setLabelFormatChoice] = useState('33CL');
    const [customLabelFormat, setCustomLabelFormat] = useState('');
    const [fornitore, setFornitore] = useState('');
    const [kgLitriPz, setKgLitriPz] = useState('');
    const [prezzo, setPrezzo] = useState('');
    const [nFattura, setNFattura] = useState('');
    const [lottoFornitore, setLottoFornitore] = useState('');
    const [dataScadenza, setDataScadenza] = useState('');
    const [internalBeerNames, setInternalBeerNames] = useState<string[]>([]);
    const [existingSuppliers, setExistingSuppliers] = useState<string[]>([]);
    const { showToast } = useToast();
    const { t } = useTranslation();

    useEffect(() => {
        const loadMeta = async () => {
            const data = await getBreweryData(selectedYear);
            if (!data) return;

            const internalClientIds = new Set(
                (data.CLIENTI || [])
                    .filter(c => isInternalOwner(data, c.nome))
                    .map(c => c.id)
            );

            const beerNames = Array.from(
                new Set(
                    (data.BIRRE || [])
                        .filter(b => internalClientIds.has(b.clienteId))
                        .map(b => b.nomeBirra.trim())
                        .filter(Boolean)
                )
            ).sort((a, b) => a.localeCompare(b));
            setInternalBeerNames(beerNames);

            const suppliers = Array.from(
                new Set(
                    (data.MOVIMENTAZIONE || [])
                        .map(m => (m.FORNITORE || '').trim().toUpperCase())
                        .filter(Boolean)
                )
            ).sort((a, b) => a.localeCompare(b));
            setExistingSuppliers(suppliers);
        };
        loadMeta();
    }, [selectedYear]);
    
    const isLabelType = tipologia === 'ETICHETTE';
    const standardNames = useMemo(() => STD_NOMI_MAGAZZINO[tipologia] || [], [tipologia]);
    const needsExpiration = useMemo(() => expirationTypes.includes(tipologia), [tipologia]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const quantity = parseFloat(kgLitriPz.replace(',', '.'));
        const price = parseFloat(prezzo.replace(',', '.'));

        if (!tipologia || !nome || !kgLitriPz) {
            showToast("Tipologia, Nome e Quantità sono obbligatori.", 'error');
            return;
        }
        if (isNaN(quantity) || quantity <= 0) {
            showToast("La quantità deve essere un numero valido e maggiore di zero.", 'error');
            return;
        }
        if (isNaN(price) || price <= 0) {
            showToast(t('loadGoods.priceRequiredError'), 'error');
            return;
        }
        if (needsExpiration && !dataScadenza) {
            showToast("La data di scadenza è obbligatoria per questa tipologia di prodotto.", 'error');
            return;
        }

        let finalMarca = marca;
        let finalFornitore = fornitore.trim();

        if (isLabelType) {
            const rawFmt = labelFormatChoice === CUSTOM_FORMAT_OPTION ? customLabelFormat : labelFormatChoice;
            finalMarca = rawFmt.replace(/\|/g, ' ').trim().toUpperCase();
            if (!finalMarca) {
                showToast("Indica la tipologia/formato dell'etichetta (es. 33CL, 50CL, 75CL o formato personalizzato).", 'error');
                return;
            }
            if (!finalFornitore) {
                showToast("Per le etichette è obbligatorio definire il fornitore.", 'error');
                return;
            }
        }

        let formattedScadenza = '';
        if (needsExpiration && dataScadenza) { // dataScadenza is 'YYYY-MM-DD'
            const [year, month, day] = dataScadenza.split('-').map(Number);
            formattedScadenza = new Date(year, month - 1, day).toLocaleDateString('it-IT');
        }

        const newMovement: Movement = {
            DATA: new Date().toLocaleDateString('it-IT'),
            TIPOLOGIA: tipologia,
            NOME: nome.replace(/\|/g, ' ').trim(),
            MARCA: finalMarca,
            FORNITORE: finalFornitore,
            KG_LITRI_PZ: isLabelType ? Math.round(quantity) : parseFloat(quantity.toFixed(2)),
            PREZZO: parseFloat(price.toFixed(4)),
            N_FATTURA: nFattura.trim(),
            LOTTO_FORNITORE: lottoFornitore.trim(),
            LOTTO_PRODUZIONE: '',
            DATA_SCADENZA: needsExpiration ? formattedScadenza : undefined,
        };

        await addMovementsAndSync(selectedYear, [newMovement]);
        showToast("Carico registrato con successo!", 'success');
        onClose();
    };

    const renderNomeInput = () => {
        if (isLabelType) {
            return (
                <>
                    <select
                        value={nome}
                        onChange={(e) => setNome(e.target.value)}
                        className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
                        required
                    >
                        <option value="">Seleziona birra Birrificio Centrale...</option>
                        {internalBeerNames.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                    {internalBeerNames.length === 0 && (
                        <p className="text-xs text-amber-300 mt-1">
                            Nessuna birra interna trovata in Anagrafica per il Birrificio Centrale.
                        </p>
                    )}
                </>
            );
        }
        if (standardNames.length > 0) {
            return (
                 <select
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
                    required
                >
                    <option value="">Seleziona...</option>
                    {standardNames.map(name => <option key={name} value={name}>{name}</option>)}
                </select>
            );
        }
        return (
             <input
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
                required
            />
        );
    };

    return (
        <Modal title={`Carico Merce - ${selectedYear}`} isOpen={true} onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-3">
                <Field label="Tipologia">
                     <select
                        value={tipologia}
                        onChange={(e) => {
                            const nextTip = e.target.value;
                            setTipologia(nextTip);
                            setNome('');
                            setMarca('');
                            setLabelFormatChoice('33CL');
                            setCustomLabelFormat('');
                        }}
                        className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
                        required
                    >
                        <option value="">Seleziona una tipologia</option>
                        {TIPOLOGIE_PRODOTTI.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                </Field>
                <Field label={isLabelType ? "Nome Birra (Birrificio Centrale)" : "Nome Prodotto"}>{renderNomeInput()}</Field>
                {isLabelType ? (
                    <Field label="Tipologia / Formato Etichetta">
                        <div className="space-y-2">
                            <select
                                value={labelFormatChoice}
                                onChange={(e) => setLabelFormatChoice(e.target.value)}
                                className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
                                required
                            >
                                {LABEL_FORMATS.map(fmt => (
                                    <option key={fmt} value={fmt}>{fmt}</option>
                                ))}
                                <option value={CUSTOM_FORMAT_OPTION}>Altro formato...</option>
                            </select>
                            {labelFormatChoice === CUSTOM_FORMAT_OPTION && (
                                <Input
                                    value={customLabelFormat}
                                    onChange={setCustomLabelFormat}
                                    placeholder="Es. LATTINA 33CL, MAGNUM 1.5L..."
                                    required
                                />
                            )}
                        </div>
                    </Field>
                ) : (
                    <Field label="Marca"><Input value={marca} onChange={setMarca} /></Field>
                )}
                <Field label={isLabelType ? "Fornitore *" : "Fornitore"}>
                    <input
                        list="suppliers-datalist"
                        value={fornitore}
                        onChange={(e) => setFornitore(e.target.value)}
                        required={isLabelType}
                        placeholder={isLabelType ? "Es. Tipografia / Etichettificio..." : ""}
                        className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
                    />
                    <datalist id="suppliers-datalist">
                        {existingSuppliers.map(s => <option key={s} value={s} />)}
                    </datalist>
                </Field>
                <Field label={isLabelType ? "Quantità (Pezzi / Etichette)" : "Kg/Litri/Pz"}>
                    <Input value={kgLitriPz} onChange={setKgLitriPz} required type="text" pattern="[0-9.,]*" />
                </Field>
                {needsExpiration && (
                    <Field label="Data di Scadenza"><Input value={dataScadenza} onChange={setDataScadenza} type="date" required/></Field>
                )}
                <Field label="N. Fattura"><Input value={nFattura} onChange={setNFattura} /></Field>
                <Field label={isLabelType ? "Lotto Fornitore (facoltativo per bobine)" : "Lotto Fornitore"}>
                    <Input value={lottoFornitore} onChange={setLottoFornitore} placeholder={isLabelType ? "Lasciare vuoto se assente in bobina" : ""} />
                </Field>
                <Field label={isLabelType ? "Prezzo a singola etichetta (€)" : t('loadGoods.price')}>
                    <Input 
                        value={prezzo} 
                        onChange={setPrezzo} 
                        required 
                        type="text" 
                        pattern="[0-9.,]*"
                        placeholder={isLabelType ? "Es. 0.045" : ""}
                        title={isLabelType ? "Inserisci il prezzo unitario per singola etichetta (fino a 4 decimali)" : t('loadGoods.priceTooltip')}
                    />
                </Field>

                <div className="pt-5 flex justify-end">
                    <button
                        type="submit"
                        className="bg-brew-green text-white font-bold py-2 px-6 rounded-md hover:bg-opacity-80 transition-all"
                    >
                        Registra Carico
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
    return (
        <input
            {...rest}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-full bg-brew-dark p-2 rounded-md border border-slate-600 focus:ring-brew-accent focus:border-brew-accent"
        />
    );
};