'use client';

import React from 'react';
import { toArabicUnitName, stripInventoryRefs } from '@/lib/c12-display';

import { formatDate as formatDisplayDate } from '@/lib/date-format';
// Official form « طلب تصليح / تصنيع C7 » (713-201), printed in 3 copies:
// - copy 1: main block + detachable stub (boxes 4, 8, 9, 15), boxes 16–17 at the bottom;
// - copy 2: stub with the recall / removal receipts (4, 15), boxes 16–19 at the bottom;
// - copy 3: box 4 reserved for the requesting unit, boxes 1–12 only.
// Alternatives marked (1) on the form (تصليح / تصنيع, ...) are struck through.
const ROWS_PER_SET = 8;
const DOTS = '..................';

// Column grid shared by every row of the main block (right to left), in % of its width.
const COLUMNS = [23.3, 3.9, 17.1, 9.7, 17.4, 28.6];

function formatDate(value) {
  return formatDisplayDate(value);
}

function shortNumber(value) {
  return String(value || '').trim().replace(/^C\s*7(?![A-Z0-9])[\s\-–—/:]*/i, '');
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
  return <span className={when ? 'c7-unselected' : undefined}>{children}</span>;
}

function Num({ children }) {
  return <span className="c7-num">{children}</span>;
}

function SignatureFields({ rank, name, date, signed }) {
  return (
    <div className="c7-signature">
      <div>الرتبة : {rank || ''}</div>
      <div>الاسم : {name || ''}</div>
      <div>التاريخ : <span dir="ltr">{formatDate(date)}</span></div>
      <div>الامضاء : {signed ? 'مؤشر إلكترونياً' : ''}</div>
    </div>
  );
}

function context(doc, org) {
  const snapshot = doc.snapshot || {};
  const operation = snapshot.c7_operation === 'manufacture' ? 'manufacture' : 'repair';
  return {
    snapshot,
    operation,
    number: shortNumber(doc.display_number || doc.number),
    requester: toArabicUnitName(
      snapshot.c7_requester_name
        || doc.source_unit_name_ar
        || doc.source_unit_name
        || org?.managing_service_ar
        || org?.managing_service
        || org?.institution_name_ar
        || org?.institution_name
        || ''
    ),
    repairer: snapshot.c7_repairer_name || '',
    request: snapshot.c7_request || doc.notes || '',
  };
}

function Title({ ctx }) {
  return (
    <div className="c7-title">
      <span className="c7-title-word">طلب<small>(1)</small></span>
      <span className="c7-title-alt">
        <Struck when={ctx.operation !== 'repair'}>تصليح</Struck>
        <Struck when={ctx.operation !== 'manufacture'}>تصنيع</Struck>
      </span>
      <span className="c7-title-code" dir="ltr">C7</span>
      <span className="c7-title-number">رقم <b dir="ltr">{ctx.number || DOTS}</b></span>
    </div>
  );
}

function HeaderRows({ ctx }) {
  return (
    <>
      <tr className="c7-label-row">
        <td colSpan="2" className="c7-label"><Num>1</Num>الهيئة أو مصلحة الطالب</td>
        <td colSpan="2" className="c7-label"><Num>2</Num>الجهة التي قامت بالتصليح</td>
        <td colSpan="2" rowSpan="2" className="c7-title-cell"><Num>3</Num><Title ctx={ctx} /></td>
      </tr>
      <tr className="c7-value-row">
        <td colSpan="2" className="c7-value">{ctx.requester}</td>
        <td colSpan="2" className="c7-value">{ctx.repairer}</td>
      </tr>
    </>
  );
}

function LineRows({ ctx, lines, copy, boldItems }) {
  const padded = [...lines];
  while (padded.length < ROWS_PER_SET) padded.push({});
  return (
    <>
      <tr className="c7-lines-head">
        <td colSpan="3"><Num>5</Num>{copy === 3 ? 'تعيين العتاد الموجه للتصليح أو الصنع' : 'تعيين العتاد الموجه للتصليح أو التصنيع'}</td>
        <td><Num>6</Num>الكمية</td>
        <td colSpan="2"><Num>7</Num>تسمية التصليح أو التصنيع المطلوب (1)</td>
      </tr>
      {padded.map((line, index) => {
        const designation = stripInventoryRefs(line.nomenclature || line.designation || '');
        const details = [stripInventoryRefs(line.material_details), String(line.serial_number || '').trim()]
          .filter(Boolean).join(' — ');
        const hasLine = Boolean(designation || details);
        return (
          <tr key={line.id || line.line_id || `blank-${index}`} className="c7-line">
            <td colSpan="3" className="c7-designation" style={boldItems ? { fontWeight: 800 } : undefined}>
              {designation}
              {details && <small dir="ltr" style={boldItems ? { fontWeight: 800 } : undefined}>{details}</small>}
            </td>
            <td style={boldItems ? { fontWeight: 800 } : undefined}>{hasLine ? (line.quantity_requested ?? line.quantity_delivered ?? 1) : ''}</td>
            <td colSpan="2" className="c7-designation">{hasLine ? (line.repair_request || ctx.request) : ''}</td>
          </tr>
        );
      })}
    </>
  );
}

