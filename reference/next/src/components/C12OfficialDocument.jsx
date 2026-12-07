'use client';

import React from 'react';
import {
  cleanLineNomenclature,
  formatC12BeneficiaryIdentity,
  formatC12DisplayNumber,
  formatC12LineDesignation,
  hasC12ConsumableItems,
  toArabicUnitName,
} from '@/lib/c12-display';

import { formatDate as formatDisplayDate } from '@/lib/date-format';
// Official form « نموذج 711-101 »: 18 article rows, then 2 rows whose right part
// carries the « (2) » strike-out note.
const ROWS_PER_PAGE = 18;

function formatDate(value) {
  return formatDisplayDate(value, '................................');
}

function chunks(items, size) {
  const result = [];
  const source = items.length ? items : [{}];
  for (let index = 0; index < source.length; index += size) {
    result.push(source.slice(index, index + size));
  }
  return result;
}

function textOrDots(value, dots = '................................') {
  if (value === null || value === undefined || value === '') return dots;
  if (typeof value === 'object') {
    return value.label_ar || value.name || value.full_name_ar || dots;
  }
  return String(value);
}

function extractString(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') return val.label_ar || val.name || val.full_name_ar || '';
  return String(val);
}

function extractArabicString(val) {
  const value = extractString(val).trim();
  return /[\u0600-\u06FF]/.test(value) ? value : '';
}

function SignatureLines({ date, rank, name, combinedRankName = false }) {
  const rankStr = extractString(rank);
  const nameStr = extractString(name);
  if (combinedRankName) {
    return (
      <div className="c12-signature-lines">
        <div><b>التاريخ :</b> <span dir="ltr">{textOrDots(formatDate(date))}</span></div>
        <div><b>الرتبة و الاسم :</b> {textOrDots([rankStr, nameStr].filter(Boolean).join(' ') || '')}</div>
        <div><b>الإمضاء :</b> ........................</div>
      </div>
    );
  }

  return (
    <div className="c12-signature-lines">
      <div><b>التاريخ :</b> <span dir="ltr">{textOrDots(formatDate(date))}</span></div>
      <div><b>الرتبة :</b> {textOrDots(rankStr)}</div>
      <div><b>الاسم :</b> {textOrDots(nameStr)}</div>
      <div><b>الإمضاء :</b> ........................</div>
    </div>
  );
}

