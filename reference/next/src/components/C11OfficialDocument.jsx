'use client';

import React from 'react';
import { toArabicUnitName, stripInventoryRefs } from '@/lib/c12-display';
import { printableC11Lines } from '@/lib/c11-print-lines';

import { formatDate as formatDisplayDate } from '@/lib/date-format';
// Official form « طلب فاتورة ج 11 » (نموذج : 102 - 711), printed in 3 copies:
// copies 1 and 2 share the same layout; copy 3 has extra columns 14–18 and
// control boxes 20–24.
const ROWS_PER_SET = 12;
const DOTS = '........................';

function formatDate(value) {
  return formatDisplayDate(value);
}

function textOrDots(value, dots = DOTS) {
  return value === null || value === undefined || value === '' ? dots : value;
}

function shortNumber(value) {
  return String(value || '').trim().replace(/^C\s*11(?![A-Z0-9])[\s\-–—/:]*/i, '');
}

function splitLines(items) {
  const source = items?.length ? items : [{}];
  const result = [];
  for (let index = 0; index < source.length; index += ROWS_PER_SET) {
    result.push(source.slice(index, index + ROWS_PER_SET));
  }
  return result;
}

function Struck({ when, children }) {
  return <span className={when ? 'c11-unselected' : undefined}>{children}</span>;
}

function Signature({ date, rank, name, signed, withName = true }) {
  return (
    <div className="c11-signature">
      <div>التاريخ : <span dir="ltr">{formatDate(date)}</span></div>
      <div>الرتبة : {rank || ''}</div>
      {withName && <div>الإسم : {name || ''}</div>}
      <div>الإمضاء : {signed ? 'مؤشر إلكترونياً' : ''}</div>
    </div>
  );
}

function Visa() {
  return (
    <div className="c11-signature c11-visa">
      <div>التأشيرة :</div>
      <div>التاريخ :</div>
    </div>
  );
}