function ControlRows({ doc, ctx, copy }) {
  const reportCode = ctx.snapshot.c7_report_code || '';
  const outsideQuantity = ctx.snapshot.c7_outside_quantity ?? '';
  const brace = (lines) => (
    <div className="c7-brace">
      <div>{lines.map((text) => <div key={text}>{text}</div>)}</div>
      {/* '{' is mirrored by the RTL layout and prints as the form's '}' */}
      <span aria-hidden="true">{'{'}</span>
    </div>
  );
  const box10 = <td colSpan="3" className="c7-control"><Num>10</Num>{brace(['رمز التقرير C5', 'أو U5 C.R إن وجد'])}<b dir="ltr">{reportCode}</b></td>;
  const box11 = <td colSpan="3" className="c7-control"><Num>11</Num>{brace(['كمية العتاد الموجه', 'للتصليح خارج الهيئة'])}<b>{outsideQuantity}</b></td>;
  const box12 = (
    <td colSpan="3" className="c7-sign-cell">
      <Num>12</Num>
      <SignatureFields date={doc.issued_at} signed={Boolean(doc.remitting_accountant_id)} />
    </td>
  );

  if (copy === 3) {
    return (
      <>
        <tr className="c7-row-10">{box10}<td colSpan="3" rowSpan="3" className="c7-open" /></tr>
        <tr className="c7-row-11">{box11}</tr>
        <tr className="c7-row-12">{box12}</tr>
      </>
    );
  }

  return (
    <>
      <tr className="c7-row-10">
        {box10}
        <td colSpan="2" rowSpan="3" className="c7-receipt">
          <Num>13</Num>
          <p>استلام العتاد للتصليح.<br />ملاحظات العتاد وتخفيضات :<br />لا أو انظر إلى وراء الورقة</p>
          <SignatureFields />
        </td>
        <td rowSpan="3" className="c7-receipt">
          <Num>14</Num>
          <p>إرجاع العتاد المصنع أو المصلح.<br />لا أو انظر إلى وراء الورقة</p>
          <SignatureFields />
        </td>
      </tr>
      <tr className="c7-row-11">{box11}</tr>
      <tr className="c7-row-12">{box12}</tr>
    </>
  );
}

function FooterRow({ copy }) {
  if (copy === 3) {
    return (
      <tr className="c7-footer-row">
        <td colSpan="6" className="c7-open c7-footnote-cell">
          <span className="c7-footnote">(1) اشطب العبارات الغير صالحة.</span>
        </td>
      </tr>
    );
  }
  if (copy === 2) {
    return (
      <tr className="c7-footer-row">
        <td className="c7-footer-cell">
          <Num>16</Num>
          <div>تاريخ إستدعاء العتاد :</div>
          <div>وصل الاستدعاء الموجه للهيئة</div>
          <div>في :</div>
          <span className="c7-footnote">(1) أشطب التعيينات غير المستعملة.</span>
        </td>
        <td colSpan="2" className="c7-footer-cell c7-center"><Num>17</Num>تعيين الطلب ورقم<br />الترتيب لأمر العمل</td>
        <td colSpan="2" className="c7-footer-cell">
          <Num>18</Num>
          <div>تصليح بدء :</div>
          <div>في :</div>
          <div>إنهاء التصليح :</div>
          <div>في :</div>
        </td>
        <td className="c7-footer-cell c7-corner-cell">
          <Num>19</Num>
          <div>وصل نزع</div>
          <div>أو إرجاع موجه للهيئة</div>
          <div>في :</div>
        </td>
      </tr>
    );
  }
  return (
    <tr className="c7-footer-row">
      <td colSpan="3" className="c7-footer-cell">
        <Num>16</Num>
        <span className="c7-footnote">(1) أشطب التعيينات غير المستعملة.</span>
      </td>
      <td colSpan="3" className="c7-footer-cell c7-corner-cell c7-center">
        <Num>17</Num>
        في فترة التصليح، هذه الوثيقة الحالية تكون محتفظة<br />
        من طرف الطالب لتبرير غياب العتاد المؤقت.
      </td>
    </tr>
  );
}

function MainBlock({ doc, ctx, lines, copy, boldItems }) {
  return (
    <table className="c7-table">
      <colgroup>
        {COLUMNS.map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}
      </colgroup>
      <tbody>
        <HeaderRows ctx={ctx} />
        <LineRows ctx={ctx} lines={lines} copy={copy} boldItems={boldItems} />
        <ControlRows doc={doc} ctx={ctx} copy={copy} />
        <FooterRow copy={copy} />
      </tbody>
    </table>
  );
}