function C12Page({ doc, org, lines, copyNumber, copyCount, pageNumber, pageCount, showStockBalance, boldItems }) {
  const rawSnapshot = doc.snapshot;
  const snapshot = typeof rawSnapshot === 'string'
    ? (() => { try { return JSON.parse(rawSnapshot); } catch { return {}; } })()
    : (rawSnapshot || {});
  const snapshotOrg = snapshot.organization || {};
  const sourceUnit = snapshot.source_unit || {};
  const targetUnit = snapshot.target_unit || {};
  const movementKind = snapshot.movement_kind === 'restitution' ? 'restitution' : 'distribution';
  const accountingUnitName = toArabicUnitName(
    sourceUnit.name_ar
      || doc.source_unit_name_ar
      || sourceUnit.name
      || doc.source_unit_name
      || targetUnit.name_ar
      || doc.target_unit_name_ar
      || targetUnit.name
      || doc.target_unit_name
      || ''
  );
  const accountingParentName = toArabicUnitName(
    sourceUnit.parent_name_ar
      || doc.source_unit_parent_name_ar
      || sourceUnit.parent_name
      || doc.source_unit_parent_name
      || targetUnit.parent_name_ar
      || doc.target_unit_parent_name_ar
      || targetUnit.parent_name
      || doc.target_unit_parent_name
      || snapshotOrg.managing_service_ar
      || org?.managing_service_ar
      || snapshotOrg.managing_service
      || org?.managing_service
      || ''
  );
  const institutionAcronym = snapshotOrg.institution_acronym_fr
    || org?.institution_acronym_fr
    || 'E.S.G';
  
  const beneficiaryPersonnel = snapshot.beneficiary_personnel || snapshot.personnel || {};
  const beneficiaryName = extractArabicString(
    beneficiaryPersonnel.full_name_ar || snapshot.receiver_name_ar || snapshot.receiver_name || ''
  );
  const beneficiaryRank = extractArabicString(
    beneficiaryPersonnel.rank_label_ar || snapshot.receiver_rank_ar || snapshot.receiver_rank || ''
  );
  const beneficiaryIdentity = formatC12BeneficiaryIdentity(beneficiaryRank, beneficiaryName);
  // Receiving service, printed in box 19 above the beneficiary's rank and name.
  const receivingUnitName = toArabicUnitName(
    targetUnit.name_ar || doc.target_unit_name_ar || targetUnit.name || doc.target_unit_name || ''
  );
  const hasConsumableItems = hasC12ConsumableItems(doc.items);
  const documentTitle = String(doc.title || '').trim();
  const documentNotes = String(doc.notes || '').trim();
  const observationTitle = /^(?:سند\s*C\s*12|bon\s+(?:de\s+)?c\s*12)$/i.test(documentTitle)
    ? '' : documentTitle;
  
  const paddedLines = [...lines];
  while (paddedLines.length < ROWS_PER_PAGE) paddedLines.push({});

  return (
    <section className="c12-sheet" dir="rtl" aria-label={`سند C12 رقم ${doc.number}`}>
      <div className="c12-topline">
        <strong>نموذج 711-101</strong>
      </div>
      <table className="c12-meta-table">
        <colgroup>
          <col style={{ width: '29%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '38%' }} />
          <col style={{ width: '20%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td rowSpan="2" className="c12-meta-cell c12-formation">
              <span className="c12-field-number">1</span>
              <div className="c12-meta-label">التشكيلة المعنية بالمحاسبة</div>
              <strong>{textOrDots(accountingParentName)}</strong>
              <strong>{textOrDots(accountingUnitName)}</strong>
            </td>
            <td rowSpan="2" className="c12-meta-cell c12-unit">
              <span className="c12-field-number">2</span>
              <div className="c12-meta-label">وحدة المصلحة</div>
              <strong dir="ltr">{institutionAcronym}</strong>
            </td>
            <td rowSpan="2" className="c12-meta-cell c12-title">
              <span className="c12-field-number">3</span>
              <div className="c12-title-stack">
                <div className={`c12-kind-item ${movementKind !== 'distribution' ? 'c12-struck' : ''}`}>توزيــــــــــــع</div>
                <div className="c12-model-title">سند (1) ج 12 <span dir="ltr">C</span></div>
                <div className={`c12-kind-item ${movementKind !== 'restitution' ? 'c12-struck' : ''}`}>استرجاع</div>
                <div className="c12-subtext">
                  العتاد <span className={hasConsumableItems ? 'c12-struck' : undefined}>غير</span> (2) المستهلك
                </div>
              </div>
            </td>
            <td className="c12-meta-cell c12-reference">
              <div>
                <b>رقم:</b>{' '}
                <strong className="c12-document-number" dir="ltr">
                  {textOrDots(formatC12DisplayNumber(doc.number))}
                </strong>
              </div>
            </td>
          </tr>
          <tr>
            <td className="c12-meta-cell c12-reference">
              <div><b>أمر بالحركة:</b> <span dir="ltr">{snapshot.movement_order ? snapshot.movement_order : ''}</span></div>
            </td>
          </tr>
        </tbody>
      </table>

      <div className="c12-lines-wrap">
      <table className="c12-lines-table">
        <colgroup>
          <col style={{ width: '3%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '23%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '5%' }} />
          <col style={{ width: '6%' }} />
          <col style={{ width: '9%' }} />
          <col style={{ width: '6%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '6%' }} />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan="2"><span className="c12-field-number">6</span><span>الرقم</span></th>
            <th colSpan="2" className="c12-group-heading">رقم</th>
            <th className="c12-group-heading"><span className="c12-field-number">9</span>تعيين المواد</th>
            <th colSpan="3" className="c12-quantity-heading">الكميات</th>
            <th rowSpan="2"><span className="c12-field-number">13</span><span>سعر الوحدة</span></th>
            <th rowSpan="2"><span className="c12-field-number">14</span><span>الموجود في<br />الوحدة<br />بعد تنفيذ</span></th>
            <th rowSpan="2"><span className="c12-field-number">15</span><span>تدقيق</span></th>
          </tr>
          <tr>
            <th><span className="c12-field-number">7</span><span>الرمز</span></th>
            <th><span className="c12-field-number">8</span><span>المدونة</span></th>
            <th><span>و أرقام التسجيل إن وجدت</span></th>
            <th><span className="c12-field-number">10</span><span>المطلوبة</span></th>
            <th><span className="c12-field-number">11</span><span>المسلمة</span></th>
            <th><span className="c12-field-number">12</span><span>الباقية تحت<br />الحساب</span></th>
          </tr>
        </thead>
        <tbody>
          {paddedLines.map((line, index) => {
            const hasData = Boolean(line.nomenclature || line.designation || line.article_code || line.serial_number || line.registration_number);
            const lineNum = hasData ? String((pageNumber - 1) * ROWS_PER_PAGE + index + 1).padStart(2, '0') : '';
            const hasSerial = Boolean(line.serial_number && String(line.serial_number).trim());
            const serialDisplay = hasSerial ? String(line.serial_number).trim() : (hasData ? '/' : '');

            const lineNom = cleanLineNomenclature(line.nomenclature || line.designation, Boolean(line.component_id));
            // Equipment lines show their brand and model next to the designation.
            const cleanNom = line.equipment_id ? formatC12LineDesignation(lineNom, line.brand, line.model) : lineNom;
            const qtyLiv = (line.quantity_delivered !== undefined && line.quantity_delivered !== null && line.quantity_delivered !== '')
              ? String(line.quantity_delivered).padStart(2, '0')
              : '';
            const qtyReq = (line.quantity_requested !== undefined && line.quantity_requested !== null && line.quantity_requested !== '')
              ? String(line.quantity_requested).padStart(2, '0')
              : '';

            return (
              <tr key={line.id || `blank-${index}`}>
                <td style={{ textAlign: 'center', fontWeight: 'bold' }}>{lineNum}</td>
                <td style={{ textAlign: 'center' }} />
                <td className="c12-designation" style={boldItems ? { fontWeight: 800 } : undefined}>
                  <span dir="auto">{cleanNom || ''}</span>
                </td>
                <td dir="ltr" style={{ textAlign: 'center', fontWeight: boldItems ? 800 : undefined }}>
                  {serialDisplay}
                </td>
                <td style={{ textAlign: 'center', fontWeight: boldItems ? 800 : undefined }}>{qtyReq}</td>
                <td style={{ textAlign: 'center', fontWeight: boldItems ? 800 : 'bold' }}>{qtyLiv}</td>
                <td style={{ textAlign: 'center' }}>{line.quantity_remaining ?? ''}</td>
                <td dir="ltr" style={{ textAlign: 'center' }}>{line.unit_price ?? ''}</td>
                <td style={{ textAlign: 'center' }}>{showStockBalance ? (line.quantity_after ?? '') : ''}</td>
                <td style={{ textAlign: 'center' }}>{line.audit_note || ''}</td>
              </tr>
            );
          })}
          <tr className="c12-note-row">
            <td colSpan="3" rowSpan="2" className="c12-strike-note">
              <div>أشطب العبارة غير الملائمة</div>
              <div><span className="c12-note-mark">(2)</span> العتاد المستهلك أشطب العبارة غير</div>
            </td>
            {Array.from({ length: 7 }, (_, cell) => <td key={cell} />)}
          </tr>
          <tr className="c12-note-row">
            {Array.from({ length: 7 }, (_, cell) => <td key={cell} />)}
          </tr>
        </tbody>
      </table>
      </div>

      <table className="c12-footer-table">
        <colgroup>
          <col style={{ width: '38%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '20%' }} />
          <col style={{ width: '20%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td>
              <span className="c12-field-number">16</span>
              <strong>سبب الحركة</strong>
              <div className="c12-movement-reason">{extractArabicString(snapshot.movement_reason) || ''}</div>
              <SignatureLines
                date={doc.executed_at || doc.issued_at || doc.created_at}
                rank={extractArabicString(snapshot.issuer_rank_ar || snapshot.issuer_rank)}
                name={extractArabicString(snapshot.issuer_name_ar || snapshot.issuer_name || snapshot.issuing_officer)}
                combinedRankName={true}
              />
            </td>
            <td>
              <span className="c12-field-number">17</span>
              <strong>العتاد المستلم<br />المعين في العمود رقم 11</strong>
              <SignatureLines
                date={doc.receiving_validated_at}
                rank=""
                name=""
              />
            </td>
            <td>
              <span className="c12-field-number">18</span>
              <strong>تأشيرة قائد الوحدة<br />أو رئيس المصلحة</strong>
              <SignatureLines
                date={snapshot.approved_at}
                rank={extractArabicString(snapshot.approver_rank_ar || snapshot.approver_rank)}
                name={extractArabicString(snapshot.approver_name_ar || snapshot.approver_name)}
              />
            </td>
            <td>
              <span className="c12-field-number">19</span>
              <strong>الملاحظات <span className="c12-for-label">لفائدة</span></strong>
              <div className="c12-notes-container">
                <div className="c12-benefit-row"><b>المصلحة المستقبلة :</b></div>
                <div style={{ fontSize: '8pt' }}>
                  <div className="c12-receiving-unit" style={{ marginTop: '0.8mm', fontWeight: 700 }}>
                    {receivingUnitName}
                  </div>
                </div>
                <div style={{ marginTop: '2mm', fontSize: '8pt' }}>
                  <b>الرتبة والاسم واللقب :</b>
                  <div className="c12-beneficiary-identity" style={{ marginTop: '0.8mm' }}>
                    {beneficiaryIdentity || '................................'}
                  </div>
                </div>
                {observationTitle && <p style={{ marginTop: '2mm', fontSize: '6.5pt', color: '#555' }}>{observationTitle}</p>}
                {documentNotes && documentNotes !== observationTitle && <p style={{ marginTop: '2mm', fontSize: '6.5pt', color: '#555' }}>{documentNotes}</p>}
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      {/* The bottom-left number identifies the copy of the form (نسخة 1، 2، 3), not the page. */}
      <div className="c12-bottom-page-num">
        <span>{copyNumber}</span>
      </div>
    </section>
  );
}

export default function C12OfficialDocument({ document: doc, organization: org, copyCount = 1, showStockBalance = false, boldItems = false }) {
  if (!doc) return null;
  const pageChunks = chunks(doc.items || [], ROWS_PER_PAGE);
  const pages = [];

  for (let copyNumber = 1; copyNumber <= copyCount; copyNumber += 1) {
    pageChunks.forEach((lines, index) => {
      pages.push(
        <C12Page
          key={`${copyNumber}-${index}`}
          doc={doc}
          org={org}
          lines={lines}
          copyNumber={copyNumber}
          copyCount={copyCount}
          pageNumber={index + 1}
          pageCount={pageChunks.length}
          showStockBalance={showStockBalance}
          boldItems={boldItems}
        />
      );
    });
  }

  return <div id="official-document-print" className="c12-document">{pages}</div>;
}