function PageHeader({ doc, org }) {
  const snapshot = doc.snapshot || {};
  const organization = snapshot.organization || {};
  const supplier = toArabicUnitName(
    snapshot.c11_supplier_name_ar
      || snapshot.c11_supplier_name
      || snapshot.source_unit?.name_ar
      || doc.source_unit_name_ar
      || snapshot.source_unit?.name
      || doc.source_unit_name
      || ''
  );
  const recipient = toArabicUnitName(
    snapshot.c11_recipient_name_ar
      || snapshot.c11_recipient_name
      || snapshot.target_unit?.name_ar
      || doc.target_unit_name_ar
      || snapshot.target_unit?.name
      || doc.target_unit_name
      || organization.institution_name_ar
      || org?.institution_name_ar
      || organization.institution_name
      || org?.institution_name
      || ''
  );
  const operation = snapshot.c11_operation || 'receipt';
  const voucher = [snapshot.c11_exit_voucher_number || doc.exit_voucher_number, formatDate(snapshot.c11_exit_voucher_date || doc.exit_voucher_date)]
    .filter(Boolean).join(' بتاريخ ');
  const isPaid = Boolean(snapshot.c11_is_paid);

  return (
    <>
      <div className="c11-model-line"><span>نموذج : 102 - 711</span></div>
      <table className="c11-header-table">
        <colgroup>
          <col style={{ width: '20%' }} />
          <col style={{ width: '20%' }} />
          <col style={{ width: '34%' }} />
          <col style={{ width: '26%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td className="c11-party-cell">
              <span className="c11-num">1</span>
              <b>تعيين المؤسسة الممونة</b>
              <div>{supplier}</div>
            </td>
            <td className="c11-party-cell">
              <span className="c11-num">2</span>
              <b>تعيين المؤسسة المستلمة</b>
              <div>{recipient}</div>
            </td>
            <td className="c11-title-cell">
              <span className="c11-num">3</span>
              <strong>طلب فاتورة ج 11</strong>
              <div><Struck when={operation !== 'receipt'}>تحصيل - إستلام</Struck></div>
              <div><Struck when={operation !== 'delivery' && operation !== 'reform'}>تسليم - إرسال</Struck> <small>(1)</small></div>
              <div><Struck when={isPaid}>تحويل مجاني</Struck> - <Struck when={!isPaid}>مكلف</Struck></div>
              <b>للعتاد غير المستهلك</b>
            </td>
            <td className="c11-side-meta">
              <div className="c11-count"><span className="c11-num">4</span>العدد : <b dir="ltr">{textOrDots(shortNumber(doc.number))}</b></div>
              <div className="c11-small-box">
                <span className="c11-num">5</span>
                <div>وثيقة تبريرية &quot;خروج&quot; : <b dir="ltr">{voucher}</b></div>
                <div>الرقم في س.ي. : <span dir="ltr">{textOrDots(snapshot.c11_registry_number)}</span></div>
              </div>
              <div className="c11-small-box c11-two-cols">
                <span><span className="c11-num">6</span>من المرسل<br /><b dir="ltr">{snapshot.c11_sender_registry || ''}</b></span>
                <span>6 مكرر من المتجهة إليه<br /><b dir="ltr">{snapshot.c11_recipient_registry || ''}</b></span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function LinesTable({ lines, extended = false }) {
  const padded = [...lines];
  while (padded.length < ROWS_PER_SET) padded.push({});
  const total = lines.reduce((sum, line) => {
    const price = Number(line.unit_price);
    const quantity = Number(line.quantity_invoiced ?? line.quantity_delivered ?? 0);
    return Number.isFinite(price) && price > 0 ? sum + price * quantity : sum;
  }, 0);

  return (
    <table className={`c11-lines-table ${extended ? 'c11-lines-extended' : ''}`}>
      <colgroup>
        <col style={{ width: '4%' }} />
        <col style={{ width: extended ? '8%' : '9%' }} />
        <col style={{ width: extended ? '11%' : '13%' }} />
        <col style={{ width: extended ? '26%' : '30%' }} />
        <col style={{ width: '7%' }} />
        <col style={{ width: '7%' }} />
        <col style={{ width: '7%' }} />
        <col style={{ width: extended ? '7%' : '10%' }} />
        {extended ? (
          <>
            <col style={{ width: '5%' }} />
            <col style={{ width: '4%' }} />
            <col style={{ width: '6%' }} />
            <col style={{ width: '4%' }} />
            <col style={{ width: '4%' }} />
          </>
        ) : <col style={{ width: '13%' }} />}
      </colgroup>
      <thead>
        <tr>
          <th rowSpan="2"><span className="c11-num">7</span>رقم<br />العمود</th>
          <th colSpan="2"><span className="c11-num">8</span>رقم</th>
          <th rowSpan="2"><span className="c11-num">9</span>تعيين المادة</th>
          <th colSpan="3">الكميات</th>
          <th rowSpan="2"><span className="c11-num">13</span>السعر<br />الأحادي</th>
          {extended ? (
            <>
              <th rowSpan="2"><span className="c11-num">14</span>الوضعية</th>
              <th rowSpan="2"><span className="c11-num">15</span>العمود</th>
              <th rowSpan="2"><span className="c11-num">16</span>الموضع</th>
              <th rowSpan="2"><span className="c11-num">17</span>العمود</th>
              <th rowSpan="2"><span className="c11-num">18</span></th>
            </>
          ) : <th rowSpan="2"><span className="c11-num">14</span>الحساب</th>}
        </tr>
        <tr>
          <th>رمز</th>
          <th>المدونة</th>
          <th><span className="c11-num">10</span>المطلوبة</th>
          <th><span className="c11-num">11</span>المسموحة</th>
          <th><span className="c11-num">12</span>المفوترة</th>
        </tr>
      </thead>
      <tbody>
        {padded.map((line, index) => {
          const hasLine = Boolean(line.designation || line.nomenclature || line.serial_number);
          const show = (value) => (hasLine && value !== null && value !== undefined && value !== '' ? value : '');
          return (
            <tr key={line.id || line.line_id || `blank-${index}`}>
              <td>{index + 1}</td>
              <td dir="ltr">{show(line.article_code)}</td>
              <td dir="ltr">{show(line.serial_number)}</td>
              <td className="c11-designation">
                {show(stripInventoryRefs(line.designation || line.nomenclature))}
                {hasLine && line.material_details && <small dir="ltr">{stripInventoryRefs(line.material_details)}</small>}
              </td>
              <td>{show(line.quantity_requested)}</td>
              <td>{show(line.quantity_delivered)}</td>
              <td>{show(line.quantity_invoiced)}</td>
              <td dir="ltr">{show(line.unit_price)}</td>
              {extended ? (
                <>
                  <td>{show(line.technical_state)}</td>
                  <td />
                  <td>{show(line.storage_position)}</td>
                  <td />
                  <td />
                </>
              ) : <td dir="ltr">{show(line.account_code)}</td>}
            </tr>
          );
        })}
        {!extended && (
          <tr className="c11-total-row">
            <td colSpan="7" className="c11-total-blank" />
            <td><b>المجموع</b></td>
            <td dir="ltr">{total > 0 ? total.toLocaleString('fr-DZ', { minimumFractionDigits: 2 }) : ''}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function MovementReference({ doc }) {
  const snapshot = doc.snapshot || {};
  const orderNumber = snapshot.c11_movement_order_number || doc.movement_order_number;
  const orderDate = snapshot.c11_movement_order_date || doc.movement_order_date;
  const planYear = snapshot.c11_plan_year || doc.equipment_plan_year;
  const otherReasons = [
    planYear ? `مخطط التجهيز ${planYear}${snapshot.c11_is_out_of_plan ? ' (خارج المخطط)' : ''}` : '',
    !orderNumber ? (snapshot.c11_transfer_reference || doc.notes || '') : '',
  ].filter(Boolean).join(' — ');
  return (
    <div className="c11-transfer-reference">
      <strong>مرجع أو سبب التحرك</strong>
      <div>العتاد المنقول أو المرجوع في التنفيذ</div>
      <div>لأمر التحول رقم : <b dir="ltr">{textOrDots(orderNumber)}</b> <small>(1)</small></div>
      <div>في : <span dir="ltr">{textOrDots(formatDate(orderDate))}</span></div>
      <div><Struck when={Boolean(orderNumber)}>- طلب : شهري - ثلاثي - إستثنائي</Struck> <small>(1)</small></div>
      <div>أسباب أخرى : {otherReasons}</div>
      <div>التاريخ : <span dir="ltr">{formatDate(doc.issued_at)}</span></div>
      <div>الرتبة والإسم :</div>
      <div>الإمضاء :</div>
    </div>
  );
}

function StandardFooter({ doc }) {
  return (
    <table className="c11-footer-table">
      <colgroup>
        <col style={{ width: '34%' }} />
        <col style={{ width: '20%' }} />
        <col style={{ width: '23%' }} />
        <col style={{ width: '23%' }} />
      </colgroup>
      <tbody>
        <tr>
          <td><span className="c11-num">19</span><MovementReference doc={doc} /></td>
          <td>
            <span className="c11-num">20</span>
            <p>إستلمت كميات العتاد المشار إليها في العمود 12</p>
            <Signature date={doc.receiving_validated_at} signed={Boolean(doc.receiving_accountant_id)} />
          </td>
          <td>
            <span className="c11-num">21</span>
            <p>محاسب الهيئة المسلمة يشهد أنه سجل أثناء الخروج، تحت رقم السجل المذكور في الخانة 6، العتاد المدون في هذه الفاتورة</p>
            <Signature date={doc.remitting_validated_at} signed={Boolean(doc.remitting_accountant_id)} />
          </td>
          <td>
            <span className="c11-num">22</span>
            <p><b>الكميات المبينة في</b><br />محاسب الهيئة المستلمة يشهد أنه تكفل بالعتاد المدون في هذه الفاتورة، تحت رقم السجل المذكور في الخانة 6.</p>
            <Signature />
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function ControlFooter({ doc }) {
  return (
    <table className="c11-footer-table c11-control-footer">
      <colgroup>
        <col style={{ width: '30%' }} />
        <col style={{ width: '14%' }} />
        <col style={{ width: '10%' }} />
        <col style={{ width: '12%' }} />
        <col style={{ width: '12%' }} />
        <col style={{ width: '22%' }} />
      </colgroup>
      <tbody>
        <tr>
          <td><span className="c11-num">19</span><MovementReference doc={doc} /></td>
          <td><span className="c11-num">20</span><strong>رخصة الإسناد</strong><Signature /></td>
          <td><span className="c11-num">21</span><strong>م.م.ت</strong><Visa /></td>
          <td><span className="c11-num">22</span><strong>ملف</strong><Visa /></td>
          <td><span className="c11-num">23</span><strong>المخزن</strong><Visa /></td>
          <td><span className="c11-num">24</span><strong>رخصة الحركة</strong><Signature /></td>
        </tr>
      </tbody>
    </table>
  );
}

function C11Page({ doc, org, lines, pageNumber, setNumber, setCount }) {
  return (
    <section className={`c11-sheet c11-page-${pageNumber}`} dir="rtl" aria-label={`نموذج C11 النسخة ${pageNumber} رقم ${doc.number}`}>
      <PageHeader doc={doc} org={org} />
      <LinesTable lines={lines} extended={pageNumber === 3} />
      {pageNumber === 3 ? <ControlFooter doc={doc} /> : <StandardFooter doc={doc} />}
      <div className="c11-page-corner" aria-hidden="true"><span>{pageNumber}</span></div>
      <div className="c11-printer-note">
        (1) أشطب البيان غير المفيد
        {setCount > 1 ? ` — المجموعة ${setNumber} من ${setCount}` : ''}
      </div>
    </section>
  );
}

// Lines printed on the C11:
// - acquisition C11 (generated from an ordre de mouvement): one line per O.M line,
//   requested = O.M quantity, allowed / invoiced = quantity received on the bon de sortie;
// - other C11: the saved document lines (one per registered item), or the expected lines.
export default function C11OfficialDocument({ document: doc, organization: org }) {
  const sets = splitLines(printableC11Lines(doc));
  const pages = [];
  sets.forEach((lines, setIndex) => {
    [1, 2, 3].forEach((pageNumber) => {
      pages.push(
        <C11Page
          key={`${setIndex}-${pageNumber}`}
          doc={doc}
          org={org}
          lines={lines}
          pageNumber={pageNumber}
          setNumber={setIndex + 1}
          setCount={sets.length}
        />,
      );
    });
  });
  return <div id="official-document-print" className="c11-document">{pages}</div>;
}