function StubCopy1() {
  return (
    <div className="c7-stub">
      <div className="c7-stub-box c7-stub-4">
        <Num>4</Num>
        <div className="c7-stub-number">رقم</div>
        <p>ألصق في هذا المكان وصل العتاد الموجه للتصليح.</p>
      </div>
      <div className="c7-stub-box c7-stub-8">
        <Num>8</Num>
        <p>تاريخ إرجاع C7 للجهة المصلحة.</p>
        <div className="c7-rule" />
      </div>
      <div className="c7-stub-box c7-stub-9-label"><Num>9</Num>ختم الجهة التي قامت بالتصليح.</div>
      <div className="c7-stub-box c7-stub-9" />
      <div className="c7-stub-box c7-stub-15">
        <Num>15</Num>
        <p>ألصق في هذا المكان وصل الاستدعاء أو الإرجاع.</p>
      </div>
    </div>
  );
}

function StubSignature() {
  return (
    <div className="c7-stub-sign">
      <div>الرتبة :</div>
      <div>الاسم :</div>
      <div>التاريخ :</div>
      <div>الإمضاء :</div>
    </div>
  );
}

function StubCopy2({ ctx }) {
  const number = <span className="c7-stub-ref"><span dir="ltr">C7</span> رقم <b dir="ltr">{ctx.number || DOTS}</b></span>;
  return (
    <div className="c7-stub c7-stub-copy2">
      <div className="c7-stub-box c7-stub-recall">
        <Num>4</Num>
        {number}
        <strong>وصل إستدعاء العتاد</strong>
        <div>العتاد الموضوع في <span dir="ltr">C7</span> الحالي يجب أن يقدم</div>
        <div>في :</div>
        <div>على :</div>
        <div>مصحوب بمثال 1 لهذا <span dir="ltr">C7</span>، وكل الوثائق الخاصة بهذا العتاد المرسل إليه.</div>
        <StubSignature />
        <div className="c7-stub-to">الموجه إليه :</div>
      </div>
      <div className="c7-stub-box c7-stub-removal">
        <Num>15</Num>
        {number}
        <strong>وصل النزع، إرجاع (1)</strong>
        <div>العتاد المبين في <span dir="ltr">C7</span> الحالي :</div>
        <div className="c7-indent">- قد صلح (1)</div>
        <div className="c7-indent">- صنع</div>
        <div className="c7-indent">- غير قابل للتصليح.</div>
        <div>يجب أن :</div>
        <div className="c7-indent">- سحب إبتداء :</div>
        <div className="c7-indent">- إرجاع دائم (1)</div>
        <div>في :</div>
        <StubSignature />
        <div className="c7-stub-to">الموجه إليه :</div>
      </div>
    </div>
  );
}

function Copy3Box4({ ctx }) {
  return (
    <div className="c7-copy3-box4">
      <Num>4</Num>
      <div>خانة مخصصة للهيئة أو المصلحة الطالبة</div>
      <div>رقم <b dir="ltr">{ctx.number}</b></div>
      <div>الوحدة أو المصلحة المالكة للعتاد، موضوع <span dir="ltr">C7</span></div>
      <b>{ctx.requester}</b>
    </div>
  );
}

function C7Page({ doc, ctx, lines, copy, setNumber, setCount, boldItems }) {
  return (
    <section className={`c11-sheet c7-sheet c7-copy-${copy}`} dir="rtl" aria-label={`نموذج C7 النسخة ${copy} رقم ${doc.number}`}>
      <div className="c7-model-line">
        <span>{setCount > 1 ? `المجموعة ${setNumber} من ${setCount}` : ''}</span>
        <span dir="ltr">713-201</span>
      </div>
      {copy === 3 ? (
        <div className="c7-frame c7-frame-3">
          <div className="c7-main"><MainBlock doc={doc} ctx={ctx} lines={lines} copy={copy} boldItems={boldItems} /></div>
          <Copy3Box4 ctx={ctx} />
          <div className="c7-corner" aria-hidden="true"><span>3</span></div>
        </div>
      ) : (
        <div className="c7-frame">
          <div className="c7-main">
            <MainBlock doc={doc} ctx={ctx} lines={lines} copy={copy} boldItems={boldItems} />
            <div className="c7-corner" aria-hidden="true"><span>{copy}</span></div>
          </div>
          {copy === 1 ? <StubCopy1 /> : <StubCopy2 ctx={ctx} />}
        </div>
      )}
    </section>
  );
}

export default function C7OfficialDocument({ document: doc, organization: org, boldItems = false }) {
  const ctx = context(doc, org);
  const sets = splitLines(doc.items);
  const pages = [];
  sets.forEach((lines, setIndex) => {
    [1, 2, 3].forEach((copy) => {
      pages.push(
        <C7Page
          key={`${setIndex}-${copy}`}
          doc={doc}
          ctx={ctx}
          lines={lines}
          copy={copy}
          setNumber={setIndex + 1}
          setCount={sets.length}
          boldItems={boldItems}
        />,
      );
    });
  });
  return <div id="official-document-print" className="c11-document c7-document">{pages}</div>;
}
