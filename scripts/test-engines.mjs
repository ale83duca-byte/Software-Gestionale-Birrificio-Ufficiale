/* global console, process */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

async function loadTsModule(relEntryPath) {
  const tmpFile = path.join(__dirname, `.tmp-test-${Date.now()}-${Math.random().toString(36).slice(2)}.cjs`);
  await esbuild.build({
    entryPoints: [path.join(rootDir, relEntryPath)],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['xlsx'],
    outfile: tmpFile,
    logLevel: 'silent',
  });
  try {
    return require(tmpFile);
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup errors
    }
  }
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

async function main() {
  console.log('Esecuzione unit test motori critici Brew Panda...\n');

  const brewing = await loadTsModule('utils/brewingCalculations.ts');
  const erp = await loadTsModule('utils/erpPrintAndXml.ts');

  test('normalizeFiscalPlato tronca al decimo di grado Plato', () => {
    assert.equal(brewing.normalizeFiscalPlato(12.49), 12.4);
    assert.equal(brewing.normalizeFiscalPlato(12.5), 12.5);
    assert.equal(brewing.normalizeFiscalPlato(11.999), 11.9);
    assert.equal(brewing.normalizeFiscalPlato(0), 0);
    assert.equal(brewing.normalizeFiscalPlato(-4.2), 0);
  });

  test('resolveEffectiveExciseRate rispetta scaglioni e anno fiscale', () => {
    assert.equal(brewing.resolveEffectiveExciseRate('MICRO_50', undefined, '2026'), 1.495);
    assert.equal(brewing.resolveEffectiveExciseRate('ARTIGIANALE_30', undefined, '2026'), 2.093);
    assert.equal(brewing.resolveEffectiveExciseRate('ARTIGIANALE_20', undefined, '2026'), 2.392);
    assert.equal(brewing.resolveEffectiveExciseRate('ORDINARIA', undefined, '2026'), 2.99);
    assert.equal(brewing.resolveEffectiveExciseRate('PERSONALIZZATA', 1.85, '2026'), 1.85);
    const opts2026 = brewing.getExciseOptionsForYear('2026');
    assert.equal(opts2026.length, 5);
  });

  test('sanitizeExcelCell neutralizza prefissi formula senza alterare numeri/testo pulito', () => {
    assert.equal(erp.sanitizeExcelCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(erp.sanitizeExcelCell('+1+1'), "'+1+1");
    assert.equal(erp.sanitizeExcelCell('-2*3'), "'-2*3");
    assert.equal(erp.sanitizeExcelCell('@cmd'), "'@cmd");
    assert.equal(erp.sanitizeExcelCell('IPA 33CL'), 'IPA 33CL');
    assert.equal(erp.sanitizeExcelCell(42.5), 42.5);
    assert.equal(erp.sanitizeExcelCell(-10), -10);
  });

  test('computeIvaSummaryGroups raggruppa correttamente aliquote miste (22%, 10%, 0%)', () => {
    const groups = erp.computeIvaSummaryGroups([
      { descrizione: 'Birra IPA', formato: 'BOTT. 33CL', lotto: 'L1', quantita: 10, prezzoUnitario: 2, imponibile: 20, aliquotaIva: 22 },
      { descrizione: 'Birra Lager', formato: 'FUSTO 30L', lotto: 'L2', quantita: 1, prezzoUnitario: 80, imponibile: 80, aliquotaIva: 22 },
      { descrizione: 'Trasporto agevolato', formato: '-', lotto: '-', quantita: 1, prezzoUnitario: 50, imponibile: 50, aliquotaIva: 10 },
      { descrizione: 'Cauzione fusti', formato: '-', lotto: '-', quantita: 1, prezzoUnitario: 60, imponibile: 60, aliquotaIva: 0 },
    ]);
    assert.equal(groups.length, 3);
    assert.deepEqual(groups[0], { aliquotaIva: 22, imponibile: 100, imposta: 22 });
    assert.deepEqual(groups[1], { aliquotaIva: 10, imponibile: 50, imposta: 5 });
    assert.deepEqual(groups[2], { aliquotaIva: 0, imponibile: 60, imposta: 0 });
  });

  test('buildProgressivoInvio e conforme a SDI [A-Z0-9]{5} e distinto tra anni diversi', () => {
    const p2025 = erp.buildProgressivoInvio('FT-1/2025', '2025-12-31');
    const p2026 = erp.buildProgressivoInvio('FT-1/2026', '2026-01-05');
    assert.match(p2025, /^[A-Z0-9]{5}$/);
    assert.match(p2026, /^[A-Z0-9]{5}$/);
    assert.notEqual(p2025, p2026);
    const sameNumDiffYearA = erp.buildProgressivoInvio('FT-001', '2025-05-10');
    const sameNumDiffYearB = erp.buildProgressivoInvio('FT-001', '2026-05-10');
    assert.notEqual(sameNumDiffYearA, sameNumDiffYearB);
  });

  test('validateFatturaPaInvoice blocca dati mancanti e approva anagrafiche complete', () => {
    const validInvoice = {
      id: 'INV1',
      numeroFattura: 'FT-12/2026',
      dataEmissione: '30/12/2026',
      cliente: 'PUB TEST SRL',
      ddtReferences: [{ orderId: 'O1', numeroDdt: '1/2026', dataDdt: '20/12/2026', totalNet: 100 }],
      lines: [{ ddtOrderId: 'O1', descrizione: 'IPA', formato: 'BOTT. 33CL', lotto: 'L1', quantita: 24, prezzoUnitario: 2.5, imponibile: 60, aliquotaIva: 22 }],
      imponibileTotale: 60,
      ivaTotale: 13.2,
      totaleDocumento: 73.2,
      modalitaPagamento: 'MP05',
      dataScadenzaPagamento: '30/01/2027',
      statoPagamento: 'DA_INCASSARE',
    };
    const validProfile = {
      ragioneSociale: 'Birrificio Test Srl',
      indirizzo: 'Via Roma 10',
      capCittaProvincia: '20100 Milano (MI)',
      partitaIva: '12345678901',
      codiceFiscale: '12345678901',
      codiceUnivocoSdi: '0000000',
      codiceAccisa: 'IT00MIA00001X',
      telefono: '',
      email: '',
      pec: 'amministrazione@pec.test.it',
      iban: '',
      regimeFiscale: 'RF01',
      scaglioneAccisa: 'MICRO_50',
      internalClientName: 'TEST',
    };
    const validClient = {
      id: 'C1',
      nome: 'PUB TEST',
      ragioneSociale: 'Pub Test Srl',
      sedeSociale: 'Via Verdi 5',
      cap: '20121',
      comune: 'Milano',
      provincia: 'MI',
      partitaIva: '98765432109',
      codiceUnivocoSdi: '0000000',
      pec: 'pub@pec.test.it',
    };

    assert.deepEqual(erp.validateFatturaPaInvoice(validInvoice, validProfile, validClient), []);

    const errorsMissing = erp.validateFatturaPaInvoice(
      { ...validInvoice, lines: [] },
      { ...validProfile, partitaIva: '', indirizzo: '' },
      { ...validClient, partitaIva: '', pec: '' }
    );
    assert.ok(errorsMissing.length >= 5);
  });

  console.log(`\nTutti i ${passed} test superati con successo.`);
}

main().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exit(1);
});
