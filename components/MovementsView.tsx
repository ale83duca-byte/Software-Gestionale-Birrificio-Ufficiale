import React, { useState, useEffect } from 'react';
import { getSheetData, deleteMovementByIdAndSync, deleteMovementByIndexAndSync } from '../services/dataService';
import type { Movement } from '../types';
import { COL_MOV } from '../constants';
import { EditMovementModal } from './EditMovementModal';

interface MovementsViewProps {
    selectedYear: string;
    searchTerm: string;
    onRefresh: () => void;
}

export type MovementWithIndex = Movement & { originalIndex: number };

export const MovementsView: React.FC<MovementsViewProps> = ({ selectedYear, searchTerm, onRefresh }) => {
    const [movements, setMovements] = useState<MovementWithIndex[]>([]);
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; movementIndex: number; movementId?: string } | null>(null);
    const [editingMovement, setEditingMovement] = useState<MovementWithIndex | null>(null);

    useEffect(() => {
        const loadMovements = async () => {
            const data = await getSheetData(selectedYear, 'MOVIMENTAZIONE');
            let allMovements = (data as Movement[])
                .map((mov, index) => ({ ...mov, originalIndex: index }))
                .filter(mov => mov.N_FATTURA !== 'RIPORTO_ANNO_PREC');
            
            // Sort chronologically by DATA
            allMovements.sort((a, b) => {
                try {
                    const dateA = a.DATA ? new Date(a.DATA.split('/').reverse().join('-')).getTime() : 0;
                    const dateB = b.DATA ? new Date(b.DATA.split('/').reverse().join('-')).getTime() : 0;
                    return dateA - dateB;
                } catch {
                    return 0;
                }
            });

            if (searchTerm) {
                const lowercasedFilter = searchTerm.toLowerCase();
                const filtered = allMovements.filter(item => {
                    return Object.values(item).some(val =>
                        String(val).toLowerCase().includes(lowercasedFilter)
                    );
                });
                setMovements(filtered);
            } else {
                setMovements(allMovements);
            }
        };

        loadMovements();
    }, [selectedYear, searchTerm, onRefresh]);

    const handleContextMenu = (e: React.MouseEvent, mov: MovementWithIndex) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY, movementIndex: mov.originalIndex, movementId: mov.ID });
    };

    const handleDelete = async (index: number, movementId?: string) => {
        if (window.confirm("Sei sicuro di voler eliminare questo movimento? L'azione è irreversibile.")) {
            if (movementId) {
                await deleteMovementByIdAndSync(selectedYear, movementId);
            } else {
                await deleteMovementByIndexAndSync(selectedYear, index);
            }
            onRefresh();
        }
        setContextMenu(null);
    };

    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        window.addEventListener('click', handleClick);
        return () => window.removeEventListener('click', handleClick);
    }, []);

    const isLoadMovement = (mov: Movement) => mov.KG_LITRI_PZ > 0 && mov.LOTTO_PRODUZIONE === '';

    return (
        <div className="bg-brew-dark-secondary p-4 rounded-lg shadow-lg relative">
            <h2 className="text-2xl font-bold text-brew-accent mb-4">📄 Movimenti Magazzino - {selectedYear}</h2>
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-left text-gray-300">
                    <thead className="text-xs text-brew-dark uppercase bg-brew-accent">
                        <tr>
                            {COL_MOV.map(col => (
                                <th 
                                    key={col} 
                                    scope="col" 
                                    className="px-4 py-3"
                                >
                                    {col}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {movements.map((mov) => (
                            <tr 
                                key={mov.ID || mov.originalIndex} 
                                className={`border-b border-slate-700 hover:bg-slate-600 ${isLoadMovement(mov) ? 'cursor-pointer' : 'cursor-context-menu'}`}
                                onContextMenu={(e) => handleContextMenu(e, mov)}
                                onClick={() => { if (isLoadMovement(mov)) setEditingMovement(mov) }}
                            >
                                {COL_MOV.map(col => (
                                    <td key={col} className="px-4 py-2">
                                        {col === 'KG_LITRI_PZ' && typeof mov[col as keyof Movement] === 'number'
                                            ? (mov[col as keyof Movement] as number).toFixed(2)
                                            : mov[col as keyof Movement]}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {movements.length === 0 && (
                <p className="text-center text-slate-400 mt-8">Nessun movimento trovato per l'anno corrente (l'inventario iniziale è nascosto). Inizia registrando un carico merce o una cotta.</p>
            )}

            {contextMenu && (
                <div 
                    style={{ top: contextMenu.y, left: contextMenu.x }}
                    className="absolute z-10 bg-brew-dark border border-slate-600 rounded-md shadow-lg"
                >
                    <button
                        onClick={() => handleDelete(contextMenu.movementIndex, contextMenu.movementId)}
                        className="w-full text-left px-4 py-2 text-sm text-red-500 hover:bg-brew-dark-secondary"
                    >
                        Elimina
                    </button>
                </div>
            )}
            {editingMovement && (
                <EditMovementModal
                    selectedYear={selectedYear}
                    movementToEdit={editingMovement}
                    onClose={() => {
                        setEditingMovement(null);
                        onRefresh();
                    }}
                />
            )}
        </div>
    );
};